import type { DesignNode } from '@/core/design/schema'
import {
  bool,
  call,
  dataSource,
  type HclExpr,
  list,
  nested,
  num,
  obj,
  outputBlock,
  ref,
  resource,
  str,
  type TfBlock,
  tpl,
} from '@/core/terraform/hcl'
import { awsName, cfgBool, cfgNumber, cfgString, iamRole } from '@/core/terraform/helpers'
import type { MapContext, TerraformMapper } from '@/core/terraform/mapper'
import { securityGroupRefs } from '@/modules/network/terraform'
import { getInstanceType } from '@/modules/services/instanceTypes'
import { CTR, clusterHasEc2, clusterHasFargate } from './ids'
import { parseLabels } from './pods'
import { type AutoSubnets, pickSubnets } from './topology'

/**
 * Terraform mappings of the container components (PRD-007, TRD-010). Config keys are the module's
 * contract, docs/trds/TRD-007-container-clusters/README.md section 2.
 *
 *   eks-cluster      aws_eks_cluster + its IAM role
 *   eks-node-group   aws_eks_node_group + node IAM role
 *   fargate-profile  aws_eks_fargate_profile + pod execution role
 *   ecs-cluster      aws_ecs_cluster (+ capacity providers; EC2 capacity adds an Auto Scaling group)
 *   ecs-service      aws_ecs_task_definition + aws_ecs_service (+ target groups and Application
 *                    Auto Scaling)
 *
 * The AWS Load Balancer Controller, the pods and the Kubernetes objects are not AWS resources: the
 * export stops at the cluster, its compute and its IAM roles.
 */

const rc = (ctx: MapContext) => ({ design: ctx.design, index: ctx.index })

function subnetsFor(ctx: MapContext, auto: AutoSubnets, what: string): DesignNode[] {
  const { subnets } = pickSubnets(rc(ctx), ctx.node, auto)
  if (subnets.length === 0) throw new Error(`"${ctx.node.name}" has no subnet to use (${what})`)
  return subnets
}

const subnetRefs = (ctx: MapContext, subnets: DesignNode[]): HclExpr =>
  list(...subnets.map((s) => ctx.ref(s.id, 'aws_subnet')))

function parentOfType(ctx: MapContext, type: string): DesignNode {
  const parent = ctx.index.parent(ctx.node.id)
  if (parent?.type !== type) throw new Error(`"${ctx.node.name}" must sit inside a ${type}`)
  return parent
}

/** `depends_on` entries for the policy attachments of a role (the role works only once attached). */
function attachments(blocks: TfBlock[]): HclExpr {
  return list(
    ...blocks
      .filter((b) => b.labels[0] === 'aws_iam_role_policy_attachment')
      .map((b) => ref(`aws_iam_role_policy_attachment.${b.labels[1]}`)),
  )
}

// ---- EKS -------------------------------------------------------------------------------------

const eksCluster: TerraformMapper = {
  componentId: CTR.eksCluster,
  map: (ctx) => {
    const subnets = subnetsFor(ctx, 'all', 'cluster subnets')
    const role = iamRole(ctx, {
      suffix: 'role',
      service: 'eks.amazonaws.com',
      managed: ['AmazonEKSClusterPolicy'],
    })
    return [
      ...role.blocks,
      resource(
        'aws_eks_cluster',
        ctx.name(),
        {
          name: str(awsName(ctx, undefined, 60)),
          role_arn: role.arn,
          depends_on: attachments(role.blocks),
          tags: ctx.tags(),
        },
        [
          nested('vpc_config', {
            subnet_ids: subnetRefs(ctx, subnets),
            // Nodes and pods reach the API inside the VPC; the public endpoint is the EKS default.
            endpoint_private_access: bool(true),
            endpoint_public_access: bool(!cfgBool(ctx.node, 'privateEndpointOnly', false)),
          }),
        ],
      ),
      outputBlock(
        ctx.name(ctx.node.id, 'name'),
        ctx.ref(ctx.node.id, 'aws_eks_cluster', 'name'),
        `Name of the EKS cluster ${ctx.node.name}`,
      ),
    ]
  },
}

const nodeGroup: TerraformMapper = {
  componentId: CTR.nodeGroup,
  map: (ctx) => {
    const cluster = parentOfType(ctx, CTR.eksCluster)
    const subnets = subnetsFor(ctx, 'private-first', 'node subnets')
    const instanceType = cfgString(ctx.node, 'instanceType', 'm5.large')
    const arm = getInstanceType(instanceType)?.arch === 'arm64'
    const spot = cfgString(ctx.node, 'capacityType', 'on-demand') === 'spot'
    const role = iamRole(ctx, {
      suffix: 'role',
      service: 'ec2.amazonaws.com',
      managed: [
        'AmazonEKSWorkerNodePolicy',
        'AmazonEKS_CNI_Policy',
        'AmazonEC2ContainerRegistryReadOnly',
      ],
    })
    const size = (key: string, fallback: number, name: string) =>
      ctx.variable({
        name,
        type: 'number',
        default: cfgNumber(ctx.node, key, fallback),
        description: `${name.replace(/_/g, ' ')} of ${ctx.node.name || 'the node group'}`,
      })
    const autoscaled = cfgString(cluster, 'nodeAutoscaler', 'cluster-autoscaler') !== 'none'
    return [
      ...role.blocks,
      resource(
        'aws_eks_node_group',
        ctx.name(),
        {
          cluster_name: ctx.ref(cluster.id, 'aws_eks_cluster', 'name'),
          node_group_name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
          node_role_arn: role.arn,
          subnet_ids: subnetRefs(ctx, subnets),
          instance_types: list(
            ctx.variable({
              name: 'instance_type',
              type: 'string',
              default: instanceType,
              description: `Instance type of ${ctx.node.name || 'the node group'}`,
            }),
          ),
          capacity_type: str(spot ? 'SPOT' : 'ON_DEMAND'),
          ami_type: str(arm ? 'AL2023_ARM_64_STANDARD' : 'AL2023_x86_64_STANDARD'),
          depends_on: attachments(role.blocks),
          tags: ctx.tags(),
        },
        [
          nested('scaling_config', {
            min_size: size('minSize', 1, 'min_size'),
            desired_size: size('desiredSize', 2, 'desired_size'),
            max_size: size('maxSize', 4, 'max_size'),
          }),
          // The autoscaler owns the node count once it runs.
          ...(autoscaled
            ? [nested('lifecycle', { ignore_changes: list(ref('scaling_config[0].desired_size')) })]
            : []),
        ],
      ),
    ]
  },
}

const fargateProfile: TerraformMapper = {
  componentId: CTR.fargateProfile,
  map: (ctx) => {
    const cluster = parentOfType(ctx, CTR.eksCluster)
    const subnets = subnetsFor(ctx, 'private-only', 'private subnets for Fargate pods')
    const role = iamRole(ctx, {
      suffix: 'role',
      service: 'eks-fargate-pods.amazonaws.com',
      managed: ['AmazonEKSFargatePodExecutionRolePolicy'].map((n) => `service-role/${n}`),
    })
    const labels = parseLabels(cfgString(ctx.node, 'labels', ''))
    return [
      ...role.blocks,
      resource(
        'aws_eks_fargate_profile',
        ctx.name(),
        {
          cluster_name: ctx.ref(cluster.id, 'aws_eks_cluster', 'name'),
          fargate_profile_name: str(awsName(ctx, undefined, 60)),
          pod_execution_role_arn: role.arn,
          subnet_ids: subnetRefs(ctx, subnets),
          depends_on: attachments(role.blocks),
          tags: ctx.tags(),
        },
        [
          nested('selector', {
            namespace: ctx.variable({
              name: 'namespace',
              type: 'string',
              default: cfgString(ctx.node, 'namespace', 'default'),
              description: `Namespace selector of ${ctx.node.name || 'the Fargate profile'}`,
            }),
            labels:
              Object.keys(labels).length > 0
                ? obj(Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, str(v)])))
                : undefined,
          }),
        ],
      ),
    ]
  },
}

// ---- ECS -------------------------------------------------------------------------------------

const ecsCluster: TerraformMapper = {
  componentId: CTR.ecsCluster,
  map: (ctx) => {
    parentOfType(ctx, 'vpc')
    const fargate = clusterHasFargate(ctx.node.config)
    const ec2 = clusterHasEc2(ctx.node.config)
    const clusterName = ctx.ref(ctx.node.id, 'aws_ecs_cluster', 'name')
    const blocks: TfBlock[] = [
      resource('aws_ecs_cluster', ctx.name(), {
        name: str(awsName(ctx, undefined, 60)),
        tags: ctx.tags(),
      }),
    ]
    const providers: HclExpr[] = []
    if (fargate) providers.push(str('FARGATE'))
    if (ec2) {
      const subnets = subnetsFor(ctx, 'private-first', 'container instance subnets')
      const instanceType = cfgString(ctx.node, 'ec2InstanceType', 'm5.large')
      const arm = getInstanceType(instanceType)?.arch === 'arm64'
      const role = iamRole(ctx, {
        suffix: 'role',
        service: 'ec2.amazonaws.com',
        managed: ['service-role/AmazonEC2ContainerServiceforEC2Role'],
        instanceProfile: true,
      })
      const size = (key: string, fallback: number, name: string) =>
        ctx.variable({
          name,
          type: 'number',
          default: cfgNumber(ctx.node, key, fallback),
          description: `${name.replace(/_/g, ' ')} of ${ctx.node.name || 'the cluster'}`,
        })
      blocks.push(
        ...role.blocks,
        dataSource('aws_ssm_parameter', ctx.name(ctx.node.id, 'ami'), {
          name: str(
            `/aws/service/ecs/optimized-ami/amazon-linux-2023/${arm ? 'arm64/' : ''}recommended/image_id`,
          ),
        }),
        resource(
          'aws_launch_template',
          ctx.name(ctx.node.id, 'template'),
          {
            name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
            image_id: ctx.ref(ctx.node.id, 'data.aws_ssm_parameter', 'value', 'ami'),
            instance_type: ctx.variable({
              name: 'instance_type',
              type: 'string',
              default: instanceType,
              description: `Container instance type of ${ctx.node.name || 'the cluster'}`,
            }),
            user_data: call(
              'base64encode',
              tpl('#!/bin/bash\necho ECS_CLUSTER=', clusterName, ' >> /etc/ecs/ecs.config\n'),
            ),
            tags: ctx.tags(),
          },
          [
            nested('network_interfaces', {
              associate_public_ip_address: bool(false),
              security_groups: list(...securityGroupRefs(ctx, ctx.node.id)),
            }),
            nested('iam_instance_profile', { name: role.profileName }),
            nested('metadata_options', {
              http_tokens: str('required'),
              http_endpoint: str('enabled'),
            }),
          ],
        ),
        resource(
          'aws_autoscaling_group',
          ctx.name(ctx.node.id, 'instances'),
          {
            name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
            min_size: size('ec2MinSize', 1, 'min_size'),
            desired_capacity: size('ec2DesiredSize', 2, 'desired_size'),
            max_size: size('ec2MaxSize', 4, 'max_size'),
            vpc_zone_identifier: subnetRefs(ctx, subnets),
            // ECS needs this tag on the group when a capacity provider manages it.
            protect_from_scale_in: bool(false),
          },
          [
            nested('launch_template', {
              id: ctx.ref(ctx.node.id, 'aws_launch_template', 'id', 'template'),
              version: str('$Latest'),
            }),
            nested('tag', {
              key: str('Name'),
              value: str(ctx.node.name || ctx.node.type),
              propagate_at_launch: bool(true),
            }),
          ],
        ),
        resource(
          'aws_ecs_capacity_provider',
          ctx.name(ctx.node.id, 'ec2'),
          { name: str(`${awsName(ctx, undefined, 40)}-ec2`), tags: ctx.tags() },
          [
            nested(
              'auto_scaling_group_provider',
              {
                auto_scaling_group_arn: ctx.ref(
                  ctx.node.id,
                  'aws_autoscaling_group',
                  'arn',
                  'instances',
                ),
              },
              [
                nested('managed_scaling', {
                  status: str('ENABLED'),
                  target_capacity: num(100),
                }),
              ],
            ),
          ],
        ),
      )
      providers.push(ctx.ref(ctx.node.id, 'aws_ecs_capacity_provider', 'name', 'ec2'))
    }
    if (providers.length > 0) {
      blocks.push(
        resource(
          'aws_ecs_cluster_capacity_providers',
          ctx.name(ctx.node.id, 'capacity'),
          {
            cluster_name: clusterName,
            capacity_providers: list(...providers),
          },
          [
            nested('default_capacity_provider_strategy', {
              capacity_provider: providers[0] as HclExpr,
              weight: num(1),
            }),
          ],
        ),
      )
    }
    blocks.push(
      outputBlock(
        ctx.name(ctx.node.id, 'name'),
        clusterName,
        `Name of the ECS cluster ${ctx.node.name}`,
      ),
    )
    return blocks
  },
}

const SCALING_METRIC = {
  cpu: 'ECSServiceAverageCPUUtilization',
  memory: 'ECSServiceAverageMemoryUtilization',
} as const

const ecsService: TerraformMapper = {
  componentId: CTR.ecsService,
  map: (ctx) => {
    const cluster = parentOfType(ctx, CTR.ecsCluster)
    const vpc = ctx.index.ancestorOfType(ctx.node.id, 'vpc')
    if (!vpc) throw new Error(`"${ctx.node.name}" must sit inside a VPC`)
    const launch = cfgString(ctx.node, 'launchType', 'FARGATE') === 'EC2' ? 'EC2' : 'FARGATE'
    const mode = launch === 'FARGATE' ? 'awsvpc' : cfgString(ctx.node, 'networkMode', 'awsvpc')
    const awsvpc = mode === 'awsvpc'
    const port = ctx.variable({
      name: 'container_port',
      type: 'number',
      default: 80,
      description: `Container port of ${ctx.node.name || 'the service'}`,
    })
    const blocks: TfBlock[] = []
    const execution =
      launch === 'FARGATE'
        ? iamRole(ctx, {
            suffix: 'exec_role',
            service: 'ecs-tasks.amazonaws.com',
            managed: ['service-role/AmazonECSTaskExecutionRolePolicy'],
          })
        : undefined
    if (execution) blocks.push(...execution.blocks)

    blocks.push(
      resource('aws_ecs_task_definition', ctx.name(ctx.node.id, 'task'), {
        family: str(awsName(ctx, undefined, 60)),
        requires_compatibilities: list(str(launch)),
        network_mode: str(mode),
        cpu: str(String(cfgNumber(ctx.node, 'cpu', 256))),
        memory: str(String(cfgNumber(ctx.node, 'memoryMiB', 512))),
        execution_role_arn: execution?.arn,
        container_definitions: call(
          'jsonencode',
          list(
            obj({
              name: str('app'),
              image: ctx.variable({
                name: 'image',
                type: 'string',
                default: 'public.ecr.aws/nginx/nginx:1.23',
                description: `Container image of ${ctx.node.name || 'the service'}`,
              }),
              essential: bool(true),
              portMappings: list(obj({ containerPort: port, protocol: str('tcp') })),
            }),
          ),
        ),
        tags: ctx.tags(),
      }),
    )

    // Load balancers drawn to the service: one target group each, and a way to reach it.
    const lbs = ctx.index.edgesTo(ctx.node.id).flatMap((edge) => {
      const node = ctx.index.node(edge.source)
      return node && (node.type === 'alb' || node.type === 'nlb') ? [{ edge, node }] : []
    })
    const loadBalancerBlocks: ReturnType<typeof nested>[] = []
    lbs.forEach(({ edge, node }, i) => {
      const suffix = `tg_${ctx.name(node.id)}`
      const isAlb = node.type === 'alb'
      const group = ctx.ref(ctx.node.id, 'aws_lb_target_group', 'arn', suffix)
      blocks.push({
        ...resource('aws_lb_target_group', ctx.name(ctx.node.id, suffix), {
          name_prefix: str('ecs'),
          port: port,
          protocol: str(isAlb ? 'HTTP' : 'TCP'),
          vpc_id: ctx.ref(vpc.id, 'aws_vpc'),
          target_type: str(awsvpc ? 'ip' : 'instance'),
          tags: ctx.tags(),
        }),
        nodeIds: [ctx.node.id, node.id],
        edgeId: edge.id,
      })
      if (isAlb) {
        blocks.push({
          ...resource(
            'aws_lb_listener_rule',
            ctx.name(ctx.node.id, `rule_${ctx.name(node.id)}`),
            {
              listener_arn: ctx.ref(node.id, 'aws_lb_listener', 'arn', 'listener'),
              priority: num(100 + i),
            },
            [
              nested('action', { type: str('forward'), target_group_arn: group }),
              nested('condition', {}, [nested('path_pattern', { values: list(str('/*')) })]),
            ],
          ),
          nodeIds: [ctx.node.id, node.id],
          edgeId: edge.id,
        })
      } else {
        // A Network Load Balancer forwards per listener: give the service its own, one port up
        // from the load balancer's when the ports would collide.
        const lbPort = cfgNumber(node, 'listenerPort', 443)
        blocks.push({
          ...resource(
            'aws_lb_listener',
            ctx.name(ctx.node.id, `listener_${ctx.name(node.id)}`),
            {
              load_balancer_arn: ctx.ref(node.id, 'aws_lb', 'arn'),
              port: port,
              protocol: str('TCP'),
            },
            [nested('default_action', { type: str('forward'), target_group_arn: group })],
          ),
          comment: `Listener of ${ctx.node.name} on ${node.name} (the load balancer's own listener uses port ${lbPort})`,
          nodeIds: [ctx.node.id, node.id],
          edgeId: edge.id,
        })
      }
      loadBalancerBlocks.push(
        nested('load_balancer', {
          target_group_arn: group,
          container_name: str('app'),
          container_port: port,
        }),
      )
    })

    const scaling = cfgString(ctx.node, 'scalingMetric', 'none')
    const scaled = scaling === 'cpu' || scaling === 'memory'
    const serviceBlocks = [...loadBalancerBlocks]
    if (awsvpc) {
      const subnets = subnetsFor(ctx, 'private-first', 'task subnets')
      serviceBlocks.unshift(
        nested('network_configuration', {
          subnets: subnetRefs(ctx, subnets),
          security_groups: list(...securityGroupRefs(ctx, ctx.node.id)),
          assign_public_ip: bool(cfgBool(ctx.node, 'assignPublicIp', false)),
        }),
      )
    }
    if (scaled) {
      serviceBlocks.push(nested('lifecycle', { ignore_changes: list(ref('desired_count')) }))
    }
    blocks.push(
      resource(
        'aws_ecs_service',
        ctx.name(),
        {
          name: str(awsName(ctx, undefined, 60)),
          cluster: ctx.ref(cluster.id, 'aws_ecs_cluster', 'arn'),
          task_definition: ctx.ref(ctx.node.id, 'aws_ecs_task_definition', 'arn', 'task'),
          desired_count: ctx.variable({
            name: 'desired_count',
            type: 'number',
            default: cfgNumber(ctx.node, 'desiredCount', 2),
            description: `Desired task count of ${ctx.node.name || 'the service'}`,
          }),
          launch_type: str(launch),
          tags: ctx.tags(),
        },
        serviceBlocks,
      ),
    )

    if (scaled) {
      const resourceId = tpl(
        'service/',
        ctx.ref(cluster.id, 'aws_ecs_cluster', 'name'),
        '/',
        ctx.ref(ctx.node.id, 'aws_ecs_service', 'name'),
      )
      blocks.push(
        resource('aws_appautoscaling_target', ctx.name(ctx.node.id, 'scaling_target'), {
          min_capacity: ctx.variable({
            name: 'min_count',
            type: 'number',
            default: cfgNumber(ctx.node, 'minCount', 1),
            description: `Minimum task count of ${ctx.node.name || 'the service'}`,
          }),
          max_capacity: ctx.variable({
            name: 'max_count',
            type: 'number',
            default: cfgNumber(ctx.node, 'maxCount', 10),
            description: `Maximum task count of ${ctx.node.name || 'the service'}`,
          }),
          resource_id: resourceId,
          scalable_dimension: str('ecs:service:DesiredCount'),
          service_namespace: str('ecs'),
        }),
        resource(
          'aws_appautoscaling_policy',
          ctx.name(ctx.node.id, `scale_${scaling}`),
          {
            name: str(`target-${scaling}`),
            policy_type: str('TargetTrackingScaling'),
            resource_id: ctx.ref(
              ctx.node.id,
              'aws_appautoscaling_target',
              'resource_id',
              'scaling_target',
            ),
            scalable_dimension: ctx.ref(
              ctx.node.id,
              'aws_appautoscaling_target',
              'scalable_dimension',
              'scaling_target',
            ),
            service_namespace: ctx.ref(
              ctx.node.id,
              'aws_appautoscaling_target',
              'service_namespace',
              'scaling_target',
            ),
          },
          [
            nested(
              'target_tracking_scaling_policy_configuration',
              {
                target_value: num(cfgNumber(ctx.node, 'targetValue', 60)),
                scale_out_cooldown: num(cfgNumber(ctx.node, 'scaleOutCooldownSeconds', 60)),
                scale_in_cooldown: num(cfgNumber(ctx.node, 'scaleInCooldownSeconds', 300)),
              },
              [
                nested('predefined_metric_specification', {
                  predefined_metric_type: str(SCALING_METRIC[scaling]),
                }),
              ],
            ),
          ],
        ),
      )
    }
    return blocks
  },
}

const mappers: TerraformMapper[] = [eksCluster, nodeGroup, fargateProfile, ecsCluster, ecsService]

export default mappers
