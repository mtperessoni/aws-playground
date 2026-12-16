import type { Finding, Rule } from '../rules/types'
import type { TerraformMapper } from './mapper'

export interface TfFile {
  /** Relative path inside the export (`main.tf`). */
  path: string
  content: string
}

/**
 * Provenance of one generated block (REQ-010.7): which design node (or edge) produced it and where
 * it sits in the generated file. Lines are 1-based and inclusive; the block's `# comment` is not
 * part of the range.
 */
export interface SourceMapEntry {
  file: string
  startLine: number
  endLine: number
  /** `resource`, `data`, `variable`, `output`, `provider`, `terraform`, `locals`. */
  blockType: string
  /** `aws_vpc.main`, `data.aws_ami.al2023`, `var.region`, `output.vpc_id`, `provider.aws`. */
  address: string
  nodeId: string
  edgeId?: string
}

export type DiagnosticCode =
  | 'invalid-design'
  | 'unmapped-component'
  | 'mapper-failed'
  | 'forbidden-block'
  | 'duplicate-address'
  | 'unresolved-reference'
  | 'dependency-cycle'
  | 'variable-conflict'
  | 'variable-type'
  | 'region-defaulted'
  | 'multiple-regions'
  | 'forbidden-content'

export interface Diagnostic {
  severity: 'error' | 'warning'
  code: DiagnosticCode
  message: string
  nodeId?: string
}

export interface ExportResult {
  /** True when files were produced: no blocking finding and no error diagnostic. */
  ok: boolean
  /** Empty when `ok` is false. */
  files: TfFile[]
  sourceMap: SourceMapEntry[]
  /** Blocking findings that make the export refuse (REQ-010.4). */
  violations: Finding[]
  /** Non-blocking findings of the design, for information. */
  warnings: Finding[]
  /** Problems of the export itself (a missing mapper, an unresolved reference...). */
  diagnostics: Diagnostic[]
}

export interface ExportOptions {
  /** Defaults to the discovered `src/modules/<m>/terraform.ts` mappers. */
  mappers?: readonly TerraformMapper[]
  /** Defaults to the registered rules. */
  rules?: readonly Rule[]
}
