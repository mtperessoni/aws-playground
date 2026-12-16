import { beforeEach, describe, expect, it } from 'vitest'
import '../../bootstrap'
import { catalogCoverage, mappingCoverage, SKELETON_COMPONENT_IDS } from '../coverage'
import { assertUniqueMappers, discoveredMapperFiles } from '../discover'
import { clearTerraformMappers, listTerraformMappers, registerTerraformMappers } from '../mapper'
import '../discover'

const strict = process.env.STRICT_TF_COVERAGE === '1'

describe('REQ-010.2 mapping coverage helper', () => {
  it('reports covered and missing components', () => {
    const mappers = ['vpc', 'subnet'].map((componentId) => ({ componentId, map: () => [] }))
    expect(mappingCoverage(['vpc', 'subnet', 'alb', 'alb'], mappers)).toEqual({
      covered: ['subnet', 'vpc'],
      missing: ['alb'],
    })
  })

  it('knows the skeleton ids from the engineering guide', () => {
    expect(SKELETON_COMPONENT_IDS).toEqual(
      expect.arrayContaining(['vpc', 'alb', 'route53', 'clients']),
    )
  })
})

describe('mapper registry and discovery', () => {
  beforeEach(() => clearTerraformMappers())

  it('registers mappers by component id; a later registration replaces an earlier one', () => {
    registerTerraformMappers([{ componentId: 'vpc', map: () => [] }])
    const replacement = { componentId: 'vpc', map: () => [] }
    registerTerraformMappers([replacement])
    expect(listTerraformMappers()).toEqual([replacement])
  })

  it('refuses two files that map the same component', () => {
    const m = { componentId: 'vpc', map: () => [] }
    expect(() =>
      assertUniqueMappers([
        ['/src/modules/a/terraform.ts', [m]],
        ['/src/modules/b/terraform.ts', [m]],
      ]),
    ).toThrow(/Duplicate Terraform mapper for "vpc"/)
  })
})

// REQ-010.2: "mapping table covers every skeleton component". Until the network and services
// modules ship their `terraform.ts`, the gap is listed as todos; STRICT_TF_COVERAGE=1 (CI after
// the merge) turns it into a failure.
describe('REQ-010.2 every catalog component has a mapper', () => {
  // Re-read after the registry tests cleared it: discovery runs once at import time.
  const discovered = discoveredMapperFiles.length
  const loaded = listTerraformMappers()
  const { missing } = catalogCoverage(loaded)
  if (strict || missing.length === 0) {
    it('has a mapper for every component', () => {
      expect(catalogCoverage(loaded).missing).toEqual([])
    })
  } else {
    it.todo(
      `${missing.length} of the components have no mapper yet (${discovered} mapper files found)`,
    )
    for (const id of missing) it.todo(`mapper for ${id}`)
  }
})
