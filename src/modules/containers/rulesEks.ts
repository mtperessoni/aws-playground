import { isPublicSubnet } from '@/core/reachability'
import type { Rule, Violation } from '@/core/rules/types'
import { getInstanceType } from '@/modules/services/instanceTypes'
import { azIds, ex, flag, nameOf, str, vpcOf } from '@/modules/services/topology'
import { analyzeContainers, type ClusterAnalysis, type ScenarioResult } from './analysis'
import { CTR } from './ids'
import { AWS, listProblems, noSubnets, placementRule } from './kit'
import { appPodCapacity } from './pods'
import { baseFreeAddresses, pickSubnets } from './topology'

const EKS_VPC_DOC = `${AWS}/eks/latest/userguide/network-reqs.html`

// ---------------------------------------------------------------------------------------------
// Placement (REQ-007.1, REQ-007.2)
// ---------------------------------------------------------------------------------------------

const placements = [
  placementRule({
    id: 'ctr.eks.in-vpc',
    type: CTR.eksCluster,
    parents: ['vpc'],
    what: 'An EKS cluster sits in a VPC, not in {{where}}.',
    why: 'You give EKS a VPC and subnets when you create a cluster: it puts network interfaces for the control plane in them, and your nodes and pods take addresses from them.',
    req: 'REQ-007.1',
    docUrl: EKS_VPC_DOC,
    lesson: { lessonId: 'eks-cluster', section: 'how-it-works' },
  }),
  placementRule({
    id: 'ctr.eks.nodegroup.in-cluster',
    type: CTR.nodeGroup,
    parents: [CTR.eksCluster],
    what: 'A managed node group belongs to an EKS cluster, not to {{where}}.',
    why: 'A node group is created for one cluster: its nodes register with that cluster and nothing else.',
    req: 'REQ-007.2',
    docUrl: `${AWS}/eks/latest/userguide/managed-node-groups.html`,
    lesson: { lessonId: 'eks-node-group', section: 'how-it-works' },
  }),
  placementRule({
    id: 'ctr.eks.fargate.in-cluster',
    type: CTR.fargateProfile,
    parents: [CTR.eksCluster],
    what: 'A Fargate profile belongs to an EKS cluster, not to {{where}}.',
    why: 'A profile declares which pods of one cluster run on Fargate; it means nothing outside a cluster.',
    req: 'REQ-007.2',
    docUrl: `${AWS}/eks/latest/userguide/fargate-profile.html`,
    lesson: { lessonId: 'fargate-profile', section: 'how-it-works' },
  }),
]

// ---------------------------------------------------------------------------------------------
// REQ-007.1: the VPC and subnets of a cluster
// ---------------------------------------------------------------------------------------------

const twoAzs: Rule = {
  id: 'ctr.eks.two-azs',
  title: 'An EKS cluster needs subnets in at least two Availability Zones',
  severity: 'block',
  docUrl: EKS_VPC_DOC,
  req: 'REQ-007.1',
  lesson: { lessonId: 'eks-cluster', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.eksCluster)) {
      const sel = pickSubnets(ctx, node, 'all')
      if (!sel.vpc && !sel.explicit) continue
      out.push(...listProblems(ctx, node, sel, 'ctr.eks.two-azs', 'An EKS cluster'))
      const azs = azIds(ctx, sel.subnets)
      if (azs.size < 2)
        out.push({
          nodeIds: [node.id],
          discriminator: 'azs',
          what: ex(
            'ctr.eks.two-azs.what',
            '{{name}} has subnets in {{count}} Availability Zone(s); an EKS cluster needs at least two.',
            { name: nameOf(node), count: azs.size },
          ),
          why: ex(
            'ctr.eks.two-azs.why',
            'EKS asks for at least two subnets in different Availability Zones when you create a cluster, so the control plane network interfaces survive the loss of one zone. Add a subnet in a second AZ.',
          ),
        })
    }
    return out
  },
}

const vpcDns: Rule = {
  id: 'ctr.eks.vpc-dns',
  title: 'The VPC of an EKS cluster needs DNS hostnames and DNS resolution',
  severity: 'warn',
  docUrl: EKS_VPC_DOC,
  req: 'REQ-007.1',
  lesson: { lessonId: 'eks-cluster', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.eksCluster)) {
      const vpc = vpcOf(ctx, node)
      if (!vpc) continue
      const missing = [
        flag(vpc.config, 'enableDnsHostnames', true) ? '' : 'DNS hostnames',
        flag(vpc.config, 'enableDnsSupport', true) ? '' : 'DNS resolution',
      ].filter(Boolean)
      if (missing.length === 0) continue
      out.push({
        nodeIds: [node.id, vpc.id],
        what: ex(
          'ctr.eks.vpc-dns.what',
          '{{name}} is in {{vpc}}, which has {{missing}} turned off.',
          { name: nameOf(node), vpc: nameOf(vpc), missing: missing.join(' and ') },
        ),
        why: ex(
          'ctr.eks.vpc-dns.why',
          "EKS needs both DNS attributes on the cluster's VPC: without them nodes cannot register with the cluster. AWS lets you create the cluster anyway, so this is a warning, not a refusal. Turn both switches on in the VPC settings.",
        ),
      })
    }
    return out
  },
}

const subnetAddresses: Rule = {
  id: 'ctr.eks.subnet-addresses',
  title: 'Each EKS cluster subnet needs at least 6 free addresses (16 recommended)',
  severity: 'block',
  docUrl: EKS_VPC_DOC,
  req: 'REQ-007.1',
  lesson: { lessonId: 'eks-cluster', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.eksCluster)) {
      for (const subnet of pickSubnets(ctx, node, 'all').subnets) {
        const free = baseFreeAddresses(ctx, subnet)
        if (free >= 16) continue
        const tight = free < 6
        out.push({
          severity: tight ? 'block' : 'warn',
          nodeIds: [node.id, subnet.id],
          discriminator: `${tight ? 'min' : 'advice'}:${subnet.id}`,
          what: ex(
            tight ? 'ctr.eks.subnet-addresses.min' : 'ctr.eks.subnet-addresses.advice',
            tight
              ? 'The subnet {{subnet}} of {{name}} has {{free}} free addresses; EKS needs at least 6.'
              : 'The subnet {{subnet}} of {{name}} has {{free}} free addresses; AWS recommends at least 16.',
            { subnet: nameOf(subnet), name: nameOf(node), free: Math.max(0, free) },
          ),
          why: ex(
            tight ? 'ctr.eks.subnet-addresses.min.why' : 'ctr.eks.subnet-addresses.advice.why',
            'EKS creates network interfaces for the control plane in the cluster subnets, and they take addresses from them. Use a larger subnet or free addresses.',
          ),
        })
      }
    }
    return out
  },
}

const clusterCompute: Rule = {
  id: 'ctr.eks.compute',
  title: 'An EKS cluster needs a node group or a Fargate profile to run pods',
  severity: 'warn',
  docUrl: `${AWS}/eks/latest/userguide/eks-compute.html`,
  req: 'REQ-007.2',
  lesson: { lessonId: 'eks-cluster', section: 'how-it-works' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.eksCluster)) {
      const kids = ctx.index.children(node.id)
      if (kids.some((k) => k.type === CTR.nodeGroup || k.type === CTR.fargateProfile)) continue
      out.push({
        nodeIds: [node.id],
        what: ex('ctr.eks.compute.what', '{{name}} has no node group and no Fargate profile.', {
          name: nameOf(node),
        }),
        why: ex(
          'ctr.eks.compute.why',
          'The control plane only stores the desired state. Pods run on nodes or on Fargate, so a cluster with neither leaves every pod Pending. Add a managed node group or a Fargate profile.',
        ),
      })
    }
    return out
  },
}

// ---------------------------------------------------------------------------------------------
// REQ-007.2: node groups and Fargate profiles in the subnets of the cluster VPC
// ---------------------------------------------------------------------------------------------

const nodeGroupSubnets: Rule = {
  id: 'ctr.eks.nodegroup.subnets',
  title: 'A managed node group uses subnets of the cluster VPC',
  severity: 'block',
  docUrl: `${AWS}/eks/latest/userguide/managed-node-groups.html`,
  req: 'REQ-007.2',
  lesson: { lessonId: 'eks-node-group', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.nodeGroup)) {
      const sel = pickSubnets(ctx, node, 'private-first')
      if (!sel.vpc && !sel.explicit) continue
      const subject = 'A managed node group'
      out.push(
        ...listProblems(ctx, node, sel, 'ctr.eks.nodegroup.subnets', subject),
        ...noSubnets(node, sel, 'ctr.eks.nodegroup.subnets', subject),
      )
    }
    return out
  },
}

const nodeGroupPublic: Rule = {
  id: 'ctr.eks.nodegroup.public-subnet',
  title: 'Nodes belong in private subnets',
  severity: 'warn',
  pillar: 'security',
  docUrl: EKS_VPC_DOC,
  req: 'REQ-007.2',
  lesson: { lessonId: 'eks-node-group', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.nodeGroup)) {
      const sel = pickSubnets(ctx, node, 'private-first')
      const pub = sel.subnets.filter((s) => isPublicSubnet(ctx.design, s.id))
      if (pub.length === 0) continue
      out.push({
        nodeIds: [node.id],
        discriminator: 'public',
        what: ex(
          'ctr.eks.nodegroup.public-subnet.what',
          'The node group {{name}} runs nodes in public subnets ({{subnets}}).',
          { name: nameOf(node), subnets: pub.map(nameOf).join(', ') },
        ),
        why: ex(
          'ctr.eks.nodegroup.public-subnet.why',
          'AWS allows nodes in public subnets but recommends private ones: a node with a public address is reachable from the internet. Put the nodes in private subnets and the load balancers in public ones.',
        ),
      })
      for (const s of pub) {
        if (flag(s.config, 'autoAssignPublicIp')) continue
        out.push({
          nodeIds: [node.id, s.id],
          discriminator: `no-public-ip:${s.id}`,
          what: ex(
            'ctr.eks.nodegroup.public-ip.what',
            'The public subnet {{subnet}} does not auto-assign public IPv4 addresses, so the nodes of {{name}} cannot join the cluster.',
            { subnet: nameOf(s), name: nameOf(node) },
          ),
          why: ex(
            'ctr.eks.nodegroup.public-ip.why',
            'Nodes in a public subnet need a public address to reach the cluster endpoint and pull images. Turn on "Auto-assign public IPv4" on the subnet, or use private subnets.',
          ),
        })
      }
    }
    return out
  },
}

const nodeGroupInstanceType: Rule = {
  id: 'ctr.eks.nodegroup.instance-type',
  title: 'The playground knows the instance type of a node group',
  severity: 'warn',
  docUrl: 'https://docs.aws.amazon.com/eks/latest/userguide/choosing-instance-type.html',
  assumed: true,
  req: 'REQ-007.3',
  lesson: { lessonId: 'eks-node-group', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.nodeGroup)) {
      const type = str(node.config, 'instanceType', 'm5.large')
      if (getInstanceType(type)) continue
      out.push({
        nodeIds: [node.id],
        what: ex(
          'ctr.eks.nodegroup.instance-type.what',
          'The playground has no data for {{type}}, so it cannot count the pods {{name}} can hold.',
          { type, name: nameOf(node) },
        ),
        why: ex(
          'ctr.eks.nodegroup.instance-type.why',
          'The pod limit of a node comes from the network interfaces and addresses of its instance type. This is a gap in the playground table, not an AWS rule: pick a listed type.',
        ),
      })
    }
    return out
  },
}

const fargateSubnets: Rule = {
  id: 'ctr.eks.fargate.subnets',
  title: 'A Fargate profile uses subnets of the cluster VPC',
  severity: 'block',
  docUrl: `${AWS}/eks/latest/userguide/fargate-profile.html`,
  req: 'REQ-007.2',
  lesson: { lessonId: 'fargate-profile', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.fargateProfile)) {
      const sel = pickSubnets(ctx, node, 'private-only')
      if (!sel.vpc && !sel.explicit) continue
      out.push(...listProblems(ctx, node, sel, 'ctr.eks.fargate.subnets', 'A Fargate profile'))
      if (!sel.explicit && sel.subnets.length === 0)
        out.push({
          severity: 'warn',
          nodeIds: [node.id],
          discriminator: 'no-private-subnet',
          what: ex(
            'ctr.eks.fargate.subnets.none',
            'The VPC of {{name}} has no private subnet for Fargate pods.',
            { name: nameOf(node) },
          ),
          why: ex(
            'ctr.eks.fargate.subnets.none.why',
            'Fargate pods run only in private subnets, so the profile has nowhere to put them. Add a private subnet (one without a route to an internet gateway).',
          ),
        })
    }
    return out
  },
}

const fargatePrivateOnly: Rule = {
  id: 'ctr.eks.fargate.private-only',
  title: 'A Fargate profile accepts private subnets only',
  severity: 'block',
  docUrl: `${AWS}/eks/latest/userguide/fargate-profile.html`,
  req: 'REQ-007.2',
  lesson: { lessonId: 'fargate-profile', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const node of ctx.index.nodesOfType(CTR.fargateProfile)) {
      const sel = pickSubnets(ctx, node, 'private-only')
      if (!sel.explicit) continue
      const pub = sel.subnets.filter((s) => isPublicSubnet(ctx.design, s.id))
      if (pub.length === 0) continue
      out.push({
        nodeIds: [node.id],
        what: ex(
          'ctr.eks.fargate.private-only.what',
          'The Fargate profile {{name}} lists public subnets ({{subnets}}).',
          { name: nameOf(node), subnets: pub.map(nameOf).join(', ') },
        ),
        why: ex(
          'ctr.eks.fargate.private-only.why',
          'Pods on Fargate get no public IP address, so EKS accepts only private subnets with no direct route to an internet gateway. Use private subnets and a NAT gateway or endpoints for outbound traffic.',
        ),
      })
    }
    return out
  },
}

// ---------------------------------------------------------------------------------------------
// REQ-007.3: pod addresses
// ---------------------------------------------------------------------------------------------

function exhausted(r: ScenarioResult): string[] {
  const ids = new Set<string>()
  for (const n of r.nodes) if ((r.freeAfter[n.subnetId] ?? 0) <= 1) ids.add(n.subnetId)
  for (const f of r.fargate)
    for (const s of f.profile.subnets) if ((r.freeAfter[s.id] ?? 0) <= 0) ids.add(s.id)
  return [...ids].sort()
}

function podViolations(info: ClusterAnalysis, r: ScenarioResult, skip: Set<string>): Violation[] {
  const out: Violation[] = []
  const name = nameOf(info.cluster)
  const lead =
    r.scenario === 'desired'
      ? 'With the desired replicas'
      : 'At peak (every autoscaler at its maximum)'
  const groupIds = info.nodeGroups.map((g) => g.node.id)
  const push = (
    kind: string,
    nodeIds: string[],
    what: string,
    why: string,
    params = {},
    slot = '',
  ) => {
    if (skip.has(kind + slot)) return
    skip.add(kind + slot)
    out.push({
      nodeIds,
      discriminator: `${r.scenario}:${kind}${slot}`,
      what: ex(`ctr.eks.pods.${kind}`, what, { lead, name, ...params }),
      why: ex(`ctr.eks.pods.${kind}.why`, why),
    })
  }
  const p = r.nodePlacement
  if (r.podsOnNodes > 0 && r.nodes.length === 0 && r.unknownNodes === 0) {
    push(
      'no-nodes',
      [info.cluster.id, ...groupIds],
      '{{lead}}, {{name}} has {{pods}} pod(s) for nodes but no node running: they stay Pending.',
      'Pods that no Fargate profile takes need a node. Add a managed node group with at least one node, or a Fargate profile that matches the pods.',
      { pods: r.podsOnNodes },
    )
  } else {
    if (p.pendingByReason['node-cap'] > 0) {
      const capacity = r.nodes.reduce(
        (sum, n) =>
          sum + (p.placed[n.id] !== undefined ? appPodCapacity(n.spec, { managed: n.managed }) : 0),
        0,
      )
      push(
        'node-cap',
        [info.cluster.id, ...groupIds],
        '{{lead}}, {{pending}} of {{pods}} pod(s) of {{name}} stay Pending: its {{nodes}} node(s) hold {{capacity}} pods.',
        'Every pod takes a VPC address, so a node runs at most ENIs x (IPv4 addresses per ENI - 1) + 2 pods (110 or 250 at most on a managed node group). Add nodes, or pick an instance type with more network interfaces.',
        {
          pending: p.pendingByReason['node-cap'],
          pods: r.podsOnNodes,
          nodes: r.nodes.length,
          capacity,
        },
      )
    }
    if (p.pendingByReason['subnet-ips'] > 0) {
      const ids = exhausted(r)
      push(
        'subnet-ips',
        [info.cluster.id, ...ids],
        '{{lead}}, {{pending}} pod(s) of {{name}} stay Pending: the subnets of its nodes ran out of addresses.',
        'Every pod gets an address from the subnet of its node, and every node takes one too. When the subnet is full, the pod cannot start even if the node has room. Use larger subnets, more subnets or fewer pods.',
        { pending: p.pendingByReason['subnet-ips'] },
      )
    }
    if (p.nodesWithoutIp.length > 0) {
      const ids = exhausted(r)
      push(
        'node-ip',
        [info.cluster.id, ...ids],
        '{{lead}}, {{count}} node(s) of {{name}} cannot start: their subnet has no free address.',
        'A node needs an address for its network interface before it can run any pod. Use a larger subnet or free addresses.',
        { count: p.nodesWithoutIp.length },
      )
    }
  }
  for (const f of r.fargate) {
    if (f.placement.pending === 0) continue
    push(
      'fargate-ips',
      [info.cluster.id, f.profile.node.id, ...f.profile.subnets.map((s) => s.id)],
      '{{lead}}, {{pending}} pod(s) on the Fargate profile {{profile}} stay Pending: its subnets have no free address.',
      'Each Fargate pod gets its own network interface and one address from a subnet of the profile. When the subnets are full, new pods stay Pending.',
      { pending: f.placement.pending, profile: nameOf(f.profile.node) },
      `:${f.profile.node.id}`,
    )
  }
  return out
}

const podAddresses: Rule = {
  id: 'ctr.eks.pods',
  title: 'The pods of a cluster fit the addresses of its nodes and subnets',
  severity: 'warn',
  docUrl: `${AWS}/eks/latest/userguide/choosing-instance-type.html`,
  req: 'REQ-007.3',
  lesson: { lessonId: 'eks-node-group', section: 'limits-and-quotas' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const info of analyzeContainers(ctx.design).clusters) {
      if (info.deployments.length === 0) continue
      const seen = new Set<string>()
      out.push(...podViolations(info, info.desired, seen))
      if (info.peakDiffers) out.push(...podViolations(info, info.peak, seen))
    }
    return out
  },
}

const rules: Rule[] = [
  ...placements,
  twoAzs,
  vpcDns,
  subnetAddresses,
  clusterCompute,
  nodeGroupSubnets,
  nodeGroupPublic,
  nodeGroupInstanceType,
  fargateSubnets,
  fargatePrivateOnly,
  podAddresses,
]

export default rules
