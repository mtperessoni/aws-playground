import { readFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * WCAG contrast of the token pairs in tokens.css, both themes. Text pairs need 4.5:1, graphics
 * and control edges 3:1. Editing a colour in tokens.css that breaks a pair fails here.
 */
const css = readFileSync(resolvePath(process.cwd(), 'src/ui/tokens.css'), 'utf8').replaceAll(
  '\r',
  '',
)

function block(start: RegExp): string {
  const m = css.match(start)
  if (!m || m.index === undefined) throw new Error(`block not found: ${start}`)
  let i = m.index + m[0].length
  const from = i
  let depth = 1
  while (depth) {
    if (css[i] === '{') depth++
    if (css[i] === '}') depth--
    i++
  }
  return css.slice(from, i - 1)
}
function vars(txt: string): Record<string, string> {
  const o: Record<string, string> = {}
  for (const m of txt.matchAll(/(--[\w-]+):\s*([^;]+);/g))
    o[m[1] as string] = (m[2] as string).trim()
  return o
}

const palette = vars(block(/:root \{\n(?=\s+--p-neutral-50)/))
const light = vars(block(/:root,\n\[data-theme="light"\] \{/))
const dark = vars(block(/\[data-theme="dark"\] \{/))

type Rgba = [number, number, number, number]

function resolve(name: string, set: Record<string, string>): string {
  const v = set[name] ?? palette[name]
  if (v === undefined) throw new Error(`token ${name} not found`)
  const ref = v.match(/^var\((--[\w-]+)\)$/)
  return ref ? resolve(ref[1] as string, set) : v
}
function rgba(v: string): Rgba {
  if (v.startsWith('#')) {
    const h = v.length === 4 ? [...v.slice(1)].map((c) => c + c).join('') : v.slice(1)
    return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)).concat(1) as Rgba
  }
  const m = v.match(/rgb\(([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/)
  if (!m) throw new Error(`unsupported colour ${v}`)
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? Number(m[4]) : 1]
}
const over = (fg: Rgba, bg: Rgba): Rgba =>
  [0, 1, 2]
    .map((i) => (fg[i] as number) * fg[3] + (bg[i] as number) * (1 - fg[3]))
    .concat(1) as Rgba
function lum([r, g, b]: Rgba): number {
  const f = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
function ratio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

const SURFACES = ['--bg', '--surface', '--surface-raised', '--surface-sunken', '--surface-hover']
const CATEGORIES = [
  'network',
  'compute',
  'data',
  'messaging',
  'edge',
  'containers',
  'observability',
  'external',
]

for (const [theme, raw] of [
  ['light', light],
  ['dark', { ...light, ...dark }],
] as const) {
  describe(`token contrast (${theme})`, () => {
    const get = (n: string) => rgba(resolve(n, raw))
    const pairs: [string, Rgba, Rgba, number][] = []

    for (const s of SURFACES) {
      for (const t of ['--fg', '--fg-muted', '--fg-subtle', '--fg-link', '--primary-fg']) {
        pairs.push([`${t} on ${s}`, over(get(t), get(s)), get(s), 4.5])
      }
      pairs.push([`--border-strong on ${s}`, get('--border-strong'), get(s), 3])
      pairs.push([`--focus on ${s}`, get('--focus'), get(s), 3])
    }
    for (const p of ['--primary', '--primary-hover', '--primary-active']) {
      pairs.push([`--on-primary on ${p}`, get('--on-primary'), get(p), 4.5])
    }
    pairs.push([
      '--fg-inverse on --surface-inverse',
      get('--fg-inverse'),
      get('--surface-inverse'),
      4.5,
    ])
    pairs.push([
      '--primary-fg on --primary-subtle',
      get('--primary-fg'),
      over(get('--primary-subtle'), get('--surface')),
      4.5,
    ])
    for (const s of ['ok', 'warn', 'fail', 'info']) {
      for (const base of ['--surface', '--surface-raised']) {
        const sub = over(get(`--${s}-subtle`), get(base))
        pairs.push([`--${s}-fg on --${s}-subtle (${base})`, get(`--${s}-fg`), sub, 4.5])
        pairs.push([`--fg on --${s}-subtle (${base})`, get('--fg'), sub, 4.5])
        pairs.push([`--${s}-fg on ${base}`, get(`--${s}-fg`), get(base), 4.5])
        pairs.push([`--${s}-indicator on ${base}`, get(`--${s}-indicator`), get(base), 3])
      }
      pairs.push([`--on-solid on --${s}-solid`, get('--on-solid'), get(`--${s}-solid`), 4.5])
    }
    for (const c of CATEGORIES) {
      const fg = get(`--cat-${c}`)
      for (const base of ['--surface', '--surface-raised']) {
        pairs.push([`--cat-${c} on ${base}`, fg, get(base), 4.5])
        pairs.push([
          `--cat-${c} on its tint (${base})`,
          fg,
          over([fg[0], fg[1], fg[2], 0.13], get(base)),
          4.5,
        ])
      }
    }
    for (const b of ['region', 'az', 'vpc', 'public', 'private']) {
      pairs.push([
        `--boundary-${b}-border on --surface`,
        get(`--boundary-${b}-border`),
        get('--surface'),
        3,
      ])
    }
    for (const e of ['traffic', 'route', 'telemetry', 'blocked']) {
      pairs.push([`--edge-${e} on --bg`, get(`--edge-${e}`), get('--bg'), 3])
    }
    pairs.push(['--node-selected on --surface', get('--node-selected'), get('--surface'), 3])
    pairs.push(['--node-border on --surface', get('--node-border'), get('--surface'), 3])

    it(`all ${pairs.length} pairs meet WCAG AA`, () => {
      const failing = pairs
        .map(([name, fg, bg, min]) => ({ name, r: ratio(fg, bg), min }))
        .filter((p) => p.r < p.min)
        .map((p) => `${p.name}: ${p.r.toFixed(2)} < ${p.min}`)
      expect(failing).toEqual([])
    })
  })
}
