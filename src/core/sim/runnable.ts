import { indexDesign } from '../design/design'
import type { Design } from '../design/schema'
import type { JsonObject } from '../json'
import { buildContext, modelLookup, TRAFFIC_EDGE } from './context'
import { ex } from './kinds/common'
import type { LoadProfile } from './profile'
import { getLoadProfile, LoadProfileSchema, SIMULATION_EXTENSION } from './profile'
import type { RunCheck, RunProblem, SimModel } from './types'

export interface CheckOptions {
  models?: readonly SimModel[]
  profile?: LoadProfile
}

/** The component types the internet can reach on its own, named for the learner. */
export const ENTRY_POINT_HELP =
  'Route 53, CloudFront, an internet-facing load balancer, API Gateway, or an instance with a public IP in a public subnet'

/**
 * REQ-004.2: can the simulation run? It needs a Clients component wired to an entry point the
 * internet can reach. Returns every problem, each naming what is missing.
 */
export function checkRunnable(design: Design, options: CheckOptions = {}): RunCheck {
  const lookup = modelLookup(options.models)
  const index = indexDesign(design)
  const problems: RunProblem[] = []

  const stored = design.extensions[SIMULATION_EXTENSION]
  const storedProfile =
    stored && typeof stored === 'object' && !Array.isArray(stored)
      ? (stored as JsonObject).profile
      : undefined
  if (storedProfile !== undefined && !LoadProfileSchema.safeParse(storedProfile).success) {
    problems.push({
      code: 'invalid-profile',
      what: ex(
        'sim.run.invalid-profile',
        'The saved load profile is not valid: set the target req/s (1 to 10,000,000), shape and duration again.',
      ),
      nodeIds: [],
    })
  }

  const sources = design.nodes.filter((n) => lookup(n.type)?.role === 'source')
  if (sources.length === 0) {
    problems.push({
      code: 'no-clients',
      what: ex(
        'sim.run.no-clients',
        'There is no Clients component: it is where the load enters. Add one and connect it to an entry point.',
      ),
      why: ex(
        'sim.run.no-clients.why',
        'Load comes from users on the internet, so a run needs a source of traffic to start from.',
      ),
      nodeIds: [],
    })
    return { ok: false, problems }
  }

  const profile = options.profile ?? getLoadProfile(design) ?? LoadProfileSchema.parse({})
  const candidates: { nodeId: string; clientsId: string; ok: boolean; missing: string }[] = []
  for (const source of sources) {
    const targets = index
      .edgesFrom(source.id)
      .filter((e) => e.type === TRAFFIC_EDGE)
      .map((e) => index.node(e.target))
    if (targets.length === 0) {
      problems.push({
        code: 'no-traffic-path',
        what: ex(
          'sim.run.no-traffic-path',
          '{{name}} is not connected to anything: draw a connection from it to an entry point.',
          { name: source.name || source.id },
        ),
        nodeIds: [source.id],
      })
      continue
    }
    for (const target of targets) {
      if (!target) continue
      const model = lookup(target.type)
      const verdict = model?.internetEntry?.(buildContext(design, target, profile, 1, lookup))
      if (verdict) {
        candidates.push({
          nodeId: target.id,
          clientsId: source.id,
          ok: verdict.ok,
          missing: verdict.ok
            ? ''
            : (verdict.missing?.fallback ?? `${target.name || target.id} is not reachable`),
        })
      } else {
        candidates.push({
          nodeId: target.id,
          clientsId: source.id,
          ok: false,
          missing: `${target.name || target.id} (${target.type}) is not an entry point the internet can reach`,
        })
      }
    }
  }

  if (candidates.some((c) => c.ok)) {
    // A spare Clients node with no connection does not stop a run that has a working entry point.
    for (let i = problems.length - 1; i >= 0; i--) {
      if (problems[i]?.code === 'no-traffic-path') problems.splice(i, 1)
    }
  } else if (problems.every((p) => p.code !== 'no-traffic-path')) {
    const detail = candidates.map((c) => c.missing).join('; ')
    problems.push({
      code: 'no-entry-point',
      what: ex(
        'sim.run.no-entry-point',
        'No entry point is reachable from the internet. Missing: {{detail}}.',
        { detail },
      ),
      why: ex(
        'sim.run.no-entry-point.why',
        `Traffic from the internet can only enter through ${ENTRY_POINT_HELP}; a private subnet is unreachable from outside.`,
      ),
      nodeIds: candidates.map((c) => c.nodeId),
    })
  }
  return { ok: problems.length === 0, problems }
}
