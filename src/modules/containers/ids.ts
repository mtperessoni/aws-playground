/**
 * Component ids the containers module owns (docs/engineering/README.md section 7). Ids are written
 * into saved files: never rename one.
 */
export const CTR = {
  eksCluster: 'eks-cluster',
  nodeGroup: 'eks-node-group',
  fargateProfile: 'fargate-profile',
  ecsCluster: 'ecs-cluster',
  ecsService: 'ecs-service',
} as const

export const CONTAINER_IDS = Object.values(CTR)

export type ContainerId = (typeof CONTAINER_IDS)[number]

export function isContainerId(id: string): id is ContainerId {
  return (CONTAINER_IDS as readonly string[]).includes(id)
}

/** The key of this module's data in `design.extensions` (written by the workload editor, PRD-008). */
export const WORKLOADS_EXTENSION = 'workloads'

/** Network containers: an edge to one of them is meaningless. */
export const NETWORK_CONTAINERS: ReadonlySet<string> = new Set(['region', 'az', 'vpc', 'subnet'])

/** Capacity of an ECS cluster (`config.launchType`: `FARGATE`, `EC2` or `BOTH`). Anything else counts as Fargate. */
export function clusterHasEc2(config: Record<string, unknown>): boolean {
  const v = String(config.launchType ?? 'FARGATE').toUpperCase()
  return v === 'EC2' || v === 'BOTH'
}

export function clusterHasFargate(config: Record<string, unknown>): boolean {
  const v = String(config.launchType ?? 'FARGATE').toUpperCase()
  return v !== 'EC2'
}
