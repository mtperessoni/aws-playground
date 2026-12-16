import { spawnSync } from 'node:child_process'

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
