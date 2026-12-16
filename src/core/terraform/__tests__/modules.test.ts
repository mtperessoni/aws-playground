// @vitest-environment node
import '@/core/bootstrap'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listComponents } from '@/core/catalog/registry'
import type { Design } from '@/core/design/schema'
import { serializeDesign } from '@/core/files/designFile'
import { evaluateDesign } from '@/core/rules/engine'
import { catalogCoverage, SKELETON_COMPONENT_IDS } from '../coverage'
import { exampleDesigns, templateDesigns } from '../exampleDesigns'
import { exportDesign } from '../export'
import { haWebDesign } from '../haWeb'
import { listTerraformMappers } from '../mapper'
import { terraformAvailable, terraformFmtCheck } from './tfFmt'

const examples = exampleDesigns()
const templates = templateDesigns()
const designs = [...examples, ...templates, { name: 'ha-web', design: haWebDesign() }]

describe('REQ-010.2 every component of the network and services modules maps to Terraform', () => {
  it('has a mapper for every registered component and the skeleton list', () => {
    expect(listComponents().length).toBeGreaterThan(20)
    expect(catalogCoverage().missing).toEqual([])
    for (const id of SKELETON_COMPONENT_IDS) {
      expect(
        listTerraformMappers().some((m) => m.componentId === id),
        id,
      ).toBe(true)
    }
  })

  it('finds the example designs of both modules', () => {
    const modules = new Set(examples.map((e) => e.name.split('-')[0]))
    expect([...modules]).toEqual(expect.arrayContaining(['network', 'services']))
    expect(examples.length).toBeGreaterThanOrEqual(23)
  })

  it.each(designs.map((d) => [d.name, d.design] as const))(
    '%s: valid design, exports without errors or unmapped components',
    (_name, design) => {
      expect(evaluateDesign(design).filter((f) => f.severity === 'block')).toEqual([])
      const result = exportDesign(design)
      expect(
        result.diagnostics.filter((d) => d.severity === 'error' || d.code === 'unmapped-component'),
      ).toEqual([])
      expect(result.ok).toBe(true)
    },
  )

  it('maps the components the PRD names to the resources the PRD names', () => {
    const types = (name: string) => {
      const found = designs.find((d) => d.name === name)
      const main = exportDesign(found?.design as Design).files.find((f) => f.path === 'main.tf')
      return [...(main?.content ?? '').matchAll(/^resource "(\w+)"/gm)].map((m) => m[1])
    }
    const ha = new Set(types('ha-web'))
    for (const t of [
      'aws_vpc',
      'aws_subnet',
      'aws_internet_gateway',
      'aws_nat_gateway',
      'aws_eip',
      'aws_route_table',
      'aws_route',
      'aws_route_table_association',
      'aws_security_group',
      'aws_vpc_security_group_ingress_rule',
      'aws_lb',
      'aws_lb_listener',
      'aws_lb_target_group',
      'aws_autoscaling_attachment',
      'aws_launch_template',
      'aws_autoscaling_group',
      'aws_db_subnet_group',
      'aws_db_instance',
      'aws_elasticache_subnet_group',
      'aws_elasticache_replication_group',
      'aws_route53_zone',
      'aws_route53_record',
    ]) {
      expect(ha.has(t), t).toBe(true)
    }
  })
})

describe('REQ-010.2 and REQ-010.5 on real designs', () => {
  it('exposes region, CIDRs and instance types as variables with the design values', () => {
    const result = exportDesign(haWebDesign())
    const vars = result.files.find((f) => f.path === 'variables.tf')?.content ?? ''
    expect(vars).toMatch(/variable "region" \{[^}]*default\s+= "us-east-1"/s)
    expect(vars).toMatch(/variable "app_vpc_cidr_block" \{[^}]*default\s+= "10\.0\.0\.0\/16"/s)
    expect(vars).toMatch(/variable "private_a_cidr_block" \{[^}]*default\s+= "10\.0\.11\.0\/24"/s)
    expect(vars).toMatch(/variable "web_fleet_instance_type" \{[^}]*default\s+= "t3\.micro"/s)
    expect(vars).toMatch(/variable "orders_db_instance_class" \{[^}]*default\s+= "db\.t3\.micro"/s)
  })

  it('a NAT gateway per AZ, each in its own subnet, each routed from its own private table', () => {
    const main = exportDesign(haWebDesign()).files.find((f) => f.path === 'main.tf')?.content ?? ''
    expect(main.match(/resource "aws_nat_gateway"/g)).toHaveLength(2)
    expect(main).toMatch(
      /resource "aws_route" "private_routes_a_to_0_0_0_0_0"[^}]*nat_gateway_id\s+= aws_nat_gateway\.nat_a\.id/s,
    )
    expect(main).toMatch(
      /resource "aws_route" "private_routes_b_to_0_0_0_0_0"[^}]*nat_gateway_id\s+= aws_nat_gateway\.nat_b\.id/s,
    )
  })

  it('traces the connected glue back to its edge in the source map', () => {
    const design = haWebDesign()
    const result = exportDesign(design)
    const attach = result.sourceMap.filter((e) =>
      e.address.startsWith('aws_autoscaling_attachment.'),
    )
    expect(attach.map((e) => e.nodeId).sort()).toEqual(['alb', 'asg'])
    expect(attach[0]?.edgeId).toBe(
      design.edges.find((e) => e.source === 'alb' && e.target === 'asg')?.id,
    )
    const lb = result.sourceMap.filter((e) => e.nodeId === 'alb' && e.blockType === 'resource')
    expect(lb.map((e) => e.address.split('.')[0]).sort()).toEqual([
      'aws_autoscaling_attachment',
      'aws_lb',
      'aws_lb_listener',
      'aws_lb_target_group',
      'aws_route53_record',
    ])
  })

  it('REQ-010.4: a design with a blocking violation is refused with the list', () => {
    const bad = haWebDesign()
    bad.nodes = bad.nodes.map((n) => (n.id === 'db' ? { ...n, parentId: 'vpc' } : n))
    const result = exportDesign(bad)
    expect(evaluateDesign(bad).some((f) => f.severity === 'block')).toBe(true)
    expect(result.ok).toBe(false)
    expect(result.files).toEqual([])
    expect(result.violations.length).toBeGreaterThan(0)
  })
})

describe('terraform fmt on every example export', () => {
  it.skipIf(!terraformAvailable).each(designs.map((d) => [d.name, d.design] as const))(
    '%s: every .tf file is already formatted',
    (_name, design) => {
      const files = exportDesign(design).files.filter((f) => f.path.endsWith('.tf'))
      expect(terraformFmtCheck(files)).toEqual([])
    },
    60_000,
  )
})

describe('REQ-010.3 the build fails when an export does not validate', () => {
  const root = join(__dirname, '..', '..', '..', '..')

  it('exits 1 and names the violations when a design cannot be exported', () => {
    const bad = haWebDesign()
    bad.nodes = bad.nodes.map((n) => (n.id === 'db' ? { ...n, parentId: 'vpc' } : n))
    const dir = mkdtempSync(join(tmpdir(), 'tf-validate-'))
    try {
      const file = join(dir, 'bad.json')
      writeFileSync(file, serializeDesign({ ...bad, name: 'bad' }))
      const run = spawnSync(process.execPath, ['scripts/validate-terraform.mjs', file], {
        cwd: root,
        encoding: 'utf8',
        windowsHide: true,
      })
      expect(run.status).toBe(1)
      expect(run.stdout).toContain('FAIL bad')
      expect(run.stdout).toContain('violation:')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)

  it('is wired as `npm run validate:terraform`', async () => {
    const pkg = (await import('../../../../package.json')).default as {
      scripts: Record<string, string>
    }
    expect(pkg.scripts['validate:terraform']).toContain('validate-terraform.mjs')
  })

  // Real `terraform init` + `validate` (+ `tflint` when installed) over every example and the HA
  // design. It downloads the AWS provider on a cold cache, so it is opt-in: VALIDATE_TERRAFORM=1.
  it.runIf(terraformAvailable && process.env.VALIDATE_TERRAFORM === '1')(
    'REQ-010.3 terraform validate passes for every example and the HA design (tflint reported, never faked)',
    () => {
      const run = spawnSync(
        process.execPath,
        ['scripts/validate-terraform.mjs', '--examples', '--ha'],
        { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
      )
      expect(run.stdout).not.toContain('FAIL')
      expect(run.status).toBe(0)
      const rows = run.stdout.split('\n').filter((l) => l.startsWith('ok '))
      expect(rows.length).toBe(designs.length)
      for (const row of rows) {
        expect(row).toContain('validate=pass')
        expect(row).toMatch(/tflint=(pass|SKIPPED)/)
      }
    },
    30 * 60_000,
  )
})
