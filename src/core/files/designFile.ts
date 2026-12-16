import { z } from 'zod'
import { checkIntegrity } from '../design/design'
import { CURRENT_FILE_VERSION, FILE_FORMAT, MIGRATIONS } from '../design/migrations'
import { type Design, DesignSchema } from '../design/schema'
import type { JsonValue } from '../json'

export const APP_VERSION = '0.1.0'

export interface DesignFileEnvelope {
  format: typeof FILE_FORMAT
  formatVersion: number
  appVersion: string
  savedAt: string
  design: Design
}

export type FileErrorCode =
  'not-json' | 'not-a-design-file' | 'newer-version' | 'invalid-structure' | 'broken-references'

export interface FileError {
  code: FileErrorCode
  message: string
  issues?: string[]
}

export type ParseResult = { ok: true; design: Design } | { ok: false; error: FileError }

export function toEnvelope(design: Design): DesignFileEnvelope {
  return {
    format: FILE_FORMAT,
    formatVersion: CURRENT_FILE_VERSION,
    appVersion: APP_VERSION,
    savedAt: new Date().toISOString(),
    design,
  }
}

/** Pretty-printed so a saved design diffs well in git. */
export function serializeDesign(design: Design): string {
  return `${JSON.stringify(toEnvelope(design), null, 2)}\n`
}

const EnvelopeHeader = z.object({
  format: z.literal(FILE_FORMAT),
  formatVersion: z.number().int().min(1),
})

/**
 * Parse a saved design. AWS-rule violations never fail here (the learner opens the file and sees
 * them listed); only an unreadable or structurally broken file is refused, with a reason.
 */
export function parseDesignFile(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: { code: 'not-json', message: 'This file is not valid JSON.' } }
  }
  const header = EnvelopeHeader.safeParse(raw)
  if (!header.success) {
    return {
      ok: false,
      error: {
        code: 'not-a-design-file',
        message: 'This file is not an AWS Playground design.',
      },
    }
  }
  if (header.data.formatVersion > CURRENT_FILE_VERSION) {
    return {
      ok: false,
      error: {
        code: 'newer-version',
        message: `This design was saved by a newer version of AWS Playground (file format ${header.data.formatVersion}, this app reads up to ${CURRENT_FILE_VERSION}).`,
      },
    }
  }

  let envelope = raw as Record<string, JsonValue>
  for (let v = header.data.formatVersion; v < CURRENT_FILE_VERSION; v++) {
    const migrate = MIGRATIONS[v]
    if (!migrate) {
      return {
        ok: false,
        error: { code: 'invalid-structure', message: `No migration from file format ${v}.` },
      }
    }
    envelope = { ...migrate(envelope), formatVersion: v + 1 }
  }

  const parsed = DesignSchema.safeParse(envelope.design)
  if (!parsed.success) {
    return {
      ok: false,
      error: {
        code: 'invalid-structure',
        message: 'The design in this file is malformed.',
        issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
      },
    }
  }
  const integrity = checkIntegrity(parsed.data)
  if (integrity.length > 0) {
    return {
      ok: false,
      error: {
        code: 'broken-references',
        message: 'The design in this file has broken references.',
        issues: integrity.map((i) => i.message),
      },
    }
  }
  return { ok: true, design: parsed.data }
}

export function designFileName(design: Pick<Design, 'name'>): string {
  const slug =
    design.name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'design'
  return `${slug}.awsplayground.json`
}
