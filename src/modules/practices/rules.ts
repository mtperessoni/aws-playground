import type { Rule } from '@/core/rules/types'
import efficiency from './efficiency'
import reliability from './reliability'
import security from './security'

/**
 * AWS best practices (discovered by `core/bootstrap.ts`). Sources: the Well-Architected
 * Framework, Security Hub Foundational Security Best Practices controls and the services' own
 * guides. Every rule is `advice`: it never refuses a change and only runs when the design's
 * best-practice level includes it (`core/rules/practices.ts`).
 */
const rules: Rule[] = [...security, ...reliability, ...efficiency]

export default rules
