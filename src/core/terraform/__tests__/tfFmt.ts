import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export const terraformAvailable =
  spawnSync('terraform', ['version'], { windowsHide: true }).status === 0

/** Run `terraform fmt -` over text: what Terraform itself would rewrite it to. */
export function terraformFmt(text: string): string {
  const run = spawnSync('terraform', ['fmt', '-no-color', '-'], {
    input: text,
    encoding: 'utf8',
    windowsHide: true,
  })
  if (run.status !== 0) throw new Error(`terraform fmt failed: ${run.stderr || run.stdout}`)
  return run.stdout
}

/**
 * `terraform fmt -check -recursive` over a set of files in one process: the paths of the files fmt
 * would change (empty when all are formatted). Throws when a file does not even parse.
 */
export function terraformFmtCheck(files: readonly { path: string; content: string }[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'tf-fmt-check-'))
  try {
    for (const f of files) {
      const target = join(dir, f.path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, f.content)
    }
    const run = spawnSync('terraform', ['fmt', '-check', '-recursive', '-no-color'], {
      cwd: dir,
      encoding: 'utf8',
      windowsHide: true,
    })
    if (run.status === 0) return []
    if (run.status === 3) {
      return run.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    }
    throw new Error(`terraform fmt failed: ${run.stderr || run.stdout}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
