import type { DesignNode } from '@/core/design/schema'
import type { Rule, RuleContext, Violation } from '@/core/rules/types'
import { parseCidr } from '@/modules/network/cidr'
import { indexedSgRules } from '@/modules/network/config'
import { isPublicSubnet } from '@/modules/network/reachability'
import { selectSubnets } from '@/modules/services/topology'
import { readWorkloadsSafe } from '@/modules/workloads/model'
import {
  bool,
  DOCS,
  hubUrl,
  inPublicSubnet,
  loadBalancersOf,
  nameOf,
  perNode,
  practice,
  text,
  WA,
} from './kit'

/**
 * A public subnet the data store can be placed in through its settings: an explicit subnet group
 * (`subnetIds`) or the subnet of a Multi-AZ RDS standby. An empty subnet group is left to the services rules.
 */
function publicPlacement(ctx: RuleContext, n: DesignNode): DesignNode | undefined {
  const sel = selectSubnets(ctx, n)
  const standby = bool(n, 'multiAz') ? ctx.index.node(text(n, 'standbySubnetId').trim()) : undefined
  const candidates = [...(sel.explicit ? sel.subnets : []), ...(standby ? [standby] : [])]
  return candidates.find((s) => s.type === 'subnet' && isPublicSubnet(ctx.design, s.id))
}

const dataInPublicSubnet = practice({
  id: 'bp.sec.data-in-public-subnet',
  title: 'Databases and caches live in private subnets',
  pillar: 'security',
  source: 'well-architected',
  level: 'essentials',
  docUrl: `${WA}/security-pillar/sec_network_protection_create_layers.html`,
  lesson: { lessonId: 'subnet', section: 'common-mistakes' },
  evaluate: (ctx) =>
    [...ctx.index.nodesOfType('rds'), ...ctx.index.nodesOfType('elasticache')].flatMap(
      (n): Violation[] => {
        const subnet = inPublicSubnet(ctx, n) ?? publicPlacement(ctx, n)
        if (!subnet) return []
        return [
          {
            nodeIds: [n.id],
            what: {
              key: 'bp.sec.data-in-public-subnet.what',
              fallback: '{{name}} can be placed in the public subnet {{subnet}}.',
              params: { name: nameOf(n), subnet: nameOf(subnet) },
            },
            why: {
              key: 'bp.sec.data-in-public-subnet.why',
              fallback:
                'Well-Architected groups resources in network layers: only what the internet must reach sits in public subnets. Data stores belong in private subnets that have no route from the internet, so a mistake in a security group cannot expose them.',
            },
          },
        ]
      },
    ),
})

/** Ports AWS lets a security group open to the whole internet (Security Hub EC2.18 defaults). */
const WEB_PORTS = new Set([80, 443])
/** Covered by the network module's `net.sg.open-admin` warning. */
const ADMIN_PORTS = new Set([22, 3389])

const sgOpenPorts = practice({
  id: 'bp.sec.sg-open-ports',
  title: 'Security groups open only web ports to the whole internet',
  pillar: 'security',
  source: 'security-hub',
  control: 'EC2.18',
  level: 'essentials',
  docUrl: hubUrl('EC2.18'),
  lesson: { lessonId: 'security-group', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    index.nodesOfType('security-group').flatMap((sg) =>
      indexedSgRules(sg, 'inbound').flatMap(({ rule: r, index: i }): Violation[] => {
        const cidr = r.cidr ? parseCidr(r.cidr) : null
        if (cidr?.prefix !== 0) return []
        const all = r.protocol === 'all' || (r.fromPort <= 0 && r.toPort >= 65535)
        if (!all) {
          if (r.protocol !== 'tcp' && r.protocol !== 'udp') return []
          let other = false
          for (let p = r.fromPort; p <= r.toPort && !other; p++)
            other = !WEB_PORTS.has(p) && !ADMIN_PORTS.has(p)
          if (!other) return []
        }
        const ports = all
          ? 'every port'
          : r.fromPort === r.toPort
            ? `port ${r.fromPort}`
            : `ports ${r.fromPort}-${r.toPort}`
        return [
          {
            nodeIds: [sg.id],
            discriminator: `inbound:${i}`,
            what: {
              key: 'bp.sec.sg-open-ports.what',
              fallback: '{{name}} opens {{ports}} to the whole internet.',
              params: { name: nameOf(sg), ports },
            },
            why: {
              key: 'bp.sec.sg-open-ports.why',
              fallback:
                'Open only the ports a public service needs (80 and 443) to 0.0.0.0/0. Everything else should accept a known address range or, better, another security group, so only your own tiers can connect.',
            },
          },
        ]
      }),
    ),
})

const albHttps = practice({
  id: 'bp.sec.alb-https',
  title: 'An internet-facing load balancer serves HTTPS',
  pillar: 'security',
  source: 'security-hub',
  control: 'ELB.1',
  level: 'essentials',
  docUrl: hubUrl('ELB.1'),
  lesson: { lessonId: 'alb', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.alb-https',
      index.nodesOfType('alb'),
      (n) =>
        text(n, 'scheme', 'internet-facing') === 'internet-facing' &&
        text(n, 'listenerProtocol', 'HTTPS') === 'HTTP',
      '{{name}} takes requests from the internet over plain HTTP.',
      'Requests and cookies cross the internet in clear text. Listen on HTTPS with a certificate from AWS Certificate Manager and redirect port 80 to it; the load balancer can still talk HTTP to the targets inside the VPC.',
    ),
})

const cloudfrontHttps = practice({
  id: 'bp.sec.cloudfront-https',
  title: 'A CloudFront distribution requires HTTPS from viewers',
  pillar: 'security',
  source: 'security-hub',
  control: 'CloudFront.3',
  level: 'essentials',
  docUrl: hubUrl('CloudFront.3'),
  lesson: { lessonId: 'cloudfront', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.cloudfront-https',
      index.nodesOfType('cloudfront'),
      (n) => text(n, 'viewerProtocolPolicy', 'redirect-to-https') === 'allow-all',
      '{{name}} serves viewers over HTTP as well as HTTPS.',
      'Set the viewer protocol policy to "Redirect HTTP to HTTPS" or "HTTPS only", so content and cookies never travel in clear text between the edge and the browser.',
    ),
})

const appTierPublicIp = practice({
  id: 'bp.sec.app-public-ip',
  title: 'Servers behind a load balancer have no public IP address',
  pillar: 'security',
  source: 'security-hub',
  control: 'EC2.9',
  level: 'essentials',
  docUrl: hubUrl('EC2.9'),
  lesson: { lessonId: 'ec2', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.app-public-ip',
      [...index.nodesOfType('ec2'), ...index.nodesOfType('auto-scaling-group')],
      (n) => bool(n, 'associatePublicIp') && loadBalancersOf(index, n.id).length > 0,
      '{{name}} has public IP addresses although a load balancer is its front door.',
      'The load balancer is the only entry point users need. A public address on the servers gives attackers a way around it; keep the servers in private subnets and reach the internet through a NAT gateway.',
    ),
})

const ecsPublicIp = practice({
  id: 'bp.sec.ecs-public-ip',
  title: 'ECS tasks do not get public IP addresses',
  pillar: 'security',
  source: 'security-hub',
  control: 'ECS.2',
  level: 'essentials',
  docUrl: hubUrl('ECS.2'),
  lesson: { lessonId: 'ecs-service', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.ecs-public-ip',
      index.nodesOfType('ecs-service'),
      (n) => bool(n, 'assignPublicIp'),
      'The tasks of {{name}} get public IP addresses.',
      'A task with a public address can be reached from the internet if a security group allows it. Run tasks in private subnets, put a load balancer in front, and pull images through a NAT gateway or VPC endpoints.',
    ),
})

const ebsEncryption = practice({
  id: 'bp.sec.ebs-encryption',
  title: 'EBS volumes are encrypted',
  pillar: 'security',
  source: 'security-hub',
  control: 'EC2.3',
  level: 'essentials',
  docUrl: hubUrl('EC2.3'),
  lesson: { lessonId: 'ec2', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.ebs-encryption',
      [...index.nodesOfType('ec2'), ...index.nodesOfType('auto-scaling-group')],
      (n) => !bool(n, 'ebsEncrypted'),
      'The EBS volumes of {{name}} are not encrypted.',
      'Encryption at rest costs nothing extra and has no visible performance impact. It protects the data on the volume, its snapshots and the copies made from them. Turn on "Encrypt EBS volumes".',
    ),
})

const eksPublicEndpoint = practice({
  id: 'bp.sec.eks-public-endpoint',
  title: 'The Kubernetes API of an EKS cluster is private',
  pillar: 'security',
  source: 'security-hub',
  control: 'EKS.1',
  level: 'production',
  docUrl: hubUrl('EKS.1'),
  lesson: { lessonId: 'eks-cluster', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.eks-public-endpoint',
      index.nodesOfType('eks-cluster'),
      (n) => !bool(n, 'privateEndpointOnly'),
      'The Kubernetes API of {{name}} answers from the whole internet.',
      'Anyone can reach the API server and try credentials against it. Make the endpoint private and reach it from inside the VPC (a bastion, a VPN or AWS Direct Connect), or at least restrict the public endpoint to known address ranges.',
    ),
})

const albInvalidHeaders = practice({
  id: 'bp.sec.alb-invalid-headers',
  title: 'An Application Load Balancer drops invalid HTTP headers',
  pillar: 'security',
  source: 'security-hub',
  control: 'ELB.4',
  level: 'production',
  docUrl: hubUrl('ELB.4'),
  lesson: { lessonId: 'alb', section: 'how-it-works' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.alb-invalid-headers',
      index.nodesOfType('alb'),
      (n) => !bool(n, 'dropInvalidHeaders'),
      '{{name}} passes HTTP headers with invalid names to its targets.',
      'Malformed header names are a common way to smuggle requests past an application. Turn on "Drop invalid header fields" so the load balancer removes them first.',
    ),
})

const s3Website = practice({
  id: 'bp.sec.s3-website',
  title: 'A website bucket stays private behind CloudFront',
  pillar: 'security',
  source: 'service-guide',
  level: 'production',
  docUrl: `${DOCS}/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html`,
  lesson: { lessonId: 's3', section: 'common-mistakes' },
  evaluate: ({ index }) =>
    perNode(
      'bp.sec.s3-website',
      index.nodesOfType('s3'),
      (n) => bool(n, 'staticWebsite'),
      '{{name}} is a public static website bucket.',
      'Website hosting needs a bucket anyone can read and serves HTTP only. Keep Block Public Access on and serve the files through CloudFront with origin access control instead: HTTPS, caching at the edge, and no public bucket.',
    ),
})

/** The tag of a container image reference: `nginx:1.27` -> `1.27`, `nginx` -> ``. */
function imageTag(image: string): string {
  const name = image.split('@')[0] ?? ''
  const last = name.split('/').pop() ?? ''
  const i = last.lastIndexOf(':')
  return i < 0 ? '' : last.slice(i + 1)
}

const imageTagRule = practice({
  id: 'bp.sec.image-tag',
  title: 'Container images use a fixed tag, not latest',
  pillar: 'security',
  source: 'service-guide',
  level: 'production',
  docUrl: `${DOCS}/eks/latest/best-practices/image-security.html`,
  lesson: { lessonId: 'k8s-deployment', section: 'common-mistakes' },
  evaluate: ({ design, index }) => {
    const out: Violation[] = []
    const state = readWorkloadsSafe(design)
    for (const [clusterId, cluster] of Object.entries(state.clusters)) {
      if (!index.node(clusterId)) continue
      const images = [
        ...cluster.deployments.map((d) => ({ id: d.id, name: d.name, image: d.image })),
        ...cluster.taskDefinitions.map((t) => ({ id: t.id, name: t.family, image: t.image })),
      ]
      for (const item of images) {
        if (!item.image.trim()) continue
        if (item.image.includes('@')) continue
        const tag = imageTag(item.image)
        if (tag && tag !== 'latest') continue
        out.push({
          nodeIds: [clusterId],
          discriminator: item.id,
          what: {
            key: 'bp.sec.image-tag.what',
            fallback: '{{workload}} runs {{image}}, a moving tag.',
            params: { workload: item.name || item.id, image: item.image },
          },
          why: {
            key: 'bp.sec.image-tag.why',
            fallback:
              '"latest" (or no tag) points at whatever was pushed last, so two pods of one deployment can run different code and a rollback cannot find the old version. Pin a version tag or a digest, and make the repository tags immutable.',
          },
        })
      }
    }
    return out
  },
})

const rules: Rule[] = [
  dataInPublicSubnet,
  sgOpenPorts,
  albHttps,
  cloudfrontHttps,
  appTierPublicIp,
  ecsPublicIp,
  ebsEncryption,
  eksPublicEndpoint,
  albInvalidHeaders,
  s3Website,
  imageTagRule,
]

export default rules
