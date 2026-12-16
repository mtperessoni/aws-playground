import type { Design } from '../design/schema'
import { designFileName, type ParseResult, parseDesignFile, serializeDesign } from './designFile'

/** Trigger a browser download of any text or binary content. */
export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }))
}

/** Save a design as a versioned JSON file the learner keeps (no backend, so this is the export). */
export function saveDesignToFile(design: Design): void {
  downloadText(designFileName(design), serializeDesign(design), 'application/json')
}

export async function readDesignFromFile(file: File): Promise<ParseResult> {
  return parseDesignFile(await file.text())
}

/** Open the native file picker and parse the chosen design file. Resolves `null` when cancelled. */
export function pickDesignFile(): Promise<{ file: File; result: ParseResult } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json,.awsplayground.json'
    input.addEventListener('change', async () => {
      const file = input.files?.[0]
      resolve(file ? { file, result: await readDesignFromFile(file) } : null)
    })
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })
}
