#!/usr/bin/env node
/**
 * Validate the Terraform export of one or more designs, with no AWS credentials (PRD-010, REQ-010.3).
 *
 *   node scripts/validate-terraform.mjs [--fixture] [--examples] [--ha] [--keep] [--require-tflint] [--out <dir>] [design.json ...]
 *
 * For each design (a saved `.json` file or a bare design) it exports the Terraform to a temp
 * directory, then runs:
 *   1. terraform fmt -check -recursive       (the printer is meant to match `terraform fmt`)
 *   2. terraform init -backend=false         (downloads the pinned provider, or uses a mirror)
 *   3. terraform validate
 *   4. tflint --init / tflint --recursive    (only when tflint is installed; otherwise "skipped")
 *
 * "skipped" is never "passed": the summary says so, and `--require-tflint` turns it into a failure.
 * `--fixture` exports the framework's test fixture (fake `vpc` + `subnet` mappers) to prove the
 * pipeline on this machine before the real mappers exist.
 *
 * Offline / blocked registry: set TF_PLUGIN_MIRROR to a directory made with
 * `terraform providers mirror <dir>`; the script then installs from that filesystem mirror
 * (see docs/trds/TRD-010-terraform-export/README.md).
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TFLINT_AWS_RULESET_VERSION = '0.50.0'

const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--') && a !== '--out'))
const outIndex = args.indexOf('--out')
const outDir = outIndex >= 0 ? resolve(args[outIndex + 1] ?? '') : undefined
const inputs = args.filter(
  (a, i) => !a.startsWith('--') && i !== (outIndex >= 0 ? outIndex + 1 : -1),
)

if (flags.has('--help')) {
  console.log(
    'usage: validate-terraform.mjs [--fixture] [--examples] [--ha] [--keep] [--require-tflint] [--out dir] [design.json ...]',
  )
  process.exit(0)
}

/**
 * A clean environment: no AWS credentials or profile can reach Terraform or tflint, and no TF_*
 * setting of the developer's shell (CLI args, config file, tokens, workspace) changes the result.
 */
function cleanEnv(extra = {}) {
  const env = {}
  for (const [k, v] of Object.entries(process.env)) {
    if (/^AWS_/i.test(k) || /^TF_/i.test(k)) continue
    env[k] = v
  }
  return {
    ...env,
    TF_IN_AUTOMATION: '1',
    TF_INPUT: '0',
    AWS_EC2_METADATA_DISABLED: 'true',
    CHECKPOINT_DISABLE: '1',
    ...extra,
  }
}

function run(cmd, cmdArgs, options) {
  const result = spawnSync(cmd, cmdArgs, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  })
  return {
    status: result.error ? -1 : (result.status ?? -1),
    out: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error ? String(result.error) : ''}`,
    missing: result.error?.code === 'ENOENT',
  }
}

const hasTerraform = !run('terraform', ['version']).missing
const hasTflint = !run('tflint', ['--version']).missing
if (!hasTerraform) {
  console.error('terraform is not installed or not on PATH: nothing can be validated.')
  process.exit(2)
}

const work = outDir ?? mkdtempSync(join(tmpdir(), 'aws-playground-tf-'))
mkdirSync(work, { recursive: true })
const pluginCache = join(tmpdir(), 'aws-playground-tf-plugin-cache')
mkdirSync(pluginCache, { recursive: true })

// Optional filesystem mirror for machines that cannot reach registry.terraform.io.
// One shared data dir: the provider (hundreds of MB) is installed once, every design reuses it.
const dataDir = join(work, '.tfdata')
mkdirSync(dataDir, { recursive: true })
const tfEnv = { TF_PLUGIN_CACHE_DIR: pluginCache, TF_DATA_DIR: dataDir }
if (process.env.TF_PLUGIN_MIRROR) {
  const cliConfig = join(work, 'terraform.rc')
  const mirror = resolve(process.env.TF_PLUGIN_MIRROR).replace(/\\/g, '/')
  writeFileSync(
    cliConfig,
    `provider_installation {\n  filesystem_mirror {\n    path    = "${mirror}"\n    include = ["registry.terraform.io/hashicorp/aws"]\n  }\n}\n`,
  )
  tfEnv.TF_CLI_CONFIG_FILE = cliConfig
  delete tfEnv.TF_PLUGIN_CACHE_DIR
}

// ---- load the exporter through Vite so `@/` aliases and import.meta.glob work ----------------
const { createServer } = await import('vite')
const react = (await import('@vitejs/plugin-react')).default
const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  plugins: [react()],
  resolve: { alias: { '@': join(root, 'src') } },
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})

class UsageError extends Error {}

/** @type {{ name: string, design: any, mappers?: any[] }[]} */
const designs = []
try {
  await server.ssrLoadModule('/src/core/bootstrap.ts')
  const { exportDesign } = await server.ssrLoadModule('/src/core/terraform/export.ts')
  const { parseDesignFile } = await server.ssrLoadModule('/src/core/files/designFile.ts')

  if (flags.has('--fixture')) {
    const fx = await server.ssrLoadModule('/src/core/terraform/__tests__/fixtures.ts')
    designs.push({ name: 'fixture', design: fx.fixtureDesign(), mappers: fx.fakeMappers })
  }
  if (flags.has('--examples')) {
    const { exampleDesigns, templateDesigns } = await server.ssrLoadModule(
      '/src/core/terraform/exampleDesigns.ts',
    )
    designs.push(...exampleDesigns(), ...templateDesigns())
  }
  if (flags.has('--ha')) {
    const { haWebDesign } = await server.ssrLoadModule('/src/core/terraform/haWeb.ts')
    designs.push({ name: 'ha-web', design: haWebDesign() })
  }
  for (const file of inputs) {
    const parsed = parseDesignFile(readFileSync(resolve(file), 'utf8'))
    if (!parsed.ok) {
      throw new UsageError(`${file}: ${parsed.error.message}`)
    }
    designs.push({ name: basename(file).replace(/\.[^.]+$/, ''), design: parsed.design })
  }
  if (designs.length === 0) {
    throw new UsageError('Nothing to validate: pass design files, --fixture, --examples or --ha.')
  }

  const rows = []
  let shared
  for (const { name, design, mappers } of designs) {
    const row = { name, fmt: '-', init: '-', validate: '-', tflint: '-', detail: [] }
    rows.push(row)
    const result = exportDesign(design, mappers ? { mappers, rules: [] } : {})
    if (!result.ok) {
      row.fmt = row.init = row.validate = row.tflint = 'not exported'
      row.detail.push(
        ...result.violations.map((v) => `violation: ${v.what.fallback}`),
        ...result.diagnostics
          .filter((d) => d.severity === 'error')
          .map((d) => `${d.code}: ${d.message}`),
      )
      row.failed = true
      continue
    }
    const dir = join(work, name.replace(/[^a-zA-Z0-9_-]+/g, '_'))
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    for (const f of result.files) writeFileSync(join(dir, f.path), f.content)
    row.dir = dir

    const fmt = run('terraform', ['fmt', '-check', '-recursive', '-no-color'], {
      cwd: dir,
      env: cleanEnv(tfEnv),
    })
    row.fmt = fmt.status === 0 ? 'pass' : 'FAIL'
    if (fmt.status !== 0) row.detail.push(`fmt: ${fmt.out.trim()}`)

    // `init` installs the provider (hundreds of MB, hashed on every fresh install). Every export
    // pins the same one, so it runs once and later designs reuse its lock file and the shared data dir.
    const versions = result.files.find((f) => f.path === 'versions.tf')?.content
    let init
    if (shared && shared.versions === versions) {
      copyFileSync(shared.lock, join(dir, '.terraform.lock.hcl'))
      init = { status: 0, out: '', reused: true }
    } else {
      init = run('terraform', ['init', '-backend=false', '-input=false', '-no-color'], {
        cwd: dir,
        env: cleanEnv(tfEnv),
      })
      if (init.status === 0 && versions) {
        shared = { versions, lock: join(dir, '.terraform.lock.hcl') }
      }
    }
    row.init = init.status === 0 ? (init.reused ? 'pass (shared)' : 'pass') : 'FAIL'
    if (init.status !== 0) {
      row.detail.push(`init: ${init.out.trim().split('\n').slice(-12).join('\n')}`)
      row.validate = 'not run (init failed)'
    } else {
      const validate = run('terraform', ['validate', '-json', '-no-color'], {
        cwd: dir,
        env: cleanEnv(tfEnv),
      })
      let parsedJson
      try {
        parsedJson = JSON.parse(validate.out)
      } catch {
        parsedJson = undefined
      }
      const ok = validate.status === 0 && parsedJson?.valid === true
      row.validate = ok ? 'pass' : 'FAIL'
      if (!ok) {
        for (const d of parsedJson?.diagnostics ?? [{ summary: validate.out.trim() }]) {
          row.detail.push(
            `validate: ${d.severity ?? 'error'}: ${d.summary}${d.detail ? ` - ${d.detail}` : ''}`,
          )
        }
      }
    }

    if (!hasTflint) {
      row.tflint = 'SKIPPED (tflint not installed)'
      row.skipped = true
    } else {
      writeFileSync(
        join(dir, '.tflint.hcl'),
        `plugin "aws" {\n  enabled = true\n  version = "${TFLINT_AWS_RULESET_VERSION}"\n  source  = "github.com/terraform-linters/tflint-ruleset-aws"\n}\n`,
      )
      const tfInit = run('tflint', ['--init'], { cwd: dir, env: cleanEnv() })
      const lint =
        tfInit.status === 0
          ? run('tflint', ['--recursive', '--no-color'], { cwd: dir, env: cleanEnv() })
          : tfInit
      row.tflint = lint.status === 0 ? 'pass' : 'FAIL'
      if (lint.status !== 0) row.detail.push(`tflint: ${lint.out.trim()}`)
    }
    row.failed = [row.fmt, row.init, row.validate, row.tflint].includes('FAIL')
    if (flags.has('--require-tflint') && row.skipped) row.failed = true
  }

  const tf = run('terraform', ['version'])
  console.log(tf.out.split('\n')[0])
  console.log(
    `tflint: ${hasTflint ? run('tflint', ['--version']).out.split('\n')[0] : 'not installed'}`,
  )
  console.log('')
  for (const r of rows) {
    console.log(
      `${r.failed ? 'FAIL' : 'ok  '} ${r.name}  fmt=${r.fmt}  init=${r.init}  validate=${r.validate}  tflint=${r.tflint}`,
    )
    for (const d of r.detail) console.log(`       ${d.replace(/\n/g, '\n       ')}`)
    if (r.dir && flags.has('--keep')) console.log(`       files: ${r.dir}`)
  }
  const failed = rows.filter((r) => r.failed)
  const skipped = rows.filter((r) => r.skipped)
  console.log('')
  console.log(
    `${rows.length - failed.length}/${rows.length} designs passed${skipped.length ? `; tflint SKIPPED for ${skipped.length} (not a pass)` : ''}.`,
  )
  process.exitCode = failed.length > 0 ? 1 : 0
} catch (error) {
  if (!(error instanceof UsageError)) throw error
  console.error(error.message)
  process.exitCode = 2
} finally {
  await server.close()
  if (!outDir && !flags.has('--keep')) rmSync(work, { recursive: true, force: true })
}
