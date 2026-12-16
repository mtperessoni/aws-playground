import { isPublicSubnet } from '@/core/reachability'
import type { Rule, Violation } from '@/core/rules/types'
import { getInstanceType } from '@/modules/services/instanceTypes'
import { ex, flag, nameOf, num, str } from '@/modules/services/topology'
import { analyzeContainers } from './analysis'
import { fargateMemoryHint, isValidFargateSize } from './fargateSizes'
import { CTR, clusterHasEc2, clusterHasFargate } from './ids'
import { AWS, listProblems, noSubnets, placementRule } from './kit'
import { baseFreeAddresses, pickSubnets } from './topology'

const FARGATE_NET_DOC = `${AWS}/AmazonECS/latest/developerguide/fargate-task-networking.html`
const TASK_DEF_DOC = `${AWS}/AmazonECS/latest/developerguide/task_definition_parameters.html`
const VPC_CONFIG_DOC = `${AWS}/AmazonECS/latest/APIReference/API_AwsVpcConfiguration.html`
const MAX_SUBNETS = 16

const placements = [
  placementRule({
    id: 'ctr.ecs.in-vpc',
    type: CTR.ecsCluster,
    parents: ['vpc'],
    what: 'An ECS cluster is drawn in the VPC its tasks run in, not in {{where}}.',
    why: 'An ECS cluster only groups tasks. The network they use is a VPC: awsvpc tasks and container instances take addresses from its subnets, so the playground draws the cluster where they live.',
    req: 'REQ-007.5',
    docUrl: `${AWS}/AmazonECS/latest/developerguide/clusters.html`,
    lesson: { lessonId: 'ecs-cluster', section: 'how-it-works' },
  }),
  placementRule({
    id: 'ctr.ecs.service.in-cluster',
    type: CTR.ecsService,
    parents: [CTR.ecsCluster],
    what: 'An ECS service belongs to an ECS cluster, not to {{where}}.',
    why: 'A service keeps tasks running in one cluster: you name the cluster when you create it.',
    req: 'REQ-007.5',
    docUrl: `${AWS}/AmazonECS/latest/developerguide/ecs_services.html`,
    lesson: { lessonId: 'ecs-service', section: 'how-it-works' },
  }),
]

const fargateAwsvpc: Rule = {
  id: 'ctr.ecs.fargate-awsvpc',
  title: 'Fargate tasks use the awsvpc network mode',
  severity: 'block',
  docUrl: TASK_DEF_DOC,
  req: 'REQ-007.5',
  lesson: { lessonId: 'ecs-service', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.ecsService)) {
      const mode = str(node.config, 'networkMode', 'awsvpc')
      if (str(node.config, 'launchType', 'FARGATE') !== 'FARGATE' || mode === 'awsvpc') continue
      out.push({
        nodeIds: [node.id],
        what: ex(
          'ctr.ecs.fargate-awsvpc.what',
          'The Fargate service {{name}} uses the {{mode}} network mode; Fargate tasks need awsvpc.',
          { name: nameOf(node), mode },
        ),
        why: ex(
          'ctr.ecs.fargate-awsvpc.why',
          'On Fargate there is no server of yours to run a Docker bridge on: every task gets its own network interface and address in your subnet. Use awsvpc, or the EC2 launch type for bridge and host modes.',
        ),
      })
    }
    return out
  },
}

const fargateSize: Rule = {
  id: 'ctr.ecs.fargate-size',
  title: 'Fargate tasks use a supported CPU and memory pair',
  severity: 'block',
  docUrl: TASK_DEF_DOC,
  req: 'REQ-007.5',
  lesson: { lessonId: 'ecs-service', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.ecsService)) {
      if (str(node.config, 'launchType', 'FARGATE') !== 'FARGATE') continue
      const cpu = num(node.config, 'cpu', 256)
      const mem = num(node.config, 'memoryMiB', 512)
      if (isValidFargateSize(cpu, mem)) continue
      out.push({
        nodeIds: [node.id],
        what: ex(
          'ctr.ecs.fargate-size.what',
          '{{name}} asks Fargate for {{cpu}} CPU units and {{mem}} MiB, a pair Fargate does not offer.',
          { name: nameOf(node), cpu, mem },
        ),
        why: ex(
          'ctr.ecs.fargate-size.why',
          `Fargate sizes a task by one of a fixed list of CPU values and a memory range for each. ${fargateMemoryHint(cpu)}.`,
        ),
      })
    }
    return out
  },
}

const ecsCapacity: Rule = {
  id: 'ctr.ecs.capacity',
  title: 'An ECS cluster has capacity for the launch types of its services',
  severity: 'warn',
  docUrl: `${AWS}/AmazonECS/latest/developerguide/clusters.html`,
  req: 'REQ-007.5',
  lesson: { lessonId: 'ecs-cluster', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.ecsCluster)) {
      const ec2 = clusterHasEc2(node.config)
      if (!clusterHasFargate(node.config)) {
        for (const svc of ctx.index.children(node.id)) {
          if (svc.type !== CTR.ecsService || str(svc.config, 'launchType', 'FARGATE') !== 'FARGATE')
            continue
          out.push({
            nodeIds: [node.id, svc.id],
            discriminator: `fargate:${svc.id}`,
            what: ex(
              'ctr.ecs.capacity.fargate',
              'The service {{service}} uses the Fargate launch type but {{name}} runs on EC2 capacity only.',
              { service: nameOf(svc), name: nameOf(node) },
            ),
            why: ex(
              'ctr.ecs.capacity.fargate.why',
              'A cluster lists the capacity its tasks run on (Fargate, EC2 or both) and this one lists EC2 only. Set the cluster capacity to Fargate and EC2, or move the service to the EC2 launch type.',
            ),
          })
        }
      }
      if (ec2) continue
      for (const svc of ctx.index.children(node.id)) {
        if (svc.type !== CTR.ecsService || str(svc.config, 'launchType', 'FARGATE') !== 'EC2')
          continue
        out.push({
          nodeIds: [node.id, svc.id],
          discriminator: `ec2:${svc.id}`,
          what: ex(
            'ctr.ecs.capacity.ec2',
            'The service {{service}} uses the EC2 launch type but {{name}} has no EC2 capacity.',
            { service: nameOf(svc), name: nameOf(node) },
          ),
          why: ex(
            'ctr.ecs.capacity.ec2.why',
            'The EC2 launch type places tasks on container instances registered with the cluster. With none, the tasks cannot be placed. Turn on EC2 capacity in the cluster, or use Fargate.',
          ),
        })
      }
    }
    return out
  },
}

const ecsInstanceType: Rule = {
  id: 'ctr.ecs.instance-type',
  title: 'The playground knows the instance type of an ECS cluster',
  severity: 'warn',
  docUrl: `${AWS}/AmazonECS/latest/developerguide/clusters.html`,
  assumed: true,
  req: 'REQ-007.5',
  lesson: { lessonId: 'ecs-cluster', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.ecsCluster)) {
      if (!clusterHasEc2(node.config)) continue
      const type = str(node.config, 'ec2InstanceType', 'm5.large')
      if (getInstanceType(type)) continue
      out.push({
        nodeIds: [node.id],
        what: ex(
          'ctr.ecs.instance-type.what',
          'The playground has no data for {{type}}, the container instance type of {{name}}.',
          { type, name: nameOf(node) },
        ),
        why: ex(
          'ctr.ecs.instance-type.why',
          'The playground sizes EC2 capacity from its table of instance types. This is a gap in that table, not an AWS rule: pick a listed type.',
        ),
      })
    }
    return out
  },
}

const ecsSubnets: Rule = {
  id: 'ctr.ecs.subnets',
  title: 'An awsvpc service uses up to 16 subnets of one VPC',
  severity: 'block',
  docUrl: VPC_CONFIG_DOC,
  req: 'REQ-007.5',
  lesson: { lessonId: 'ecs-service', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.ecsService)) {
      // Bridge, host and none modes use the network of the container instance, not subnets of the service.
      if (str(node.config, 'networkMode', 'awsvpc') !== 'awsvpc') continue
      const sel = pickSubnets(ctx, node, 'private-first')
      if (!sel.vpc && !sel.explicit) continue
      const subject = 'An awsvpc service'
      out.push(
        ...listProblems(ctx, node, sel, 'ctr.ecs.subnets', subject),
        ...noSubnets(node, sel, 'ctr.ecs.subnets', subject),
      )
      if (sel.subnets.length > MAX_SUBNETS)
        out.push({
          nodeIds: [node.id],
          discriminator: 'too-many',
          what: ex(
            'ctr.ecs.subnets.many',
            '{{name}} lists {{count}} subnets; a service can use {{max}} at most.',
            { name: nameOf(node), count: sel.subnets.length, max: MAX_SUBNETS },
          ),
          why: ex(
            'ctr.ecs.subnets.many.why',
            'The awsvpc configuration of a service accepts up to 16 subnets, all in one VPC.',
          ),
        })
    }
    return out
  },
}

const publicIp: Rule = {
  id: 'ctr.ecs.public-ip',
  title: 'Fargate tasks need a public IP in a public subnet, or a NAT gateway in a private one',
  severity: 'warn',
  docUrl: FARGATE_NET_DOC,
  req: 'REQ-007.5',
  lesson: { lessonId: 'ecs-service', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.ecsService)) {
      if (str(node.config, 'launchType', 'FARGATE') !== 'FARGATE') continue
      if (str(node.config, 'networkMode', 'awsvpc') !== 'awsvpc') continue
      const sel = pickSubnets(ctx, node, 'private-first')
      const pub = sel.subnets.filter((s) => isPublicSubnet(ctx.design, s.id))
      const priv = sel.subnets.length - pub.length
      const assign = flag(node.config, 'assignPublicIp')
      if (pub.length > 0 && !assign)
        out.push({
          nodeIds: [node.id],
          discriminator: 'public-no-ip',
          what: ex(
            'ctr.ecs.public-ip.missing',
            'The Fargate service {{name}} runs in public subnets ({{subnets}}) without a public IP for its tasks.',
            { name: nameOf(node), subnets: pub.map(nameOf).join(', ') },
          ),
          why: ex(
            'ctr.ecs.public-ip.missing.why',
            'A Fargate task must reach the internet or a VPC endpoint to pull its image. In a public subnet that takes a public IP on the task network interface; without it the task fails to start. Turn on "Public IP for tasks", or use private subnets with a NAT gateway.',
          ),
        })
      if (priv > 0 && assign)
        out.push({
          nodeIds: [node.id],
          discriminator: 'private-with-ip',
          what: ex(
            'ctr.ecs.public-ip.useless',
            '{{name}} asks for a public IP but runs in private subnets.',
            { name: nameOf(node) },
          ),
          why: ex(
            'ctr.ecs.public-ip.useless.why',
            'A public IP only works in a subnet that routes to an internet gateway. In a private subnet the task reaches the internet through a NAT gateway instead.',
          ),
        })
    }
    return out
  },
}

const ecsAddresses: Rule = {
  id: 'ctr.ecs.subnet-addresses',
  title: 'The subnets of awsvpc tasks and container instances have addresses for them',
  severity: 'warn',
  docUrl: FARGATE_NET_DOC,
  req: 'REQ-007.5',
  lesson: { lessonId: 'ecs-service', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    const { ecs } = analyzeContainers(ctx.design)
    for (const node of ctx.index.nodesOfType(CTR.ecsService)) {
      if (str(node.config, 'networkMode', 'awsvpc') !== 'awsvpc') continue
      for (const subnet of pickSubnets(ctx, node, 'private-first').subnets) {
        const free = baseFreeAddresses(ctx, subnet)
        const peak = ecs.peak[subnet.id] ?? 0
        const desired = ecs.desired[subnet.id] ?? 0
        if (free >= peak) continue
        out.push({
          nodeIds: [node.id, subnet.id],
          discriminator: `ips:${subnet.id}`,
          what: ex(
            'ctr.ecs.subnet-addresses.what',
            'The subnet {{subnet}} has {{free}} free addresses but the tasks and instances of ECS need {{need}} there {{when}}.',
            {
              subnet: nameOf(subnet),
              free: Math.max(0, free),
              need: peak,
              when: free < desired ? 'right away' : 'at the maximum task count',
            },
          ),
          why: ex(
            'ctr.ecs.subnet-addresses.why',
            'In awsvpc mode every task has its own network interface with an address from the subnet, and so does every container instance. When the subnet is full, new tasks cannot start.',
          ),
        })
      }
    }
    return out
  },
}

const rules: Rule[] = [
  ...placements,
  fargateAwsvpc,
  fargateSize,
  ecsCapacity,
  ecsInstanceType,
  ecsSubnets,
  publicIp,
  ecsAddresses,
]

export default rules
