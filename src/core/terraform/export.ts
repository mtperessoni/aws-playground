import JSZip from 'jszip'
import { checkIntegrity } from '../design/design'
import type { Design } from '../design/schema'
import { downloadBlob } from '../files/io'
import { evaluateDesign } from '../rules/engine'
import './discover'
import { generateTerraform } from './generate'
import { listTerraformMappers } from './mapper'
import { slugify } from './names'
import { scanForForbidden } from './safety'
import type { Diagnostic, ExportOptions, ExportResult, SourceMapEntry } from './types'

const refused = (partial: Partial<ExportResult>): ExportResult => ({
  ok: false,
  files: [],
  sourceMap: [],
  violations: [],
  warnings: [],
  diagnostics: [],
  ...partial,
})

/**
 * Turn a design into Terraform files.
 *
 * Refuses (`ok: false`, no files) when the design has a blocking AWS-rule finding (REQ-010.4),
 * when it is structurally broken, when a mapper misbehaves, or when the output would contain a
 * credential, a backend or an account id (REQ-010.6). Warnings and unmapped components do not
 * refuse; they are reported.
 */
export function exportDesign(design: Design, options: ExportOptions = {}): ExportResult {
  const integrity = checkIntegrity(design)
  if (integrity.length > 0) {
    return refused({
      diagnostics: integrity.map(
        (i): Diagnostic => ({
          severity: 'error',
          code: 'invalid-design',
          message: i.message,
          nodeId: i.id,
        }),
      ),
    })
  }

  const findings = evaluateDesign(design, options.rules)
  const violations = findings.filter((f) => f.severity === 'block')
  // Best-practice advice never stops an export and is not an export warning.
  const warnings = findings.filter((f) => f.severity === 'warn')
  if (violations.length > 0) return refused({ violations, warnings })

  const generated = generateTerraform(design, options.mappers ?? listTerraformMappers())
  const diagnostics = [...generated.diagnostics]
  for (const hit of scanForForbidden(generated.files)) {
    diagnostics.push({
      severity: 'error',
      code: 'forbidden-content',
      message: `${hit.file}:${hit.line} matches the "${hit.rule}" safety rule: ${hit.text}`,
    })
  }
  if (diagnostics.some((d) => d.severity === 'error')) return refused({ warnings, diagnostics })
  return {
    ok: true,
    files: generated.files,
    sourceMap: generated.sourceMap,
    violations: [],
    warnings,
    diagnostics,
  }
}

/** Source map entries for one node: what the code view highlights when it is selected (REQ-010.7). */
export function blocksForNode(sourceMap: readonly SourceMapEntry[], nodeId: string) {
  return sourceMap.filter((e) => e.nodeId === nodeId)
}

/** The node that produced the block covering a line, if any (click in the code view -> canvas). */
export function nodesAtLine(sourceMap: readonly SourceMapEntry[], file: string, line: number) {
  return sourceMap.filter((e) => e.file === file && e.startLine <= line && line <= e.endLine)
}

export class ExportRefusedError extends Error {
  readonly result: ExportResult
  constructor(result: ExportResult) {
    const why =
      result.violations.length > 0
        ? `${result.violations.length} blocking rule violation(s)`
        : result.diagnostics
            .filter((d) => d.severity === 'error')
            .map((d) => d.message)
            .join('; ')
    super(`Terraform export refused: ${why}`)
    this.name = 'ExportRefusedError'
    this.result = result
  }
}

/** Zip bytes of the export, under one folder named after the design. Deterministic. */
export async function exportDesignZipBytes(
  design: Design,
  options: ExportOptions = {},
): Promise<Uint8Array> {
  const result = exportDesign(design, options)
  if (!result.ok) throw new ExportRefusedError(result)
  const zip = new JSZip()
  const dir = zipFolderName(design)
  // A fixed date and no implicit folder entries (jszip stamps those with the current time) keep
  // the archive byte-identical for the same design.
  const date = new Date(Date.UTC(2026, 0, 1))
  for (const file of result.files) {
    zip.file(`${dir}/${file.path}`, file.content, { date, createFolders: false })
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

/** REQ-010.1: a zip of Terraform files. Rejects with `ExportRefusedError` when the export refuses. */
export async function exportDesignZip(design: Design, options: ExportOptions = {}): Promise<Blob> {
  const bytes = await exportDesignZipBytes(design, options)
  return new Blob([bytes as BlobPart], { type: 'application/zip' })
}

export function zipFolderName(design: Design): string {
  return `${slugify(design.name, 'design')}-terraform`
}

/**
 * What the export dialog calls: builds the zip and starts the browser download, or returns the
 * refusal (violations and diagnostics) for the dialog to list instead of throwing.
 */
export async function downloadTerraformZip(
  design: Design,
  options: ExportOptions = {},
): Promise<ExportResult> {
  const result = exportDesign(design, options)
  if (!result.ok) return result
  const blob = await exportDesignZip(design, options)
  downloadBlob(`${zipFolderName(design)}.zip`, blob)
  return result
}
