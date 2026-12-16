import type { DesignIndex } from '@/core/design/design'
import type { DesignNode } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { agentFormOn, hostKindOf } from './forms'
import {
  type AgentId,
  type AgentMode,
  BACKEND_ID,
  type HostKind,
  isAgentId,
  isHostId,
  MODE_AUTO,
} from './ids'

/**
 * Reading the design for observability. An agent is attached to its host by an edge drawn from the
 * agent to the host (see docs/adr/0014-observability-agents.md), and ships to a backend by an edge
 * drawn from the agent to a `backend` node. Edge types are never read: a plain `traffic` edge the
 * canvas draws means the same.
 */

export function str(config: JsonObject, key: string, fallback = ''): string {
  const v = config[key]
  return typeof v === 'string' ? v : fallback
}

export function nameOf(node: DesignNode): string {
  return node.name || node.type
}

export interface Attachment {
  edgeId: string
  host: DesignNode
  hostKind: HostKind
}

/** The runtime of a host node. An EKS cluster with Fargate profiles and no node group is on Fargate. */
export function hostKindOfNode(index: DesignIndex, node: DesignNode): HostKind | undefined {
  if (node.type === 'eks-cluster') {
    const below = index.descendants(node.id)
    const fargate = below.some((n) => n.type === 'fargate-profile')
    const nodes = below.some((n) => n.type === 'eks-node-group')
    return fargate && !nodes ? 'eks-fargate' : 'eks-ec2'
  }
  return hostKindOf(node.type, node.config)
}

/** Edges from this agent to compute (hosts). Several is allowed to be drawn and is warned about. */
export function attachmentsOf(index: DesignIndex, agent: DesignNode): Attachment[] {
  return index.edgesFrom(agent.id).flatMap((e) => {
    const host = index.node(e.target)
    if (!host || !isHostId(host.type)) return []
    const hostKind = hostKindOfNode(index, host)
    return hostKind ? [{ edgeId: e.id, host, hostKind }] : []
  })
}

/** Backend nodes the agent ships to. */
export function backendsOf(index: DesignIndex, agent: DesignNode): DesignNode[] {
  return index.edgesFrom(agent.id).flatMap((e) => {
    const n = index.node(e.target)
    return n?.type === BACKEND_ID ? [n] : []
  })
}

export function agentNodes(index: DesignIndex): (DesignNode & { type: AgentId })[] {
  return index.design.nodes.filter((n): n is DesignNode & { type: AgentId } => isAgentId(n.type))
}

/**
 * The mode an agent runs in on a host kind: its own `mode` setting when it is not `auto`, else the
 * form's default. Undefined when the agent has no form on that host.
 */
export function effectiveMode(agent: DesignNode, kind: HostKind): AgentMode | undefined {
  const form = agentFormOn(agent.type, kind)
  if (!form) return undefined
  const chosen = str(agent.config, 'mode', MODE_AUTO)
  return chosen === MODE_AUTO ? form.mode : (chosen as AgentMode)
}

/** The Region code of a node, from its Region ancestor. */
export function regionCodeOf(index: DesignIndex, nodeId: string): string | undefined {
  const region = index.ancestorOfType(nodeId, 'region')
  const code = region?.config.code
  return typeof code === 'string' ? code : undefined
}

export function vpcOfNode(index: DesignIndex, nodeId: string): DesignNode | undefined {
  return index.ancestorOfType(nodeId, 'vpc')
}
