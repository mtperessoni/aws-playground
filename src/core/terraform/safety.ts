import type { TfFile } from './types'

export interface SafetyHit {
  file: string
  line: number
  rule: string
  text: string
}

interface SafetyRule {
  id: string
  pattern: RegExp
}

/**
 * What an export must never contain (REQ-010.6, vision principle 5: nothing real): credentials,
 * a remote backend, an assumed role, or an account id. The generator runs this over its own
 * output and refuses to hand out files that match, so a faulty mapper cannot leak one.
 */
export const SAFETY_RULES: SafetyRule[] = [
  { id: 'access-key', pattern: /\baccess_key\b/i },
  { id: 'secret-key', pattern: /\bsecret_key\b/i },
  { id: 'session-token', pattern: /\b(?:session_)?token\s*=/i },
  { id: 'aws-key-id', pattern: /\b(?:AKIA|ASIA|AIDA|AROA)[0-9A-Z]{16}\b/ },
  { id: 'backend-block', pattern: /\bbackend\s*(?:"|\{)/i },
  { id: 'cloud-block', pattern: /^\s*cloud\s*\{/im },
  { id: 'assume-role', pattern: /\bassume_role\b/i },
  { id: 'profile', pattern: /^\s*profile\s*=/im },
  { id: 'shared-credentials', pattern: /\bshared_(?:credentials|config)_files?\b/i },
  { id: 'literal-password', pattern: /\bpassword\s*=\s*"[^"]/i },
  // Twelve digits on their own are an AWS account id (in an ARN or anywhere else).
  { id: 'account-id', pattern: /(?<![\d.\-_a-zA-Z])\d{12}(?![\d.\-_a-zA-Z])/ },
]

export function scanForForbidden(files: readonly TfFile[]): SafetyHit[] {
  const hits: SafetyHit[] = []
  for (const file of files) {
    file.content.split('\n').forEach((text, i) => {
      for (const rule of SAFETY_RULES) {
        if (rule.pattern.test(text)) {
          hits.push({ file: file.path, line: i + 1, rule: rule.id, text: text.trim() })
        }
      }
    })
  }
  return hits
}
