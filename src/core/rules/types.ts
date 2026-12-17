import type { DesignIndex } from '../design/design'
import type { Design } from '../design/schema'

/**
 * `block`: AWS rejects it. `warn`: AWS allows it but its guidance advises against it.
 * `advice`: a published AWS best practice the design does not follow yet. Advice never refuses a
 * change, never stops an export and only shows when the design's best-practice level asks for it.
 */
export type Severity = 'block' | 'warn' | 'advice'

/** The six pillars of the AWS Well-Architected Framework. */
export type Pillar =
  'security' | 'reliability' | 'performance' | 'cost' | 'operational-excellence' | 'sustainability'

/**
 * Where a best practice is published: the Well-Architected Framework (and its lenses), a control
 * of the Security Hub Foundational Security Best Practices standard, a service's own guide, or a
 * Trusted Advisor check.
 */
export type PracticeSource =
  'well-architected' | 'security-hub' | 'service-guide' | 'trusted-advisor'

/**
 * The smallest best-practice level a rule belongs to. `essentials` holds what matters at any size
 * (security, backups, mistakes that cost nothing to avoid); `production` adds high availability,
 * telemetry and protections a small or throwaway environment can skip.
 */
export type PracticeLevel = 'essentials' | 'production'

export type LessonSection =
  | 'what-it-is'
  | 'how-it-works'
  | 'when-to-use'
  | 'when-not-to-use'
  | 'compared-with'
  | 'limits-and-quotas'
  | 'cost-model'
  | 'common-mistakes'
  | 'sources'

export interface LessonRef {
  /** A component id (`nat-gateway`) or a comparison id (`compare-alb-nlb-api-gateway`). */
  lessonId: string
  section?: LessonSection
}

/**
 * Text shown to the learner. `fallback` is the English text (i18next interpolation: `{{name}}`);
 * `key` lets a locale file override it. Keep sentences plain: say the rule and why AWS works so.
 */
export interface Explanation {
  key: string
  fallback: string
  params?: Record<string, string | number | boolean>
}

/** What a rule returns. The engine adds rule id, doc URL, lesson and the stable `key`. */
export interface Violation {
  /** Defaults to the rule's severity. */
  severity?: Severity
  nodeIds: string[]
  edgeIds?: string[]
  /** What is wrong, in one sentence that names the rule. */
  what: Explanation
  /** Why AWS works that way (vision principle 2: every "no" teaches). */
  why?: Explanation
  /** Distinguishes two findings of the same rule on the same subjects. */
  discriminator?: string
  /** The node at fault, when it is not the first of `nodeIds`: what "show me" brings into view. */
  focusNodeId?: string
}

export interface Finding extends Omit<Violation, 'severity' | 'edgeIds' | 'discriminator'> {
  /** Stable identity: used to tell "new" from "already there" when a change is proposed. */
  key: string
  ruleId: string
  severity: Severity
  edgeIds: string[]
  docUrl: string
  assumed: boolean
  lesson?: LessonRef
  pillar?: Pillar
  source?: PracticeSource
  /** For a Security Hub control: its id, e.g. `RDS.5`. */
  control?: string
  level?: PracticeLevel
}

export interface RuleContext {
  design: Design
  index: DesignIndex
}

export interface Rule {
  /** `<module>.<topic>.<rule>`, e.g. `net.vpc.cidr-range`. */
  id: string
  title: string
  /** Default severity of this rule's violations. */
  severity: Severity
  /** The AWS (or vendor) doc page the rule comes from. Required: vision principle 1. */
  docUrl: string
  /** True when the rule has no doc to cite and the number or behaviour is our own assumption. */
  assumed?: boolean
  /** Requirement implemented, e.g. `REQ-002.1`. */
  req?: string
  lesson?: LessonRef
  /** The Well-Architected pillar a best practice serves. Set on every `advice` rule. */
  pillar?: Pillar
  /** Where the best practice is published. Set on every `advice` rule. */
  source?: PracticeSource
  /** The Security Hub control id when `source` is `security-hub`, e.g. `RDS.5`. */
  control?: string
  /**
   * The best-practice level the rule belongs to. A rule with a level runs only when the design's
   * level includes it (`core/rules/practices.ts`); a rule without one always runs.
   */
  level?: PracticeLevel
  /** Pure and fast: runs on every proposed change. Return no violations when the design is fine. */
  evaluate(ctx: RuleContext): Violation[]
}
