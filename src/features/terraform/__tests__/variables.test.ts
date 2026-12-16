import './support'
import { describe, expect, it } from 'vitest'
import { createDesign } from '@/core/design/design'
import { exportDesign } from '@/core/terraform'
import { readVariables } from '../variables'
import { haWebDesign } from './support'

describe('REQ-010.5 variables listed from the generated variables.tf', () => {
  it('REQ-010.5 reads name, type, default and description of every variable of the HA web export', () => {
    const result = exportDesign(haWebDesign())
    const variables = readVariables(result.files)
    const region = variables.find((v) => v.name === 'region')
    expect(region).toMatchObject({ type: 'string', defaultValue: 'us-east-1' })
    expect(region?.description).toMatch(/region/i)
    expect(variables.find((v) => v.name === 'web_vpc_cidr_block')?.defaultValue).toBe('10.0.0.0/16')
    // Every `variable` block of the file is listed, none is lost or invented.
    const declared = result.files
      .find((f) => f.path === 'variables.tf')
      ?.content.match(/^variable "/gm)
    expect(variables).toHaveLength(declared?.length ?? -1)
  })

  it('REQ-010.5 still lists var.region for a design without a Region node, which has no source-map entry', () => {
    const result = exportDesign(createDesign('No region'))
    expect(result.ok).toBe(true)
    expect(result.sourceMap.some((e) => e.address === 'var.region')).toBe(false)
    expect(readVariables(result.files).map((v) => v.name)).toContain('region')
  })
})
