import { beforeEach, describe, expect, it } from 'vitest'
import { analyze } from '../analyze'
import { createSimClient } from '../client'
import { runSimulation, SimulationCancelled } from '../engine'
import { PlaybackController } from '../playback'
import { downsample, downsampleResult } from '../sample'
import { FAKE_MODELS, publicNetwork, singleEc2 } from './fakes'

beforeEach(publicNetwork)

const opts = { models: FAKE_MODELS, noise: 'none' as const, seed: 1 }
const long = () =>
  singleEc2({}, { shape: 'ramp', targetRps: 1000, rampS: 60, durationS: 600, work: { cpuMs: 20 } })

describe('progress and cancellation (for the UI)', () => {
  it('reports progress about every 2 % and ends at the total', () => {
    const calls: [number, number][] = []
    runSimulation(long(), undefined, { ...opts, onProgress: (d, t) => calls.push([d, t]) })
    expect(calls.length).toBeGreaterThan(20)
    expect(calls.length).toBeLessThanOrEqual(60)
    expect(calls.at(-1)).toEqual([600, 600])
    for (let i = 1; i < calls.length; i++) {
      expect(calls[i]?.[0]).toBeGreaterThanOrEqual(calls[i - 1]?.[0] ?? 0)
    }
  })

  it('an aborted signal stops a run with SimulationCancelled', () => {
    const ctl = new AbortController()
    ctl.abort()
    expect(() => runSimulation(long(), undefined, { ...opts, signal: ctl.signal })).toThrow(
      SimulationCancelled,
    )
  })

  it('the client run can be cancelled in the middle and reports progress', async () => {
    const client = createSimClient()
    const ctl = new AbortController()
    let last = 0
    const run = client.run(long(), undefined, {
      ...opts,
      signal: ctl.signal,
      onProgress: (done) => {
        last = done
        if (done >= 200) ctl.abort()
      },
    })
    await expect(run).rejects.toBeInstanceOf(SimulationCancelled)
    expect(last).toBeGreaterThanOrEqual(200)
    expect(last).toBeLessThan(600)
    // the client is still usable afterwards
    const ok = await client.run(long(), undefined, opts)
    expect(ok.ticks).toBe(600)
  })

  it('a run that is not cancelled finishes with the same result as the synchronous one', async () => {
    const client = createSimClient()
    const viaClient = await client.run(long(), undefined, opts)
    expect(viaClient).toEqual(runSimulation(long(), undefined, opts))
  })
})

describe('sampling for charts', () => {
  it('downsample keeps peaks with max and averages with mean', () => {
    const values = [1, 1, 1, 9, 1, 1, 1, 1]
    expect(downsample(values, 4, 'max')).toEqual([1, 9, 1, 1])
    expect(downsample(values, 4, 'mean')).toEqual([1, 5, 1, 1])
    expect(downsample(values, 100)).toEqual(values)
  })

  it('downsampleResult cuts a 10-minute run at 100 ms ticks to a chartable size', () => {
    const design = singleEc2(
      {},
      { shape: 'ramp', targetRps: 1_000_000, rampS: 60, durationS: 600, work: { cpuMs: 20 } },
    )
    const full = runSimulation(design, undefined, { ...opts, tickMs: 100 })
    expect(full.ticks).toBe(6000)
    const small = downsampleResult(full, 600)
    expect(small.ticks).toBe(600)
    expect(small.time).toHaveLength(600)
    expect(small.tickMs).toBe(1000)
    const web = small.nodes[Object.keys(small.nodes).find((id) => id.startsWith('web')) ?? '']
    expect(web?.utilisation).toHaveLength(600)
    expect(web?.errors.timeout).toHaveLength(600)
    expect(small.totals.offered).toHaveLength(600)
    // the same first failure, found on the small series
    expect(analyze(small).firstFailure?.nodeType).toBe('ec2')
    // totals over the run are preserved by the mean
    const sum = (v: number[], dt: number) => v.reduce((s, x) => s + x * dt, 0)
    expect(sum(small.totals.offered, 1)).toBeCloseTo(sum(full.totals.offered, 0.1), 3)
  })

  it('a downsampled result plays back like any other', () => {
    const small = downsampleResult(runSimulation(long(), undefined, { ...opts, tickMs: 250 }), 100)
    const p = new PlaybackController(small)
    p.step()
    expect(p.clockS).toBe(small.tickMs / 1000)
    expect(p.frame()).toBeDefined()
  })

  it('a result already small enough is returned as is', () => {
    const r = runSimulation(long(), undefined, opts)
    expect(downsampleResult(r, 1000)).toBe(r)
  })
})
