import { describe, expect, it } from 'vitest'
import { designFileName, parseDesignFile, serializeDesign } from '../files/designFile'
import { sampleDesign } from './fixtures'

describe('design file', () => {
  it('round-trips a design unchanged (save then open)', () => {
    const design = { ...sampleDesign(), extensions: { simulation: { rps: 1000 } } }
    const result = parseDesignFile(serializeDesign(design))
    expect(result).toEqual({ ok: true, design })
  })
  it('keeps unknown component types: rule violations never block opening', () => {
    const d = sampleDesign()
    d.nodes[3] = { ...d.nodes[3]!, type: 'quantum-computer' }
    expect(parseDesignFile(serializeDesign(d)).ok).toBe(true)
  })
  it('refuses text that is not JSON, not ours, or from a newer app', () => {
    const code = (t: string) => {
      const r = parseDesignFile(t)
      return r.ok ? 'ok' : r.error.code
    }
    expect(code('{nope')).toBe('not-json')
    expect(code('{"hello":1}')).toBe('not-a-design-file')
    expect(code('{"format":"aws-playground","formatVersion":999}')).toBe('newer-version')
  })
  it('refuses a structurally broken design with a list of issues', () => {
    const r = parseDesignFile(
      JSON.stringify({ format: 'aws-playground', formatVersion: 1, design: { id: '', nodes: 5 } }),
    )
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.issues?.length).toBeGreaterThan(0)
  })
  it('refuses broken references', () => {
    const d = sampleDesign()
    d.edges.push({ id: 'e', source: 'i', target: 'nope', type: 'traffic', config: {} })
    const r = parseDesignFile(serializeDesign(d))
    expect(r.ok === false && r.error.code).toBe('broken-references')
  })
  it('derives a safe file name', () => {
    expect(designFileName({ name: 'My HA Web App!' })).toBe('my-ha-web-app.awsplayground.json')
    expect(designFileName({ name: '???' })).toBe('design.awsplayground.json')
  })
})
