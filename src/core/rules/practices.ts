import type { Design } from '../design/schema'
import type { Finding, Pillar, PracticeLevel, PracticeSource, Rule } from './types'

/**
 * How strictly a design follows AWS best practices, stored in `design.extensions.bestPractices`
 * so it travels with the file:
 *  - `production` (the default): every best practice, high availability and telemetry included.
 *  - `essentials`: what matters at any size (security, backups, free savings).
 *  - `off`: no best-practice advice. AWS rules (`block` and `warn`) always run.
 */
export type BestPracticesSetting = PracticeLevel | 'off'

export const BEST_PRACTICES_KEY = 'bestPractices'

export const DEFAULT_BEST_PRACTICES: BestPracticesSetting = 'production'

export const BEST_PRACTICES_SETTINGS: readonly BestPracticesSetting[] = [
  'production',
  'essentials',
  'off',
]

function isSetting(v: unknown): v is BestPracticesSetting {
  return typeof v === 'string' && (BEST_PRACTICES_SETTINGS as readonly string[]).includes(v)
}

/** The design's level; a missing or unknown value reads as the default. */
export function bestPracticesOf(design: Design): BestPracticesSetting {
  const raw = design.extensions?.[BEST_PRACTICES_KEY]
  const level = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.level : undefined
  return isSetting(level) ? level : DEFAULT_BEST_PRACTICES
}

/** Write the level into a design draft (an immer recipe body or a plain copy). */
export function setBestPractices(design: Design, level: BestPracticesSetting): void {
  design.extensions = { ...design.extensions, [BEST_PRACTICES_KEY]: { level } }
}

/** Whether a rule runs at the design's level: rules without a level always run. */
export function ruleApplies(rule: Pick<Rule, 'level'>, setting: BestPracticesSetting): boolean {
  if (!rule.level) return true
  if (setting === 'off') return false
  return setting === 'production' || rule.level === 'essentials'
}

/** A finding that is a best practice rather than an AWS rule. */
export function isAdvice(f: Pick<Finding, 'severity'>): boolean {
  return f.severity === 'advice'
}

/** Findings that belong in the best-practices view: advice, and AWS warnings tagged with a pillar. */
export function isPracticeFinding(f: Pick<Finding, 'severity' | 'pillar'>): boolean {
  return f.severity === 'advice' || (f.severity === 'warn' && f.pillar !== undefined)
}

/** Pillars in the order the Well-Architected Framework lists them. */
export const PILLARS: readonly Pillar[] = [
  'operational-excellence',
  'security',
  'reliability',
  'performance',
  'cost',
  'sustainability',
]

export const PILLAR_LABEL: Record<Pillar, string> = {
  'operational-excellence': 'Operational excellence',
  security: 'Security',
  reliability: 'Reliability',
  performance: 'Performance efficiency',
  cost: 'Cost optimization',
  sustainability: 'Sustainability',
}

export const SOURCE_LABEL: Record<PracticeSource, string> = {
  'well-architected': 'Well-Architected',
  'security-hub': 'Security Hub',
  'service-guide': 'Service guide',
  'trusted-advisor': 'Trusted Advisor',
}

/** A copy of the design at the given level. */
export function withBestPractices(design: Design, level: BestPracticesSetting): Design {
  return { ...design, extensions: { ...design.extensions, [BEST_PRACTICES_KEY]: { level } } }
}

/**
 * "Try it" examples show one component in the smallest valid setting, so they open at the
 * `essentials` level: they follow the practices that matter at any size, not the full production
 * set (a lone example server is not meant to be highly available).
 */
export function asSmallExample<E extends { build(): Design }>(example: E): E {
  return { ...example, build: () => withBestPractices(example.build(), 'essentials') }
}
