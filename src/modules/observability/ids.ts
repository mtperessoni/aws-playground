/**
 * Component ids the observability module owns, and the ids of other modules it has to know about.
 * Ids are written into saved files: never rename one (docs/engineering/README.md section 7).
 */
export const AGENT_IDS = [
  'agent-newrelic',
  'agent-datadog',
  'agent-cloudwatch',
  'agent-otel',
  'agent-fluent-bit',
] as const

export type AgentId = (typeof AGENT_IDS)[number]

/** The vendor backend outside AWS an agent ships to. */
export const BACKEND_ID = 'backend'

const agentSet: ReadonlySet<string> = new Set(AGENT_IDS)

export function isAgentId(id: string): id is AgentId {
  return agentSet.has(id)
}

/**
 * How an agent runs on its host.
 *  - `host-agent`: a process installed on the instance (EC2, Auto Scaling group).
 *  - `daemonset`: one pod per node of an EKS cluster that runs on EC2 nodes.
 *  - `daemon`: an ECS service with the DAEMON scheduling strategy, one task per container instance.
 *  - `sidecar`: a container next to the application container, in the same pod or task.
 *  - `lambda-extension`: a Lambda extension, shipped as a layer, running beside the function.
 *  - `lambda-layer`: a layer with an embedded agent that instruments the function (the ADOT layer).
 */
export const AGENT_MODES = [
  'host-agent',
  'daemonset',
  'daemon',
  'sidecar',
  'lambda-extension',
  'lambda-layer',
] as const

export type AgentMode = (typeof AGENT_MODES)[number]

/** `auto` in an agent's config means "the form this host takes by default". */
export const MODE_AUTO = 'auto'

/** Component ids of the compute an agent can run on. Containers belong to PRD-007 (string ids only). */
export const HOST_IDS = [
  'ec2',
  'auto-scaling-group',
  'lambda',
  'eks-cluster',
  'eks-node-group',
  'fargate-profile',
  'ecs-cluster',
  'ecs-service',
] as const

export type HostId = (typeof HOST_IDS)[number]

const hostSet: ReadonlySet<string> = new Set(HOST_IDS)

export function isHostId(id: string): id is HostId {
  return hostSet.has(id)
}

/**
 * The runtime an agent form depends on. It is derived from the host component (and, for ECS, from
 * its launch type), never stored.
 */
export const HOST_KINDS = [
  'ec2',
  'eks-ec2',
  'eks-fargate',
  'ecs-ec2',
  'ecs-fargate',
  'lambda',
] as const

export type HostKind = (typeof HOST_KINDS)[number]

export const SIGNALS = ['logs', 'metrics', 'traces'] as const
export type Signal = (typeof SIGNALS)[number]
