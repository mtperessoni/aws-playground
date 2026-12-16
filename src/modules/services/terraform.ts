import type { DesignEdge, DesignNode } from '@/core/design/schema'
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
  resource,
  str,
  type TfBlock,
  tpl,
} from '@/core/terraform/hcl'
import {
  awsName,
  cfgBool,
  cfgNumber,
  cfgString,
  iamRole,
  type PolicyStatement,
  slug,
  zoneExpr,
  zoneLetter,
} from '@/core/terraform/helpers'
import type { MapContext, TerraformMapper } from '@/core/terraform/mapper'
import { securityGroupRefs } from '@/modules/network/terraform'
import { getInstanceType } from './instanceTypes'
import { selectSubnets } from './topology'

/**
 * Terraform mappings of the services (PRD-010). Config keys are the module's contract,
 * docs/trds/TRD-002-rules-engine/services.md section 5. A drawn connection becomes the glue the
 * provider needs (target group attachments, event source mappings, permissions, origins, alias
 * records) and is recorded as such in the source map.
 */

// ---- shared helpers --------------------------------------------------------------------------

const rc = (ctx: MapContext) => ({ design: ctx.design, index: ctx.index })

interface Linked {
  edge: DesignEdge
  node: DesignNode
}

/** Nodes this one points at, in edge order, optionally of the given component types. */
function targetsOf(ctx: MapContext, types?: readonly string[]): Linked[] {
  return ctx.index.edgesFrom(ctx.node.id).flatMap((edge) => {
    const node = ctx.index.node(edge.target)
    return node && (!types || types.includes(node.type)) ? [{ edge, node }] : []
  })
}

/** Nodes pointing at this one, in edge order, optionally of the given component types. */
function sourcesOf(ctx: MapContext, types?: readonly string[]): Linked[] {
  return ctx.index.edgesTo(ctx.node.id).flatMap((edge) => {
    const node = ctx.index.node(edge.source)
    return node && (!types || types.includes(node.type)) ? [{ edge, node }] : []
  })
}

/** A block produced by a connection: both ends and the edge are its provenance. */
function forEdge(block: TfBlock, ctx: MapContext, link: Linked): TfBlock {
  return { ...block, nodeIds: [ctx.node.id, link.node.id], edgeId: link.edge.id }
}

/** `<node>_<kind>_<other node>`: a unique name for glue between two nodes. */
function glue(ctx: MapContext, kind: string, other: DesignNode): string {
  return ctx.name(ctx.node.id, `${kind}_${ctx.name(other.id)}`)
}

function subnetRefs(ctx: MapContext, subnets: DesignNode[]): HclExpr {
  return list(...subnets.map((s) => ctx.ref(s.id, 'aws_subnet')))
}

function requireSubnets(ctx: MapContext, opts: { preferPublic?: boolean } = {}): DesignNode[] {
  const { subnets } = selectSubnets(rc(ctx), ctx.node, opts)
  if (subnets.length === 0) throw new Error(`"${ctx.node.name}" has no subnet to use`)
  return subnets
}

function vpcRef(ctx: MapContext): HclExpr {
  const vpc = ctx.index.ancestorOfType(ctx.node.id, 'vpc')
  if (!vpc) throw new Error(`"${ctx.node.name}" must sit inside a VPC`)
  return ctx.ref(vpc.id, 'aws_vpc')
}

function instanceTypeVariable(
  ctx: MapContext,
  key: string,
  fallback: string,
  name = 'instance_type',
) {
  return ctx.variable({
    name,
    type: 'string',
    default: cfgString(ctx.node, key, fallback),
    description: `Instance type of ${ctx.node.name || ctx.node.type}`,
  })
}

/** The S3 bucket of the design a load balancer or a bucket sends its access logs to, if any. */
function accessLogsBucket(ctx: MapContext): DesignNode | undefined {
  const id = cfgString(ctx.node, 'accessLogsBucketId', '').trim()
  const target = id ? ctx.index.node(id) : undefined
  return target?.type === 's3' && target.id !== ctx.node.id ? target : undefined
}

/** Load balancers and buckets that send their access logs to this bucket. */
function accessLogSenders(ctx: MapContext): DesignNode[] {
  return ctx.design.nodes.filter(
    (n) =>
      (n.type === 'alb' || n.type === 's3') &&
      n.id !== ctx.node.id &&
      cfgString(n, 'accessLogsBucketId', '').trim() === ctx.node.id,
  )
}

/** The latest Amazon Linux 2023 image of the instance type's architecture. */
function amiData(ctx: MapContext, instanceType: string): { block: TfBlock; id: HclExpr } {
  const arch = getInstanceType(instanceType)?.arch ?? 'x86_64'
  const name = ctx.name(ctx.node.id, 'ami')
  return {
    block: dataSource('aws_ami', name, { most_recent: bool(true), owners: list(str('amazon')) }, [
      nested('filter', { name: str('name'), values: list(str(`al2023-ami-2023.*-${arch}`)) }),
      nested('filter', { name: str('architecture'), values: list(str(arch)) }),
      nested('filter', { name: str('virtualization-type'), values: list(str('hvm')) }),
    ]),
    id: ctx.ref(ctx.node.id, 'data.aws_ami', 'id', 'ami'),
  }
}

/** What a compute node may do to the services it points at (instance and function roles). */
function accessStatements(ctx: MapContext): PolicyStatement[] {
  const out: PolicyStatement[] = []
  for (const { node } of targetsOf(ctx, ['dynamodb', 's3', 'sqs', 'lambda'])) {
    if (node.type === 'dynamodb') {
      const arn = ctx.ref(node.id, 'aws_dynamodb_table', 'arn')
      out.push({
        actions: [
          'dynamodb:GetItem',
          'dynamodb:PutItem',
          'dynamodb:UpdateItem',
          'dynamodb:DeleteItem',
          'dynamodb:Query',
          'dynamodb:Scan',
        ],
        resources: [arn, tpl(arn, '/index/*')],
      })
    } else if (node.type === 's3') {
      const arn = ctx.ref(node.id, 'aws_s3_bucket', 'arn')
      out.push({
        actions: ['s3:GetObject', 's3:PutObject', 's3:DeleteObject', 's3:ListBucket'],
        resources: [arn, tpl(arn, '/*')],
      })
    } else if (node.type === 'sqs') {
      out.push({
        actions: ['sqs:SendMessage', 'sqs:GetQueueUrl'],
        resources: [ctx.ref(node.id, 'aws_sqs_queue', 'arn')],
      })
    } else if (node.id !== ctx.node.id) {
      out.push({
        actions: ['lambda:InvokeFunction'],
        resources: [ctx.ref(node.id, 'aws_lambda_function', 'arn')],
      })
    }
  }
  return out
}

// ---- compute ---------------------------------------------------------------------------------

const ec2: TerraformMapper = {
  componentId: 'ec2',
  map: (ctx) => {
    const subnet = ctx.index.parent(ctx.node.id)
    if (subnet?.type !== 'subnet') throw new Error(`"${ctx.node.name}" must sit in a subnet`)
    const instanceType = cfgString(ctx.node, 'instanceType', 't3.micro')
    const ami = amiData(ctx, instanceType)
    const statements = accessStatements(ctx)
    const role =
      statements.length > 0
        ? iamRole(ctx, {
            suffix: 'role',
            service: 'ec2.amazonaws.com',
            statements,
            instanceProfile: true,
          })
        : undefined
    return [
      ami.block,
      ...(role?.blocks ?? []),
      resource(
        'aws_instance',
        ctx.name(),
        {
          ami: ami.id,
          instance_type: instanceTypeVariable(ctx, 'instanceType', 't3.micro'),
          subnet_id: ctx.ref(subnet.id, 'aws_subnet'),
          associate_public_ip_address: bool(cfgBool(ctx.node, 'associatePublicIp', false)),
          vpc_security_group_ids: list(...securityGroupRefs(ctx, ctx.node.id)),
          iam_instance_profile: role?.profileName,
          tags: ctx.tags(),
        },
        [
          nested('metadata_options', {
            http_tokens: str('required'),
            http_endpoint: str('enabled'),
          }),
          // A file without the key reads as unencrypted: what AWS does when nothing asks for it.
          ...(cfgBool(ctx.node, 'ebsEncrypted', false)
            ? [nested('root_block_device', { encrypted: bool(true) })]
            : []),
        ],
      ),
    ]
  },
}

const autoScalingGroup: TerraformMapper = {
  componentId: 'auto-scaling-group',
  map: (ctx) => {
    const subnets = requireSubnets(ctx)
    const instanceType = cfgString(ctx.node, 'instanceType', 't3.micro')
    const ami = amiData(ctx, instanceType)
    const statements = accessStatements(ctx)
    const role =
      statements.length > 0
        ? iamRole(ctx, {
            suffix: 'role',
            service: 'ec2.amazonaws.com',
            statements,
            instanceProfile: true,
          })
        : undefined
    const sgs = securityGroupRefs(ctx, ctx.node.id)
    const elb = cfgString(ctx.node, 'healthCheckType', 'elb') === 'elb'
    const metric = cfgString(ctx.node, 'scalingMetric', 'cpu')
    const blocks: TfBlock[] = [
      ami.block,
      ...(role?.blocks ?? []),
      resource(
        'aws_launch_template',
        ctx.name(ctx.node.id, 'template'),
        {
          name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
          image_id: ami.id,
          instance_type: instanceTypeVariable(ctx, 'instanceType', 't3.micro'),
          tags: ctx.tags(),
        },
        [
          nested('network_interfaces', {
            associate_public_ip_address: bool(cfgBool(ctx.node, 'associatePublicIp', false)),
            security_groups: list(...sgs),
          }),
          ...(role?.profileName
            ? [nested('iam_instance_profile', { name: role.profileName })]
            : []),
          nested('metadata_options', {
            http_tokens: str('required'),
            http_endpoint: str('enabled'),
          }),
          ...(cfgBool(ctx.node, 'ebsEncrypted', false)
            ? [
                nested('block_device_mappings', { device_name: str('/dev/xvda') }, [
                  nested('ebs', { encrypted: bool(true) }),
                ]),
              ]
            : []),
          nested('tag_specifications', {
            resource_type: str('instance'),
            tags: ctx.tags(),
          }),
        ],
      ),
      resource(
        'aws_autoscaling_group',
        ctx.name(),
        {
          name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
          min_size: num(cfgNumber(ctx.node, 'minSize', 1)),
          max_size: num(cfgNumber(ctx.node, 'maxSize', 4)),
          desired_capacity: num(cfgNumber(ctx.node, 'desiredCapacity', 2)),
          vpc_zone_identifier: subnetRefs(ctx, subnets),
          health_check_type: str(elb ? 'ELB' : 'EC2'),
          health_check_grace_period: num(300),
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
    ]
    const group = ctx.ref(ctx.node.id, 'aws_autoscaling_group', 'name')
    const target = num(cfgNumber(ctx.node, 'targetValue', 60))
    if (metric === 'cpu') {
      blocks.push(
        resource(
          'aws_autoscaling_policy',
          ctx.name(ctx.node.id, 'scale_cpu'),
          {
            name: str('target-cpu'),
            autoscaling_group_name: group,
            policy_type: str('TargetTrackingScaling'),
          },
          [
            nested('target_tracking_configuration', { target_value: target }, [
              nested('predefined_metric_specification', {
                predefined_metric_type: str('ASGAverageCPUUtilization'),
              }),
            ]),
          ],
        ),
      )
    } else if (metric === 'requests-per-target') {
      const lb = sourcesOf(ctx, ['alb'])[0]
      if (lb) {
        blocks.push(
          resource(
            'aws_autoscaling_policy',
            ctx.name(ctx.node.id, 'scale_requests'),
            {
              name: str('target-requests'),
              autoscaling_group_name: group,
              policy_type: str('TargetTrackingScaling'),
            },
            [
              nested('target_tracking_configuration', { target_value: target }, [
                nested('predefined_metric_specification', {
                  predefined_metric_type: str('ALBRequestCountPerTarget'),
                  resource_label: tpl(
                    ctx.ref(lb.node.id, 'aws_lb', 'arn_suffix', undefined, { order: false }),
                    '/',
                    ctx.ref(lb.node.id, 'aws_lb_target_group', 'arn_suffix', 'tg', {
                      order: false,
                    }),
                  ),
                }),
              ]),
            ],
          ),
        )
      }
    }
    return blocks
  },
}

const lambda: TerraformMapper = {
  componentId: 'lambda',
  map: (ctx) => {
    const runtime = cfgString(ctx.node, 'runtime', 'nodejs22.x')
    const parent = ctx.index.parent(ctx.node.id)
    const inVpc = parent?.type === 'vpc'
    const incoming = sourcesOf(ctx, ['sqs', 'dynamodb'])
    const managed = ['service-role/AWSLambdaBasicExecutionRole']
    if (inVpc) managed.push('service-role/AWSLambdaVPCAccessExecutionRole')
    if (incoming.some((l) => l.node.type === 'sqs'))
      managed.push('service-role/AWSLambdaSQSQueueExecutionRole')
    if (incoming.some((l) => l.node.type === 'dynamodb'))
      managed.push('service-role/AWSLambdaDynamoDBExecutionRole')
    const role = iamRole(ctx, {
      suffix: 'role',
      service: 'lambda.amazonaws.com',
      managed,
      statements: accessStatements(ctx),
    })
    const blocks: TfBlock[] = [...role.blocks]
    let vpcConfig: ReturnType<typeof nested>[] = []
    if (inVpc) {
      const subnets = requireSubnets(ctx)
      let sgs = securityGroupRefs(ctx, ctx.node.id)
      if (sgs.length === 0) {
        // No group chosen: the VPC's default group, as the console would pick.
        blocks.push(
          dataSource('aws_security_group', ctx.name(ctx.node.id, 'default_sg'), {
            name: str('default'),
            vpc_id: vpcRef(ctx),
          }),
        )
        sgs = [ctx.ref(ctx.node.id, 'data.aws_security_group', 'id', 'default_sg')]
      }
      vpcConfig = [
        nested('vpc_config', {
          subnet_ids: subnetRefs(ctx, subnets),
          security_group_ids: list(...sgs),
        }),
      ]
    }
    const provisioned = cfgNumber(ctx.node, 'provisionedConcurrency', 0)
    const handler =
      runtime.startsWith('python') || runtime.startsWith('ruby')
        ? 'lambda_function.lambda_handler'
        : runtime.startsWith('provided')
          ? 'bootstrap'
          : runtime.startsWith('java')
            ? 'example.Handler::handleRequest'
            : 'index.handler'
    blocks.push(
      resource(
        'aws_lambda_function',
        ctx.name(),
        {
          function_name: str(awsName(ctx, undefined, 64)),
          role: role.arn,
          runtime: str(runtime),
          handler: str(handler),
          // The playground draws architecture, not code: point `package` at your own zip.
          filename: ctx.variable({
            name: 'package',
            type: 'string',
            default: 'lambda.zip',
            description: `Path to the deployment package (zip) of ${ctx.node.name || 'the function'}`,
          }),
          architectures: list(str(cfgString(ctx.node, 'architecture', 'x86_64'))),
          memory_size: num(cfgNumber(ctx.node, 'memoryMb', 128)),
          timeout: num(cfgNumber(ctx.node, 'timeoutSeconds', 3)),
          publish: provisioned > 0 ? bool(true) : undefined,
          tags: ctx.tags(),
        },
        vpcConfig,
      ),
    )
    if (provisioned > 0) {
      blocks.push(
        resource('aws_lambda_alias', ctx.name(ctx.node.id, 'live'), {
          name: str('live'),
          function_name: ctx.ref(ctx.node.id, 'aws_lambda_function', 'function_name'),
          function_version: ctx.ref(ctx.node.id, 'aws_lambda_function', 'version'),
        }),
        resource('aws_lambda_provisioned_concurrency_config', ctx.name(ctx.node.id, 'warm'), {
          function_name: ctx.ref(ctx.node.id, 'aws_lambda_function', 'function_name'),
          qualifier: ctx.ref(ctx.node.id, 'aws_lambda_alias', 'name', 'live'),
          provisioned_concurrent_executions: num(provisioned),
        }),
      )
    }
    return blocks
  },
}

// ---- load balancers --------------------------------------------------------------------------

function loadBalancer(kind: 'application' | 'network'): TerraformMapper['map'] {
  return (ctx) => {
    const internal = cfgString(ctx.node, 'scheme', 'internet-facing') === 'internal'
    const subnets = requireSubnets(ctx, { preferPublic: !internal })
    const protocol = cfgString(
      ctx.node,
      'listenerProtocol',
      kind === 'application' ? 'HTTPS' : 'TCP',
    )
    const port = cfgNumber(ctx.node, 'listenerPort', 443)
    const secure = protocol === 'HTTPS' || protocol === 'TLS'
    const links = targetsOf(ctx, ['ec2', 'auto-scaling-group', 'lambda', 'alb'])
    const hasInstances = links.some(
      (l) => l.node.type === 'ec2' || l.node.type === 'auto-scaling-group',
    )
    const hasLambda = links.some((l) => l.node.type === 'lambda')
    const hasAlb = links.some((l) => l.node.type === 'alb')
    const vpc = vpcRef(ctx)
    const targetPort = kind === 'application' ? 80 : port
    const targetProtocol = kind === 'application' ? 'HTTP' : protocol === 'UDP' ? 'UDP' : 'TCP'

    const application = kind === 'application'
    const logBucket = application ? accessLogsBucket(ctx) : undefined
    const blocks: TfBlock[] = [
      resource(
        'aws_lb',
        ctx.name(),
        {
          load_balancer_type: str(kind),
          internal: bool(internal),
          subnets: subnetRefs(ctx, subnets),
          security_groups: application ? list(...securityGroupRefs(ctx, ctx.node.id)) : undefined,
          idle_timeout: application
            ? num(cfgNumber(ctx.node, 'idleTimeoutSeconds', 60))
            : undefined,
          enable_cross_zone_load_balancing:
            kind === 'network' ? bool(cfgBool(ctx.node, 'crossZone', false)) : undefined,
          enable_deletion_protection:
            application && cfgBool(ctx.node, 'deletionProtection', false) ? bool(true) : undefined,
          drop_invalid_header_fields:
            application && cfgBool(ctx.node, 'dropInvalidHeaders', false) ? bool(true) : undefined,
          // The bucket policy must allow log delivery before the load balancer turns logging on.
          depends_on: logBucket
            ? list(ctx.ref(logBucket.id, 'aws_s3_bucket_policy', '', 'policy'))
            : undefined,
          tags: ctx.tags(),
        },
        logBucket
          ? [
              nested('access_logs', {
                bucket: ctx.ref(logBucket.id, 'aws_s3_bucket', 'id'),
                enabled: bool(true),
              }),
            ]
          : [],
      ),
    ]

    // One target group per kind of target (a group holds a single target type).
    const groups: string[] = []
    if (hasInstances || links.length === 0) {
      groups.push('tg')
      blocks.push(
        resource('aws_lb_target_group', ctx.name(ctx.node.id, 'tg'), {
          port: num(targetPort),
          protocol: str(targetProtocol),
          vpc_id: vpc,
          target_type: str('instance'),
          tags: ctx.tags(),
        }),
      )
    }
    if (hasLambda) {
      groups.push('lambda_tg')
      blocks.push(
        resource('aws_lb_target_group', ctx.name(ctx.node.id, 'lambda_tg'), {
          target_type: str('lambda'),
          tags: ctx.tags(),
        }),
      )
    }
    if (hasAlb) {
      groups.push('alb_tg')
      blocks.push(
        resource('aws_lb_target_group', ctx.name(ctx.node.id, 'alb_tg'), {
          port: num(80),
          protocol: str('TCP'),
          vpc_id: vpc,
          target_type: str('alb'),
          tags: ctx.tags(),
        }),
      )
    }
    const group = (suffix: string) => ctx.ref(ctx.node.id, 'aws_lb_target_group', 'arn', suffix)

    blocks.push(
      resource(
        'aws_lb_listener',
        ctx.name(ctx.node.id, 'listener'),
        {
          load_balancer_arn: ctx.ref(ctx.node.id, 'aws_lb', 'arn'),
          port: num(port),
          protocol: str(protocol),
          ssl_policy: secure ? str('ELBSecurityPolicy-TLS13-1-2-2021-06') : undefined,
          // The design has no certificate: bring your own ACM certificate for this Region.
          certificate_arn: secure
            ? ctx.variable({
                name: 'certificate_arn',
                type: 'string',
                default: '',
                description: `ARN of the ACM certificate for ${ctx.node.name || 'the listener'} (create or import one first)`,
              })
            : undefined,
        },
        [
          nested('default_action', {
            type: str('forward'),
            target_group_arn: group(groups[0] as string),
          }),
        ],
      ),
    )

    for (const link of links) {
      const t = link.node
      if (t.type === 'ec2') {
        blocks.push(
          forEdge(
            resource('aws_lb_target_group_attachment', glue(ctx, 'attach', t), {
              target_group_arn: group('tg'),
              target_id: ctx.ref(t.id, 'aws_instance'),
              port: num(targetPort),
            }),
            ctx,
            link,
          ),
        )
      } else if (t.type === 'auto-scaling-group') {
        blocks.push(
          forEdge(
            resource('aws_autoscaling_attachment', glue(ctx, 'attach', t), {
              autoscaling_group_name: ctx.ref(t.id, 'aws_autoscaling_group', 'name'),
              lb_target_group_arn: group('tg'),
            }),
            ctx,
            link,
          ),
        )
      } else if (t.type === 'lambda') {
        const permission = glue(ctx, 'allow', t)
        blocks.push(
          forEdge(
            resource('aws_lambda_permission', permission, {
              statement_id: str('AllowLoadBalancer'),
              action: str('lambda:InvokeFunction'),
              function_name: ctx.ref(t.id, 'aws_lambda_function', 'function_name'),
              principal: str('elasticloadbalancing.amazonaws.com'),
              source_arn: group('lambda_tg'),
            }),
            ctx,
            link,
          ),
          forEdge(
            resource('aws_lb_target_group_attachment', glue(ctx, 'attach', t), {
              target_group_arn: group('lambda_tg'),
              target_id: ctx.ref(t.id, 'aws_lambda_function', 'arn'),
              depends_on: list(
                ctx.ref(ctx.node.id, 'aws_lambda_permission', '', `allow_${ctx.name(t.id)}`),
              ),
            }),
            ctx,
            link,
          ),
        )
      } else if (t.type === 'alb') {
        blocks.push(
          forEdge(
            resource('aws_lb_target_group_attachment', glue(ctx, 'attach', t), {
              target_group_arn: group('alb_tg'),
              target_id: ctx.ref(t.id, 'aws_lb', 'arn'),
              port: num(80),
            }),
            ctx,
            link,
          ),
        )
      }
    }
    blocks.push(
      outputBlock(
        ctx.name(ctx.node.id, 'dns_name'),
        ctx.ref(ctx.node.id, 'aws_lb', 'dns_name'),
        `DNS name of ${ctx.node.name}`,
      ),
    )
    return blocks
  }
}

// ---- data stores -----------------------------------------------------------------------------

const rds: TerraformMapper = {
  componentId: 'rds',
  map: (ctx) => {
    const subnets = requireSubnets(ctx)
    const multiAz = cfgBool(ctx.node, 'multiAz', false)
    const home = ctx.index.parent(ctx.node.id)
    const zone = multiAz
      ? undefined
      : zoneLetter(home ? ctx.index.ancestorOfType(home.id, 'az') : undefined)
    const group = ctx.name(ctx.node.id, 'subnets')
    return [
      resource('aws_db_subnet_group', group, {
        name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
        subnet_ids: subnetRefs(ctx, subnets),
        tags: ctx.tags(),
      }),
      resource('aws_db_instance', ctx.name(), {
        identifier_prefix: str(`${awsName(ctx, undefined, 30)}-`),
        engine: str(cfgString(ctx.node, 'engine', 'postgres')),
        instance_class: ctx.variable({
          name: 'instance_class',
          type: 'string',
          default: cfgString(ctx.node, 'instanceClass', 'db.t3.micro'),
          description: `Instance class of ${ctx.node.name || 'the database'}`,
        }),
        allocated_storage: ctx.variable({
          name: 'allocated_storage',
          type: 'number',
          default: cfgNumber(ctx.node, 'storageGb', 20),
          description: `Storage (GiB) of ${ctx.node.name || 'the database'}`,
        }),
        multi_az: bool(multiAz),
        availability_zone: zoneExpr(ctx, zone),
        publicly_accessible: bool(cfgBool(ctx.node, 'publiclyAccessible', false)),
        db_subnet_group_name: ctx.ref(ctx.node.id, 'aws_db_subnet_group', 'name', 'subnets'),
        vpc_security_group_ids: list(...securityGroupRefs(ctx, ctx.node.id)),
        username: str('dbadmin'),
        // RDS creates and rotates the password in Secrets Manager: nothing secret is written here.
        manage_master_user_password: bool(true),
        storage_encrypted: bool(true),
        // A file without the key reads as 1 day, the RDS API default.
        backup_retention_period: num(cfgNumber(ctx.node, 'backupRetentionDays', 1)),
        deletion_protection: cfgBool(ctx.node, 'deletionProtection', false)
          ? bool(true)
          : undefined,
        skip_final_snapshot: bool(true),
        tags: ctx.tags(),
      }),
      outputBlock(
        ctx.name(ctx.node.id, 'endpoint'),
        ctx.ref(ctx.node.id, 'aws_db_instance', 'endpoint'),
        `Endpoint of ${ctx.node.name}`,
      ),
    ]
  },
}

const elasticache: TerraformMapper = {
  componentId: 'elasticache',
  map: (ctx) => {
    const subnets = requireSubnets(ctx)
    const engine = cfgString(ctx.node, 'engine', 'valkey')
    const nodes = Math.max(1, cfgNumber(ctx.node, 'nodeCount', 1))
    const id = awsName(ctx, undefined, 40)
    const nodeType = ctx.variable({
      name: 'node_type',
      type: 'string',
      default: cfgString(ctx.node, 'nodeType', 'cache.t3.micro'),
      description: `Node type of ${ctx.node.name || 'the cache'}`,
    })
    const subnetGroup = resource('aws_elasticache_subnet_group', ctx.name(ctx.node.id, 'subnets'), {
      name: str(`${id}-subnets`),
      subnet_ids: subnetRefs(ctx, subnets),
    })
    const groupName = ctx.ref(ctx.node.id, 'aws_elasticache_subnet_group', 'name', 'subnets')
    const sgs = list(...securityGroupRefs(ctx, ctx.node.id))
    if (engine === 'memcached') {
      return [
        subnetGroup,
        resource('aws_elasticache_cluster', ctx.name(), {
          cluster_id: str(id),
          engine: str('memcached'),
          node_type: nodeType,
          num_cache_nodes: num(nodes),
          port: num(11211),
          az_mode: str(nodes > 1 ? 'cross-az' : 'single-az'),
          subnet_group_name: groupName,
          security_group_ids: sgs,
          tags: ctx.tags(),
        }),
      ]
    }
    return [
      subnetGroup,
      resource('aws_elasticache_replication_group', ctx.name(), {
        replication_group_id: str(id),
        description: str(`${ctx.node.name || ctx.node.type} (${engine})`),
        engine: str(engine),
        node_type: nodeType,
        num_cache_clusters: num(nodes),
        automatic_failover_enabled: bool(nodes > 1),
        multi_az_enabled: bool(nodes > 1),
        port: num(6379),
        subnet_group_name: groupName,
        security_group_ids: sgs,
        at_rest_encryption_enabled: bool(true),
        transit_encryption_enabled: bool(true),
        tags: ctx.tags(),
      }),
    ]
  },
}

const dynamodb: TerraformMapper = {
  componentId: 'dynamodb',
  map: (ctx) => {
    const provisioned = cfgString(ctx.node, 'billingMode', 'on-demand') === 'provisioned'
    const stream = cfgBool(ctx.node, 'streamEnabled', false)
    const blocks: TfBlock[] = [
      resource(
        'aws_dynamodb_table',
        ctx.name(),
        {
          name: str(ctx.name()),
          billing_mode: str(provisioned ? 'PROVISIONED' : 'PAY_PER_REQUEST'),
          read_capacity: provisioned ? num(cfgNumber(ctx.node, 'readCapacityUnits', 5)) : undefined,
          write_capacity: provisioned
            ? num(cfgNumber(ctx.node, 'writeCapacityUnits', 5))
            : undefined,
          hash_key: str('id'),
          stream_enabled: stream ? bool(true) : undefined,
          stream_view_type: stream ? str('NEW_AND_OLD_IMAGES') : undefined,
          tags: ctx.tags(),
        },
        [
          nested('attribute', { name: str('id'), type: str('S') }),
          ...(cfgBool(ctx.node, 'pointInTimeRecovery', false)
            ? [nested('point_in_time_recovery', { enabled: bool(true) })]
            : []),
        ],
      ),
    ]
    // A stream feeding a function: the event source mapping lives with the table (the source).
    for (const link of targetsOf(ctx, ['lambda'])) {
      if (!stream) continue
      blocks.push(
        forEdge(
          resource('aws_lambda_event_source_mapping', glue(ctx, 'stream', link.node), {
            event_source_arn: ctx.ref(ctx.node.id, 'aws_dynamodb_table', 'stream_arn'),
            function_name: ctx.ref(link.node.id, 'aws_lambda_function', 'arn'),
            starting_position: str('LATEST'),
          }),
          ctx,
          link,
        ),
      )
    }
    return blocks
  },
}

const s3: TerraformMapper = {
  componentId: 's3',
  map: (ctx) => {
    const website = cfgBool(ctx.node, 'staticWebsite', false)
    const bucketName = ctx.ref(ctx.node.id, 'aws_s3_bucket', 'id')
    const blocks: TfBlock[] = [
      resource('aws_s3_bucket', ctx.name(), {
        bucket_prefix: str(`${awsName(ctx, undefined, 30)}-`),
        tags: ctx.tags(),
      }),
    ]
    const logTarget = accessLogsBucket(ctx)
    if (logTarget) {
      blocks.push(
        resource('aws_s3_bucket_logging', ctx.name(ctx.node.id, 'logging'), {
          bucket: bucketName,
          target_bucket: ctx.ref(logTarget.id, 'aws_s3_bucket', 'id', undefined, { order: false }),
          target_prefix: str(`${awsName(ctx, undefined, 40)}/`),
        }),
      )
    }
    if (cfgBool(ctx.node, 'versioning', false)) {
      blocks.push(
        resource(
          'aws_s3_bucket_versioning',
          ctx.name(ctx.node.id, 'versioning'),
          { bucket: bucketName },
          [nested('versioning_configuration', { status: str('Enabled') })],
        ),
      )
    }
    if (website) {
      blocks.push(
        resource(
          'aws_s3_bucket_website_configuration',
          ctx.name(ctx.node.id, 'website'),
          { bucket: bucketName },
          [nested('index_document', { suffix: str('index.html') })],
        ),
      )
    } else {
      blocks.push(
        resource('aws_s3_bucket_public_access_block', ctx.name(ctx.node.id, 'public_access'), {
          bucket: bucketName,
          block_public_acls: bool(true),
          block_public_policy: bool(true),
          ignore_public_acls: bool(true),
          restrict_public_buckets: bool(true),
        }),
      )
    }

    // Event notifications: one resource per bucket, one block per target.
    const notify = targetsOf(ctx, ['lambda', 'sqs'])
    if (notify.length > 0) {
      const events = list(str('s3:ObjectCreated:*'))
      const nested_: ReturnType<typeof nested>[] = []
      const depends: HclExpr[] = []
      for (const link of notify) {
        if (link.node.type === 'lambda') {
          const permission = glue(ctx, 'allow', link.node)
          blocks.push(
            forEdge(
              resource('aws_lambda_permission', permission, {
                statement_id: str('AllowS3Invoke'),
                action: str('lambda:InvokeFunction'),
                function_name: ctx.ref(link.node.id, 'aws_lambda_function', 'function_name'),
                principal: str('s3.amazonaws.com'),
                source_arn: ctx.ref(ctx.node.id, 'aws_s3_bucket', 'arn'),
              }),
              ctx,
              link,
            ),
          )
          depends.push(
            ctx.ref(ctx.node.id, 'aws_lambda_permission', '', `allow_${ctx.name(link.node.id)}`),
          )
          nested_.push(
            nested('lambda_function', {
              lambda_function_arn: ctx.ref(link.node.id, 'aws_lambda_function', 'arn'),
              events,
            }),
          )
        } else {
          // The queue's policy (in the queue's mapper) lets this bucket send.
          depends.push(ctx.ref(link.node.id, 'aws_sqs_queue_policy', '', 'policy'))
          nested_.push(
            nested('queue', {
              queue_arn: ctx.ref(link.node.id, 'aws_sqs_queue', 'arn'),
              events,
            }),
          )
        }
      }
      blocks.push({
        ...resource(
          'aws_s3_bucket_notification',
          ctx.name(ctx.node.id, 'notifications'),
          { bucket: bucketName, depends_on: list(...depends) },
          nested_,
        ),
        nodeIds: [ctx.node.id, ...notify.map((l) => l.node.id)],
        edgeId: notify[0]?.edge.id,
      })
    }

    // One policy per bucket: CloudFront reads through origin access control, and the load
    // balancers and buckets that send their access logs here may write them.
    const readers = sourcesOf(ctx, ['cloudfront'])
    const logSenders = accessLogSenders(ctx)
    const albSenders = logSenders.filter((n) => n.type === 'alb')
    const bucketSenders = logSenders.filter((n) => n.type === 's3')
    if (readers.length > 0 || logSenders.length > 0) {
      const arn = ctx.ref(ctx.node.id, 'aws_s3_bucket', 'arn')
      const logStatements: HclExpr[] = []
      // Log delivery is limited to this account, so another account's logs cannot land here.
      // Only referenced when there are senders: a reference with no data block fails the export.
      const account = () => ctx.ref(ctx.node.id, 'data.aws_caller_identity', 'account_id', 'caller')
      if (logSenders.length > 0) {
        blocks.push({
          ...dataSource('aws_caller_identity', ctx.name(ctx.node.id, 'caller')),
          nodeIds: [ctx.node.id],
        })
      }
      if (albSenders.length > 0) {
        // The log delivery service principal AWS recommends in every Region (the per-Region ELB
        // account policy is the legacy form).
        logStatements.push(
          obj({
            Effect: str('Allow'),
            Principal: obj({ Service: str('logdelivery.elasticloadbalancing.amazonaws.com') }),
            Action: str('s3:PutObject'),
            Resource: tpl(arn, '/AWSLogs/', account(), '/*'),
          }),
        )
      }
      if (bucketSenders.length > 0) {
        logStatements.push(
          obj({
            Effect: str('Allow'),
            Principal: obj({ Service: str('logging.s3.amazonaws.com') }),
            Action: str('s3:PutObject'),
            Resource: tpl(arn, '/*'),
            Condition: obj({
              ArnLike: obj([
                [
                  'aws:SourceArn',
                  list(
                    ...bucketSenders.map((b) =>
                      ctx.ref(b.id, 'aws_s3_bucket', 'arn', undefined, { order: false }),
                    ),
                  ),
                ],
              ]),
              StringEquals: obj([['aws:SourceAccount', account()]]),
            }),
          }),
        )
      }
      blocks.push({
        ...resource('aws_s3_bucket_policy', ctx.name(ctx.node.id, 'policy'), {
          bucket: bucketName,
          policy: call(
            'jsonencode',
            obj({
              Version: str('2012-10-17'),
              Statement: list(
                ...logStatements,
                ...readers.map((r) =>
                  obj({
                    Effect: str('Allow'),
                    Principal: obj({ Service: str('cloudfront.amazonaws.com') }),
                    Action: str('s3:GetObject'),
                    Resource: tpl(arn, '/*'),
                    Condition: obj({
                      StringEquals: obj([
                        [
                          'AWS:SourceArn',
                          ctx.ref(r.node.id, 'aws_cloudfront_distribution', 'arn', undefined, {
                            order: false,
                          }),
                        ],
                      ]),
                    }),
                  }),
                ),
              ),
            }),
          ),
        }),
        nodeIds: [ctx.node.id, ...readers.map((r) => r.node.id), ...logSenders.map((n) => n.id)],
        edgeId: readers[0]?.edge.id,
      })
    }
    return blocks
  },
}

const sqs: TerraformMapper = {
  componentId: 'sqs',
  map: (ctx) => {
    const fifo = cfgString(ctx.node, 'queueType', 'standard') === 'fifo'
    const dead = targetsOf(ctx, ['sqs'])[0]
    const blocks: TfBlock[] = [
      resource('aws_sqs_queue', ctx.name(), {
        name: str(`${awsName(ctx, undefined, 70)}${fifo ? '.fifo' : ''}`),
        fifo_queue: fifo ? bool(true) : undefined,
        visibility_timeout_seconds: num(cfgNumber(ctx.node, 'visibilityTimeoutSeconds', 30)),
        message_retention_seconds: num(cfgNumber(ctx.node, 'messageRetentionSeconds', 345600)),
        delay_seconds: num(cfgNumber(ctx.node, 'delaySeconds', 0)),
        sqs_managed_sse_enabled: bool(true),
        // A queue pointing at another queue sends its failed messages there.
        redrive_policy: dead
          ? call(
              'jsonencode',
              obj({
                deadLetterTargetArn: ctx.ref(dead.node.id, 'aws_sqs_queue', 'arn'),
                maxReceiveCount: num(5),
              }),
            )
          : undefined,
        tags: ctx.tags(),
      }),
    ]
    // Consumers: the event source mapping lives with the queue (the source of the edge).
    for (const link of targetsOf(ctx, ['lambda'])) {
      blocks.push(
        forEdge(
          resource('aws_lambda_event_source_mapping', glue(ctx, 'consume', link.node), {
            event_source_arn: ctx.ref(ctx.node.id, 'aws_sqs_queue', 'arn'),
            function_name: ctx.ref(link.node.id, 'aws_lambda_function', 'arn'),
            batch_size: num(10),
          }),
          ctx,
          link,
        ),
      )
    }
    // Producers that are AWS services need a queue policy: S3 notifications today.
    const buckets = sourcesOf(ctx, ['s3'])
    if (buckets.length > 0) {
      const queueArn = ctx.ref(ctx.node.id, 'aws_sqs_queue', 'arn')
      blocks.push({
        ...resource('aws_sqs_queue_policy', ctx.name(ctx.node.id, 'policy'), {
          queue_url: ctx.ref(ctx.node.id, 'aws_sqs_queue', 'id'),
          policy: call(
            'jsonencode',
            obj({
              Version: str('2012-10-17'),
              Statement: list(
                ...buckets.map((b) =>
                  obj({
                    Effect: str('Allow'),
                    Principal: obj({ Service: str('s3.amazonaws.com') }),
                    Action: str('sqs:SendMessage'),
                    Resource: queueArn,
                    Condition: obj({
                      ArnEquals: obj([
                        [
                          'aws:SourceArn',
                          ctx.ref(b.node.id, 'aws_s3_bucket', 'arn', undefined, { order: false }),
                        ],
                      ]),
                    }),
                  }),
                ),
              ),
            }),
          ),
        }),
        nodeIds: [ctx.node.id, ...buckets.map((b) => b.node.id)],
        edgeId: buckets[0]?.edge.id,
      })
    }
    return blocks
  },
}

// ---- edge services ---------------------------------------------------------------------------

/** The URL of a REST API stage or HTTP API as an origin domain: `<id>.execute-api.<region>.amazonaws.com`. */
function apiDomain(ctx: MapContext, apiId: string, type: 'rest' | 'http'): HclExpr {
  const api = type === 'rest' ? 'aws_api_gateway_rest_api' : 'aws_apigatewayv2_api'
  return tpl(
    ctx.ref(apiId, api, 'id', undefined, { order: false }),
    '.execute-api.',
    ctx.region,
    '.amazonaws.com',
  )
}

function apiTypeOf(node: DesignNode): 'rest' | 'http' {
  return cfgString(node, 'apiType', 'rest') === 'http' ? 'http' : 'rest'
}

const apiGateway: TerraformMapper = {
  componentId: 'api-gateway',
  map: (ctx) => {
    const type = apiTypeOf(ctx.node)
    const links = targetsOf(ctx, ['lambda', 'alb', 'nlb', 'ec2', 'sqs', 'dynamodb', 's3'])
    const vpcLink = cfgBool(ctx.node, 'vpcLink', false)
    const customDomain = cfgString(ctx.node, 'customDomain', '')
    const regionalEndpoint = cfgString(ctx.node, 'endpointType', 'regional') === 'regional'
    const skipped: string[] = []
    const blocks: TfBlock[] = []
    const rate = num(cfgNumber(ctx.node, 'throttleRateLimit', 10000))
    const burst = num(cfgNumber(ctx.node, 'throttleBurstLimit', 5000))

    if (type === 'http') {
      const api = (attr: string, sfx?: string) =>
        ctx.ref(
          ctx.node.id,
          sfx ? 'aws_apigatewayv2_integration' : 'aws_apigatewayv2_api',
          attr,
          sfx,
        )
      blocks.push(
        resource('aws_apigatewayv2_api', ctx.name(), {
          name: str(ctx.node.name || ctx.node.type),
          protocol_type: str('HTTP'),
        }),
      )
      let link: ReturnType<typeof resource> | undefined
      const needsLink = vpcLink && links.some((l) => ['alb', 'nlb'].includes(l.node.type))
      if (needsLink) {
        const subnetsOfLb = links
          .filter((l) => ['alb', 'nlb'].includes(l.node.type))
          .flatMap((l) => selectSubnets(rc(ctx), l.node).subnets)
        const unique = [...new Map(subnetsOfLb.map((s) => [s.id, s])).values()]
        link = resource('aws_apigatewayv2_vpc_link', ctx.name(ctx.node.id, 'vpc_link'), {
          name: str(awsName(ctx, undefined, 120)),
          subnet_ids: subnetRefs(ctx, unique),
          tags: ctx.tags(),
        })
        blocks.push(link)
      }
      const single = links.length === 1
      for (const l of links) {
        const t = l.node
        const integration = glue(ctx, 'integration', t)
        const routeKey = single ? '$default' : `ANY /${slug(ctx.name(t.id))}`
        let attrs: Record<string, HclExpr | undefined> | undefined
        const extra: TfBlock[] = []
        if (t.type === 'lambda') {
          attrs = {
            integration_type: str('AWS_PROXY'),
            integration_uri: ctx.ref(t.id, 'aws_lambda_function', 'invoke_arn'),
            payload_format_version: str('2.0'),
          }
          extra.push(
            forEdge(
              resource('aws_lambda_permission', glue(ctx, 'allow', t), {
                statement_id: str('AllowAPIGatewayInvoke'),
                action: str('lambda:InvokeFunction'),
                function_name: ctx.ref(t.id, 'aws_lambda_function', 'function_name'),
                principal: str('apigateway.amazonaws.com'),
                source_arn: tpl(api('execution_arn'), '/*/*'),
              }),
              ctx,
              l,
            ),
          )
        } else if ((t.type === 'alb' || t.type === 'nlb') && needsLink) {
          attrs = {
            integration_type: str('HTTP_PROXY'),
            integration_method: str('ANY'),
            integration_uri: ctx.ref(t.id, 'aws_lb_listener', 'arn', 'listener'),
            connection_type: str('VPC_LINK'),
            connection_id: ctx.ref(ctx.node.id, 'aws_apigatewayv2_vpc_link', 'id', 'vpc_link'),
          }
        } else if (t.type === 'alb' || t.type === 'nlb') {
          attrs = {
            integration_type: str('HTTP_PROXY'),
            integration_method: str('ANY'),
            integration_uri: tpl('http://', ctx.ref(t.id, 'aws_lb', 'dns_name')),
          }
        } else if (t.type === 'ec2') {
          attrs = {
            integration_type: str('HTTP_PROXY'),
            integration_method: str('ANY'),
            integration_uri: tpl('http://', ctx.ref(t.id, 'aws_instance', 'public_dns')),
          }
        } else if (t.type === 'sqs') {
          const role = iamRole(ctx, {
            suffix: `role_${ctx.name(t.id)}`,
            service: 'apigateway.amazonaws.com',
            statements: [
              { actions: ['sqs:SendMessage'], resources: [ctx.ref(t.id, 'aws_sqs_queue', 'arn')] },
            ],
          })
          extra.push(
            ...role.blocks.map((b) => ({ ...b, nodeIds: [ctx.node.id, t.id], edgeId: l.edge.id })),
          )
          attrs = {
            integration_type: str('AWS_PROXY'),
            integration_subtype: str('SQS-SendMessage'),
            credentials_arn: role.arn,
            payload_format_version: str('1.0'),
            request_parameters: obj({
              QueueUrl: ctx.ref(t.id, 'aws_sqs_queue', 'id'),
              MessageBody: str('$request.body'),
            }),
          }
        } else {
          skipped.push(`${t.type} "${t.name}" (HTTP APIs have no direct integration)`)
          continue
        }
        blocks.push(
          forEdge(
            resource('aws_apigatewayv2_integration', integration, { api_id: api('id'), ...attrs }),
            ctx,
            l,
          ),
          forEdge(
            resource('aws_apigatewayv2_route', glue(ctx, 'route', t), {
              api_id: api('id'),
              route_key: str(routeKey),
              target: tpl(
                'integrations/',
                ctx.ref(
                  ctx.node.id,
                  'aws_apigatewayv2_integration',
                  'id',
                  `integration_${ctx.name(t.id)}`,
                ),
              ),
            }),
            ctx,
            l,
          ),
          ...extra,
        )
      }
      blocks.push(
        resource(
          'aws_apigatewayv2_stage',
          ctx.name(ctx.node.id, 'stage'),
          {
            api_id: api('id'),
            name: str('$default'),
            auto_deploy: bool(true),
          },
          [
            nested('default_route_settings', {
              throttling_rate_limit: rate,
              throttling_burst_limit: burst,
            }),
          ],
        ),
      )
      if (customDomain) {
        blocks.push(
          resource(
            'aws_apigatewayv2_domain_name',
            ctx.name(ctx.node.id, 'domain'),
            {
              domain_name: ctx.variable({
                name: 'custom_domain',
                type: 'string',
                default: customDomain,
                description: `Custom domain of ${ctx.node.name}`,
              }),
            },
            [
              nested('domain_name_configuration', {
                certificate_arn: ctx.variable({
                  name: 'certificate_arn',
                  type: 'string',
                  default: '',
                  description: `ARN of the ACM certificate for ${customDomain} (create or import one first)`,
                }),
                endpoint_type: str('REGIONAL'),
                security_policy: str('TLS_1_2'),
              }),
            ],
          ),
          resource('aws_apigatewayv2_api_mapping', ctx.name(ctx.node.id, 'mapping'), {
            api_id: api('id'),
            domain_name: ctx.ref(ctx.node.id, 'aws_apigatewayv2_domain_name', 'id', 'domain'),
            stage: ctx.ref(ctx.node.id, 'aws_apigatewayv2_stage', 'id', 'stage'),
          }),
        )
      }
      blocks.push(
        outputBlock(
          ctx.name(ctx.node.id, 'url'),
          ctx.ref(ctx.node.id, 'aws_apigatewayv2_api', 'api_endpoint'),
          `URL of ${ctx.node.name}`,
        ),
      )
    } else {
      const rest = (attr: string, resourceType = 'aws_api_gateway_rest_api', sfx?: string) =>
        ctx.ref(ctx.node.id, resourceType, attr, sfx)
      blocks.push(
        resource(
          'aws_api_gateway_rest_api',
          ctx.name(),
          { name: str(ctx.node.name || ctx.node.type) },
          [
            nested('endpoint_configuration', {
              types: list(str(regionalEndpoint ? 'REGIONAL' : 'EDGE')),
            }),
          ],
        ),
      )
      const restIds: HclExpr[] = []
      let callerDone = false
      for (const l of links) {
        const t = l.node
        const part = slug(ctx.name(t.id))
        const res = glue(ctx, 'res', t)
        const method = glue(ctx, 'method', t)
        const integration = glue(ctx, 'integration', t)
        const resourceRef = ctx.ref(
          ctx.node.id,
          'aws_api_gateway_resource',
          'id',
          `res_${ctx.name(t.id)}`,
        )
        const httpMethod = t.type === 'dynamodb' || t.type === 'sqs' ? 'POST' : 'ANY'
        let integrationAttrs: Record<string, HclExpr | undefined> | undefined
        const extra: TfBlock[] = []
        let responses = false
        let vpcLinkBlock: TfBlock | undefined
        if (t.type === 'lambda') {
          integrationAttrs = {
            type: str('AWS_PROXY'),
            integration_http_method: str('POST'),
            uri: ctx.ref(t.id, 'aws_lambda_function', 'invoke_arn'),
          }
          extra.push(
            forEdge(
              resource('aws_lambda_permission', glue(ctx, 'allow', t), {
                statement_id: str('AllowAPIGatewayInvoke'),
                action: str('lambda:InvokeFunction'),
                function_name: ctx.ref(t.id, 'aws_lambda_function', 'function_name'),
                principal: str('apigateway.amazonaws.com'),
                source_arn: tpl(rest('execution_arn'), '/*/*'),
              }),
              ctx,
              l,
            ),
          )
        } else if (t.type === 'dynamodb') {
          const role = iamRole(ctx, {
            suffix: `role_${ctx.name(t.id)}`,
            service: 'apigateway.amazonaws.com',
            statements: [
              {
                actions: ['dynamodb:PutItem'],
                resources: [ctx.ref(t.id, 'aws_dynamodb_table', 'arn')],
              },
            ],
          })
          extra.push(
            ...role.blocks.map((b) => ({ ...b, nodeIds: [ctx.node.id, t.id], edgeId: l.edge.id })),
          )
          responses = true
          integrationAttrs = {
            type: str('AWS'),
            integration_http_method: str('POST'),
            uri: tpl('arn:aws:apigateway:', ctx.region, ':dynamodb:action/PutItem'),
            credentials: role.arn,
            request_templates: obj([
              [
                'application/json',
                call(
                  'jsonencode',
                  obj({
                    TableName: ctx.ref(t.id, 'aws_dynamodb_table', 'name'),
                    Item: obj({ id: obj({ S: str('$context.requestId') }) }),
                  }),
                ),
              ],
            ]),
          }
        } else if (t.type === 'sqs') {
          const role = iamRole(ctx, {
            suffix: `role_${ctx.name(t.id)}`,
            service: 'apigateway.amazonaws.com',
            statements: [
              { actions: ['sqs:SendMessage'], resources: [ctx.ref(t.id, 'aws_sqs_queue', 'arn')] },
            ],
          })
          extra.push(
            ...role.blocks.map((b) => ({ ...b, nodeIds: [ctx.node.id, t.id], edgeId: l.edge.id })),
          )
          responses = true
          integrationAttrs = {
            type: str('AWS'),
            integration_http_method: str('POST'),
            uri: tpl(
              'arn:aws:apigateway:',
              ctx.region,
              ':sqs:path/',
              ctx.ref(ctx.node.id, 'data.aws_caller_identity', 'account_id', 'caller'),
              '/',
              ctx.ref(t.id, 'aws_sqs_queue', 'name'),
            ),
            credentials: role.arn,
            request_parameters: obj([
              [
                'integration.request.header.Content-Type',
                str("'application/x-www-form-urlencoded'"),
              ],
            ]),
            request_templates: obj([
              ['application/json', str('Action=SendMessage&MessageBody=$input.body')],
            ]),
          }
          if (!callerDone) {
            callerDone = true
            extra.push({
              ...dataSource('aws_caller_identity', ctx.name(ctx.node.id, 'caller')),
              nodeIds: [ctx.node.id],
            })
          }
        } else if (t.type === 'nlb' && vpcLink) {
          vpcLinkBlock = forEdge(
            resource('aws_api_gateway_vpc_link', glue(ctx, 'vpc_link', t), {
              name: str(`${awsName(ctx, undefined, 40)}-${slug(ctx.name(t.id))}`),
              target_arns: list(ctx.ref(t.id, 'aws_lb', 'arn')),
            }),
            ctx,
            l,
          )
          integrationAttrs = {
            type: str('HTTP_PROXY'),
            integration_http_method: str('ANY'),
            uri: tpl('http://', ctx.ref(t.id, 'aws_lb', 'dns_name')),
            connection_type: str('VPC_LINK'),
            connection_id: ctx.ref(
              ctx.node.id,
              'aws_api_gateway_vpc_link',
              'id',
              `vpc_link_${ctx.name(t.id)}`,
            ),
          }
        } else if (t.type === 'alb' && vpcLink) {
          skipped.push(
            `alb "${t.name}" (a REST API reaches a private load balancer through a Network Load Balancer)`,
          )
          continue
        } else if (t.type === 'alb' || t.type === 'nlb') {
          integrationAttrs = {
            type: str('HTTP_PROXY'),
            integration_http_method: str('ANY'),
            uri: tpl('http://', ctx.ref(t.id, 'aws_lb', 'dns_name')),
          }
        } else if (t.type === 'ec2') {
          integrationAttrs = {
            type: str('HTTP_PROXY'),
            integration_http_method: str('ANY'),
            uri: tpl('http://', ctx.ref(t.id, 'aws_instance', 'public_dns')),
          }
        } else {
          skipped.push(
            `${t.type} "${t.name}" (needs request mappings the playground does not model)`,
          )
          continue
        }
        const methodRef = ctx.ref(
          ctx.node.id,
          'aws_api_gateway_method',
          'id',
          `method_${ctx.name(t.id)}`,
        )
        const integrationRef = ctx.ref(
          ctx.node.id,
          'aws_api_gateway_integration',
          'id',
          `integration_${ctx.name(t.id)}`,
        )
        restIds.push(resourceRef, methodRef, integrationRef)
        blocks.push(
          ...(vpcLinkBlock ? [vpcLinkBlock] : []),
          forEdge(
            resource('aws_api_gateway_resource', res, {
              rest_api_id: rest('id'),
              parent_id: rest('root_resource_id'),
              path_part: str(part),
            }),
            ctx,
            l,
          ),
          forEdge(
            resource('aws_api_gateway_method', method, {
              rest_api_id: rest('id'),
              resource_id: resourceRef,
              http_method: str(httpMethod),
              authorization: str('NONE'),
            }),
            ctx,
            l,
          ),
          forEdge(
            resource('aws_api_gateway_integration', integration, {
              rest_api_id: rest('id'),
              resource_id: resourceRef,
              http_method: ctx.ref(
                ctx.node.id,
                'aws_api_gateway_method',
                'http_method',
                `method_${ctx.name(t.id)}`,
              ),
              ...integrationAttrs,
            }),
            ctx,
            l,
          ),
          ...extra,
        )
        if (responses) {
          blocks.push(
            forEdge(
              resource('aws_api_gateway_method_response', glue(ctx, 'response', t), {
                rest_api_id: rest('id'),
                resource_id: resourceRef,
                http_method: ctx.ref(
                  ctx.node.id,
                  'aws_api_gateway_method',
                  'http_method',
                  `method_${ctx.name(t.id)}`,
                ),
                status_code: str('200'),
              }),
              ctx,
              l,
            ),
            forEdge(
              resource(
                'aws_api_gateway_integration_response',
                glue(ctx, 'integration_response', t),
                {
                  rest_api_id: rest('id'),
                  resource_id: resourceRef,
                  http_method: ctx.ref(
                    ctx.node.id,
                    'aws_api_gateway_method',
                    'http_method',
                    `method_${ctx.name(t.id)}`,
                  ),
                  status_code: ctx.ref(
                    ctx.node.id,
                    'aws_api_gateway_method_response',
                    'status_code',
                    `response_${ctx.name(t.id)}`,
                  ),
                  depends_on: list(
                    ctx.ref(
                      ctx.node.id,
                      'aws_api_gateway_integration',
                      '',
                      `integration_${ctx.name(t.id)}`,
                    ),
                  ),
                },
              ),
              ctx,
              l,
            ),
          )
        }
      }
      blocks.push(
        resource(
          'aws_api_gateway_deployment',
          ctx.name(ctx.node.id, 'deployment'),
          {
            rest_api_id: rest('id'),
            triggers: obj({
              redeployment: call('sha1', call('jsonencode', list(...restIds))),
            }),
          },
          [nested('lifecycle', { create_before_destroy: bool(true) })],
        ),
        resource('aws_api_gateway_stage', ctx.name(ctx.node.id, 'stage'), {
          rest_api_id: rest('id'),
          deployment_id: ctx.ref(ctx.node.id, 'aws_api_gateway_deployment', 'id', 'deployment'),
          stage_name: str('prod'),
        }),
        resource(
          'aws_api_gateway_method_settings',
          ctx.name(ctx.node.id, 'throttling'),
          {
            rest_api_id: rest('id'),
            stage_name: ctx.ref(ctx.node.id, 'aws_api_gateway_stage', 'stage_name', 'stage'),
            method_path: str('*/*'),
          },
          [nested('settings', { throttling_rate_limit: rate, throttling_burst_limit: burst })],
        ),
      )
      if (customDomain) {
        blocks.push(
          resource(
            'aws_api_gateway_domain_name',
            ctx.name(ctx.node.id, 'domain'),
            {
              domain_name: ctx.variable({
                name: 'custom_domain',
                type: 'string',
                default: customDomain,
                description: `Custom domain of ${ctx.node.name}`,
              }),
              regional_certificate_arn: regionalEndpoint
                ? ctx.variable({
                    name: 'certificate_arn',
                    type: 'string',
                    default: '',
                    description: `ARN of the ACM certificate for ${customDomain} (create or import one first)`,
                  })
                : undefined,
              certificate_arn: regionalEndpoint
                ? undefined
                : ctx.variable({
                    name: 'certificate_arn',
                    type: 'string',
                    default: '',
                    description: `ARN of the ACM certificate for ${customDomain} in us-east-1 (create or import one first)`,
                  }),
            },
            [
              nested('endpoint_configuration', {
                types: list(str(regionalEndpoint ? 'REGIONAL' : 'EDGE')),
              }),
            ],
          ),
          resource('aws_api_gateway_base_path_mapping', ctx.name(ctx.node.id, 'mapping'), {
            api_id: rest('id'),
            stage_name: ctx.ref(ctx.node.id, 'aws_api_gateway_stage', 'stage_name', 'stage'),
            domain_name: ctx.ref(
              ctx.node.id,
              'aws_api_gateway_domain_name',
              'domain_name',
              'domain',
            ),
          }),
        )
      }
      blocks.push(
        outputBlock(
          ctx.name(ctx.node.id, 'url'),
          ctx.ref(ctx.node.id, 'aws_api_gateway_stage', 'invoke_url', 'stage'),
          `URL of ${ctx.node.name}`,
        ),
      )
    }
    const first = blocks[0]
    if (first && skipped.length > 0) {
      first.comment = `${ctx.node.name || ctx.node.type} (api-gateway). Not generated: ${skipped.join('; ')}`
    }
    return blocks
  },
}

/** The `origin` blocks of a distribution and what they need, from its outgoing edges. */
const cloudfront: TerraformMapper = {
  componentId: 'cloudfront',
  map: (ctx) => {
    const links = targetsOf(ctx, ['s3', 'alb', 'nlb', 'ec2', 'api-gateway', 'lambda'])
    const alt = cfgString(ctx.node, 'alternateDomain', '')
    const vpcOrigin = cfgBool(ctx.node, 'vpcOrigin', false)
    const ttl = cfgNumber(ctx.node, 'defaultTtlSeconds', 86400)
    const viewer = cfgString(ctx.node, 'viewerProtocolPolicy', 'redirect-to-https')
    const blocks: TfBlock[] = [
      resource(
        'aws_cloudfront_cache_policy',
        ctx.name(ctx.node.id, 'cache'),
        {
          name: str(ctx.name(ctx.node.id, 'cache').replace(/_/g, '-')),
          default_ttl: num(ttl),
          min_ttl: num(0),
          max_ttl: num(Math.max(ttl, 31536000)),
        },
        [
          nested('parameters_in_cache_key_and_forwarded_to_origin', {}, [
            nested('cookies_config', { cookie_behavior: str('none') }),
            nested('headers_config', { header_behavior: str('none') }),
            nested('query_strings_config', { query_string_behavior: str('none') }),
          ]),
        ],
      ),
    ]
    const origins: ReturnType<typeof nested>[] = []
    const ids: string[] = []
    for (const l of links) {
      const t = l.node
      const originId = slug(ctx.name(t.id))
      if (t.type === 's3') {
        const oac = glue(ctx, 'oac', t)
        blocks.push(
          forEdge(
            resource('aws_cloudfront_origin_access_control', oac, {
              name: str(oac.replace(/_/g, '-')),
              origin_access_control_origin_type: str('s3'),
              signing_behavior: str('always'),
              signing_protocol: str('sigv4'),
            }),
            ctx,
            l,
          ),
        )
        origins.push(
          nested('origin', {
            domain_name: ctx.ref(t.id, 'aws_s3_bucket', 'bucket_regional_domain_name'),
            origin_id: str(originId),
            origin_access_control_id: ctx.ref(
              ctx.node.id,
              'aws_cloudfront_origin_access_control',
              'id',
              `oac_${ctx.name(t.id)}`,
            ),
          }),
        )
      } else if (t.type === 'lambda') {
        const oac = glue(ctx, 'oac', t)
        const url = glue(ctx, 'url', t)
        blocks.push(
          forEdge(
            resource('aws_lambda_function_url', url, {
              function_name: ctx.ref(t.id, 'aws_lambda_function', 'function_name'),
              authorization_type: str('AWS_IAM'),
            }),
            ctx,
            l,
          ),
          forEdge(
            resource('aws_cloudfront_origin_access_control', oac, {
              name: str(oac.replace(/_/g, '-')),
              origin_access_control_origin_type: str('lambda'),
              signing_behavior: str('always'),
              signing_protocol: str('sigv4'),
            }),
            ctx,
            l,
          ),
          forEdge(
            resource('aws_lambda_permission', glue(ctx, 'allow', t), {
              statement_id: str('AllowCloudFrontInvoke'),
              action: str('lambda:InvokeFunctionUrl'),
              function_name: ctx.ref(t.id, 'aws_lambda_function', 'function_name'),
              principal: str('cloudfront.amazonaws.com'),
              source_arn: ctx.ref(ctx.node.id, 'aws_cloudfront_distribution', 'arn', undefined, {
                order: false,
              }),
            }),
            ctx,
            l,
          ),
        )
        origins.push(
          nested(
            'origin',
            {
              domain_name: call(
                'trimsuffix',
                call(
                  'trimprefix',
                  ctx.ref(
                    ctx.node.id,
                    'aws_lambda_function_url',
                    'function_url',
                    `url_${ctx.name(t.id)}`,
                  ),
                  str('https://'),
                ),
                str('/'),
              ),
              origin_id: str(originId),
              origin_access_control_id: ctx.ref(
                ctx.node.id,
                'aws_cloudfront_origin_access_control',
                'id',
                `oac_${ctx.name(t.id)}`,
              ),
            },
            [
              nested('custom_origin_config', {
                http_port: num(80),
                https_port: num(443),
                origin_protocol_policy: str('https-only'),
                origin_ssl_protocols: list(str('TLSv1.2')),
              }),
            ],
          ),
        )
      } else if (t.type === 'alb' || t.type === 'nlb') {
        if (vpcOrigin) {
          const vo = glue(ctx, 'vpc_origin', t)
          blocks.push(
            forEdge(
              resource('aws_cloudfront_vpc_origin', vo, {}, [
                nested(
                  'vpc_origin_endpoint_config',
                  {
                    name: str(vo.replace(/_/g, '-')),
                    arn: ctx.ref(t.id, 'aws_lb', 'arn'),
                    http_port: num(80),
                    https_port: num(443),
                    origin_protocol_policy: str('http-only'),
                  },
                  [
                    nested('origin_ssl_protocols', {
                      items: list(str('TLSv1.2')),
                      quantity: num(1),
                    }),
                  ],
                ),
              ]),
              ctx,
              l,
            ),
          )
          origins.push(
            nested(
              'origin',
              {
                domain_name: ctx.ref(t.id, 'aws_lb', 'dns_name'),
                origin_id: str(originId),
              },
              [
                nested('vpc_origin_config', {
                  vpc_origin_id: ctx.ref(
                    ctx.node.id,
                    'aws_cloudfront_vpc_origin',
                    'id',
                    `vpc_origin_${ctx.name(t.id)}`,
                  ),
                }),
              ],
            ),
          )
        } else {
          origins.push(
            nested(
              'origin',
              { domain_name: ctx.ref(t.id, 'aws_lb', 'dns_name'), origin_id: str(originId) },
              [
                nested('custom_origin_config', {
                  http_port: num(80),
                  https_port: num(443),
                  origin_protocol_policy: str('https-only'),
                  origin_ssl_protocols: list(str('TLSv1.2')),
                }),
              ],
            ),
          )
        }
      } else if (t.type === 'ec2') {
        origins.push(
          nested(
            'origin',
            { domain_name: ctx.ref(t.id, 'aws_instance', 'public_dns'), origin_id: str(originId) },
            [
              nested('custom_origin_config', {
                http_port: num(80),
                https_port: num(443),
                origin_protocol_policy: str('http-only'),
                origin_ssl_protocols: list(str('TLSv1.2')),
              }),
            ],
          ),
        )
      } else if (t.type === 'api-gateway') {
        const rest = apiTypeOf(t) === 'rest'
        origins.push(
          nested(
            'origin',
            {
              domain_name: apiDomain(ctx, t.id, rest ? 'rest' : 'http'),
              origin_id: str(originId),
              origin_path: rest ? str('/prod') : undefined,
            },
            [
              nested('custom_origin_config', {
                http_port: num(80),
                https_port: num(443),
                origin_protocol_policy: str('https-only'),
                origin_ssl_protocols: list(str('TLSv1.2')),
              }),
            ],
          ),
        )
      }
      ids.push(originId)
    }
    if (origins.length === 0) {
      // A distribution needs an origin: this one stays a placeholder until something is connected.
      origins.push(
        nested('origin', { domain_name: str('example.com'), origin_id: str('placeholder') }, [
          nested('custom_origin_config', {
            http_port: num(80),
            https_port: num(443),
            origin_protocol_policy: str('https-only'),
            origin_ssl_protocols: list(str('TLSv1.2')),
          }),
        ]),
      )
      ids.push('placeholder')
    }
    const cache = ctx.ref(ctx.node.id, 'aws_cloudfront_cache_policy', 'id', 'cache')
    const firstS3 = links[0]?.node.type === 's3'
    const behaviors = ids.slice(1).map((id) =>
      nested('ordered_cache_behavior', {
        path_pattern: str(`/${id}/*`),
        target_origin_id: str(id),
        viewer_protocol_policy: str(viewer),
        allowed_methods: list(
          ...['GET', 'HEAD', 'OPTIONS', 'PUT', 'POST', 'PATCH', 'DELETE'].map(str),
        ),
        cached_methods: list(str('GET'), str('HEAD')),
        cache_policy_id: cache,
        compress: bool(true),
      }),
    )
    blocks.push(
      resource(
        'aws_cloudfront_distribution',
        ctx.name(),
        {
          enabled: bool(true),
          comment: str(ctx.node.name || ctx.node.type),
          price_class: str(cfgString(ctx.node, 'priceClass', 'PriceClass_All')),
          aliases: alt ? list(str(alt)) : undefined,
          tags: ctx.tags(),
        },
        [
          ...origins,
          nested('default_cache_behavior', {
            target_origin_id: str(ids[0] as string),
            viewer_protocol_policy: str(viewer),
            allowed_methods: firstS3
              ? list(str('GET'), str('HEAD'))
              : list(...['GET', 'HEAD', 'OPTIONS', 'PUT', 'POST', 'PATCH', 'DELETE'].map(str)),
            cached_methods: list(str('GET'), str('HEAD')),
            cache_policy_id: cache,
            compress: bool(true),
          }),
          ...behaviors,
          nested('restrictions', {}, [
            nested('geo_restriction', { restriction_type: str('none') }),
          ]),
          nested(
            'viewer_certificate',
            alt
              ? {
                  acm_certificate_arn: ctx.variable({
                    name: 'certificate_arn',
                    type: 'string',
                    default: '',
                    description: `ARN of the ACM certificate for ${alt} (must be in us-east-1)`,
                  }),
                  ssl_support_method: str('sni-only'),
                  minimum_protocol_version: str('TLSv1.2_2021'),
                }
              : { cloudfront_default_certificate: bool(true) },
          ),
        ],
      ),
      outputBlock(
        ctx.name(ctx.node.id, 'domain_name'),
        ctx.ref(ctx.node.id, 'aws_cloudfront_distribution', 'domain_name'),
        `Domain name of ${ctx.node.name}`,
      ),
    )
    return blocks
  },
}

const route53: TerraformMapper = {
  componentId: 'route53',
  map: (ctx) => {
    const zoneType = cfgString(ctx.node, 'zoneType', 'public')
    const policy = cfgString(ctx.node, 'routingPolicy', 'simple')
    const links = targetsOf(ctx, ['alb', 'nlb', 'cloudfront', 's3', 'api-gateway'])
    const zoneName = ctx.variable({
      name: 'zone_name',
      type: 'string',
      default: cfgString(ctx.node, 'zoneName', 'example.com'),
      description: `Domain name of the hosted zone ${ctx.node.name || ''}`.trim(),
    })
    const privateVpc =
      zoneType === 'private'
        ? (links.map((l) => ctx.index.ancestorOfType(l.node.id, 'vpc')).find(Boolean) ??
          ctx.index.nodesOfType('vpc')[0])
        : undefined
    if (zoneType === 'private' && !privateVpc)
      throw new Error('A private hosted zone needs a VPC in the design')
    const blocks: TfBlock[] = [
      resource(
        'aws_route53_zone',
        ctx.name(),
        { name: zoneName, tags: ctx.tags() },
        privateVpc ? [nested('vpc', { vpc_id: ctx.ref(privateVpc.id, 'aws_vpc') })] : [],
      ),
    ]
    const zone = (attr: string) => ctx.ref(ctx.node.id, 'aws_route53_zone', attr)
    const skipped: string[] = []
    let index = 0
    for (const l of links) {
      const t = l.node
      let alias: { name: HclExpr; zone_id: HclExpr } | undefined
      let cname: HclExpr | undefined
      if (t.type === 'alb' || t.type === 'nlb') {
        alias = {
          name: ctx.ref(t.id, 'aws_lb', 'dns_name'),
          zone_id: ctx.ref(t.id, 'aws_lb', 'zone_id'),
        }
      } else if (t.type === 'cloudfront') {
        alias = {
          name: ctx.ref(t.id, 'aws_cloudfront_distribution', 'domain_name'),
          zone_id: ctx.ref(t.id, 'aws_cloudfront_distribution', 'hosted_zone_id'),
        }
      } else if (t.type === 's3') {
        if (!cfgBool(t, 'staticWebsite', false)) {
          skipped.push(`s3 "${t.name}" (only a static website bucket has an alias endpoint)`)
          continue
        }
        alias = {
          name: ctx.ref(t.id, 'aws_s3_bucket_website_configuration', 'website_domain', 'website'),
          zone_id: ctx.ref(t.id, 'aws_s3_bucket', 'hosted_zone_id'),
        }
      } else {
        const rest = apiTypeOf(t) === 'rest'
        if (cfgString(t, 'customDomain', '')) {
          alias = rest
            ? {
                name: ctx.ref(
                  t.id,
                  'aws_api_gateway_domain_name',
                  'regional_domain_name',
                  'domain',
                ),
                zone_id: ctx.ref(t.id, 'aws_api_gateway_domain_name', 'regional_zone_id', 'domain'),
              }
            : {
                name: ctx.ref(
                  t.id,
                  'aws_apigatewayv2_domain_name',
                  'domain_name_configuration[0].target_domain_name',
                  'domain',
                ),
                zone_id: ctx.ref(
                  t.id,
                  'aws_apigatewayv2_domain_name',
                  'domain_name_configuration[0].hosted_zone_id',
                  'domain',
                ),
              }
        } else {
          cname = apiDomain(ctx, t.id, rest ? 'rest' : 'http')
        }
      }
      const simple = policy === 'simple'
      const name = simple && index > 0 ? tpl(slug(ctx.name(t.id)), '.', zone('name')) : zone('name')
      const identifier = simple ? undefined : str(slug(ctx.name(t.id)))
      const routing: ReturnType<typeof nested>[] = []
      if (policy === 'weighted')
        routing.push(
          nested('weighted_routing_policy', { weight: num(Math.floor(100 / links.length)) }),
        )
      else if (policy === 'latency')
        routing.push(nested('latency_routing_policy', { region: ctx.region }))
      else if (policy === 'failover')
        routing.push(
          nested('failover_routing_policy', { type: str(index === 0 ? 'PRIMARY' : 'SECONDARY') }),
        )
      else if (policy === 'geolocation')
        routing.push(nested('geolocation_routing_policy', { country: str('*') }))
      const blocksFor = cname
        ? resource(
            'aws_route53_record',
            glue(ctx, 'record', t),
            {
              zone_id: zone('zone_id'),
              name,
              type: str('CNAME'),
              ttl: num(cfgNumber(ctx.node, 'ttlSeconds', 60)),
              records: list(cname),
              set_identifier: identifier,
            },
            routing,
          )
        : resource(
            'aws_route53_record',
            glue(ctx, 'record', t),
            {
              zone_id: zone('zone_id'),
              name,
              type: str('A'),
              set_identifier: identifier,
            },
            [
              ...routing,
              nested('alias', {
                name: alias?.name,
                zone_id: alias?.zone_id,
                evaluate_target_health: bool(true),
              }),
            ],
          )
      blocks.push(forEdge(blocksFor, ctx, l))
      index++
    }
    if (skipped.length > 0 && blocks[0]) {
      blocks[0].comment = `${ctx.node.name || ctx.node.type} (route53). Not generated: ${skipped.join('; ')}`
    }
    blocks.push(
      outputBlock(
        ctx.name(ctx.node.id, 'name_servers'),
        zone('name_servers'),
        `Name servers of ${ctx.node.name}`,
      ),
    )
    return blocks
  },
}

const mappers: TerraformMapper[] = [
  ec2,
  autoScalingGroup,
  { componentId: 'alb', map: loadBalancer('application') },
  { componentId: 'nlb', map: loadBalancer('network') },
  lambda,
  rds,
  elasticache,
  dynamodb,
  s3,
  sqs,
  apiGateway,
  cloudfront,
  route53,
]

export default mappers
