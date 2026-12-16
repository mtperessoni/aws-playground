/**
 * Read-side helpers of the cluster view: which cluster nodes exist, what capacity a cluster has on
 * the canvas, and which rule findings belong to which workload object.
 */
import type { Design, DesignNode } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'
import { listRules } from '@/core/rules/registry'
import type { Finding, Rule } from '@/core/rules/types'
import { ECS_CLUSTER_ID, EKS_CLUSTER_ID } from '@/modules/workloads'

export type ClusterFlavor = 'eks' | 'ecs'

export const isClusterNode = (n: DesignNode | undefined): n is DesignNode =>
  n !== undefined && (n.type === EKS_CLUSTER_ID || n.type === ECS_CLUSTER_ID)

export const flavorOf = (n: DesignNode): ClusterFlavor =>
  n.type === EKS_CLUSTER_ID ? 'eks' : 'ecs'

/** The cluster node selected on the canvas, when exactly one node is selected and it is a cluster. */
export function selectedCluster(design: Design, nodeIds: string[]): DesignNode | undefined {
  if (nodeIds.length !== 1) return undefined
  const node = design.nodes.find((n) => n.id === nodeIds[0])
  return isClusterNode(node) ? node : undefined
}

export interface NodeCapacity {
  id: string
  /** `node-group`, `fargate` (EKS) or `ec2-instances` (ECS). */
  kind: 'node-group' | 'fargate' | 'ec2-instances'
  name: string
  /** Instance type of EC2 capacity; the selector text of a Fargate profile. */
  detail: string
  /** How many nodes this capacity has right now (0 for Fargate: it has no nodes to see). */
  count: number
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback)
const text = (v: unknown, fallback: string) => (typeof v === 'string' && v !== '' ? v : fallback)

/** The compute under a cluster, read from the canvas (PRD-007): node groups, Fargate profiles, ECS capacity. */
export function capacityOf(design: Design, cluster: DesignNode): NodeCapacity[] {
  if (cluster.type === ECS_CLUSTER_ID) {
    const launch = text(cluster.config.launchType, 'FARGATE').toUpperCase()
    const out: NodeCapacity[] = []
    if (launch !== 'EC2')
      out.push({ id: 'fargate', kind: 'fargate', name: 'Fargate', detail: 'serverless', count: 0 })
    if (launch === 'EC2' || launch === 'BOTH')
      out.push({
        id: 'ec2',
        kind: 'ec2-instances',
        name: 'EC2 container instances',
        detail: text(cluster.config.ec2InstanceType, 'm5.large'),
        count: num(cluster.config.ec2DesiredSize, 2),
      })
    return out
  }
  return design.nodes
    .filter((n) => n.parentId === cluster.id)
    .flatMap((n): NodeCapacity[] => {
      if (n.type === 'eks-node-group')
        return [
          {
            id: n.id,
            kind: 'node-group',
            name: n.name || 'Node group',
            detail: text(n.config.instanceType, 'm5.large'),
            count: num(n.config.desiredSize, 2),
          },
        ]
      if (n.type === 'fargate-profile')
        return [
          {
            id: n.id,
            kind: 'fargate',
            name: n.name || 'Fargate profile',
            detail: `namespace ${text(n.config.namespace, 'default')}`,
            count: 0,
          },
        ]
      return []
    })
}

let rulesCache: { size: number; rules: Rule[] } | undefined
/** The registered `wl.*` rules (cached by registry size). */
export function workloadRules(): Rule[] {
  const all = listRules()
  if (rulesCache?.size !== all.length)
    rulesCache = { size: all.length, rules: all.filter((r) => r.id.startsWith('wl.')) }
  return rulesCache.rules
}

/** Findings of the workload rules only. */
export function workloadFindings(design: Design): Finding[] {
  return evaluateDesign(design, workloadRules())
}

/** The discriminator a rule gave a finding (the last part of its key). */
export function discriminatorOf(f: Finding): string {
  return f.key.split('|').slice(3).join('|')
}

/** The id of the object a finding is about: discriminators read `<kind>:<id>:...`. */
export function subjectOf(f: Finding): string | undefined {
  const parts = discriminatorOf(f).split(':')
  return parts.length >= 2 ? parts[1] : undefined
}

export function findingsFor(findings: Finding[], objectId: string): Finding[] {
  return findings.filter((f) => subjectOf(f) === objectId)
}

/** Findings that belong to a cluster: attached to its node, or (cluster node gone) by the cluster id. */
export function findingsOfCluster(findings: Finding[], clusterId: string): Finding[] {
  return findings.filter((f) => f.nodeIds.includes(clusterId) || discriminatorOf(f) === clusterId)
}
