import { indexDesign } from '../design/design'
import type { Design } from '../design/schema'
import { buildContext, modelLookup } from './context'
import {
  getLoadProfile,
  type LoadProfile,
  type LoadProfileInput,
  parseLoadProfile,
} from './profile'
import type { ConstantUse, LimitInfo, NodeRole, SimModel } from './types'

export interface NodeModelInfo {
  nodeId: string
  type: string
  role: NodeRole
  /** The binding metric as the learner reads it (`CPU`, `connections`). */
  metricLabel: string
  /** Capacity numbers and the sources behind them (REQ-004.4). */
  constants: ConstantUse[]
  limits: Record<string, LimitInfo>
}

/**
 * What the model knows about one node: its capacity numbers, each with a doc URL or an `assumed`
 * label, for the hover (REQ-004.4). `undefined` when the component has no simulation model.
 */
export function describeNode(
  design: Design,
  nodeId: string,
  options: { models?: readonly SimModel[]; profile?: LoadProfile | LoadProfileInput } = {},
): NodeModelInfo | undefined {
  const node = indexDesign(design).node(nodeId)
  if (!node) return undefined
  const lookup = modelLookup(options.models)
  const model = lookup(node.type)
  if (!model) return undefined
  const profile = parseLoadProfile(options.profile ?? getLoadProfile(design) ?? {})
  const instance = model.create(buildContext(design, node, profile, 1, lookup))
  return {
    nodeId,
    type: node.type,
    role: model.role,
    metricLabel: instance.metricLabel,
    constants: instance.constants(),
    limits: instance.limits(),
  }
}
