import { describe, expect, it } from 'vitest'
import en from '../locales/en.json'

const sources = import.meta.glob<string>(['../*.ts', '../*.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('simulation feature structure', () => {
  it('only engine.ts imports the engine (one place to change when the API moves)', () => {
    const offenders = Object.entries(sources)
      .filter(([path]) => !path.endsWith('/engine.ts'))
      .filter(([, text]) => /from ['"]@\/core\/sim(['/])/.test(text))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })

  it('every literal t() key exists in locales/en.json', () => {
    const keys = new Set<string>()
    for (const text of Object.values(sources)) {
      for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) keys.add(m[1] as string)
    }
    expect(keys.size).toBeGreaterThan(100)
    const missing = [...keys].filter((k) => !(k in en))
    expect(missing).toEqual([])
  })

  it('the families of computed keys exist', () => {
    const families = {
      'sim.cause.': ['http5xx', 'throttle', 'timeout', 'blocked'],
      'sim.verdict.': ['healthy', 'degraded', 'failed'],
      'sim.shape.': ['constant', 'ramp', 'spike'],
      'sim.load.shape.': ['constant', 'ramp', 'spike'],
      'sim.compare.better.': ['a', 'b', 'tie'],
    }
    const missing = Object.entries(families).flatMap(([prefix, names]) =>
      names.map((n) => `${prefix}${n}`).filter((k) => !(k in en)),
    )
    expect(missing).toEqual([])
  })

  it('no key is unused', () => {
    const text = Object.values(sources).join('\n')
    const computed = /^sim\.(cause|verdict|shape|load\.shape|compare\.better)\./
    const unused = Object.keys(en).filter((k) => !computed.test(k) && !text.includes(`'${k}'`))
    expect(unused).toEqual([])
  })

  it('English strings resolve through i18n (flat keys alongside the module keys)', async () => {
    const { t } = await import('../i18n')
    expect(t('sim.controls.run')).toBe('Run')
    expect(t('sim.load.targetRps.help', { readable: '1 M req/s' })).toContain('1 M req/s')
    expect(t('sim.chart.errors')).toBe('Errors by cause')
  })
})
