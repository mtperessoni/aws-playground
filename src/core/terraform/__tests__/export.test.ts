// @vitest-environment node
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the HCL interpolation text is what these tests escape.
// biome-ignore-all lint/style/noNonNullAssertion: fixtures have known nodes.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import JSZip from 'jszip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ec2InSubnet, node, sampleDesign, testComponents } from '../../__tests__/fixtures'
import { clearComponents, registerComponents } from '../../catalog/registry'
import { clearRules, registerRules } from '../../rules/registry'
import type { Rule } from '../../rules/types'
import {
  blocksForNode,
  ExportRefusedError,
  exportDesign,
  exportDesignZip,
  exportDesignZipBytes,
  nodesAtLine,
} from '../export'
import { AWS_PROVIDER_VERSION } from '../generate'
import { call, nested, ref, resource, str } from '../hcl'
import type { TerraformMapper } from '../mapper'
import { scanForForbidden } from '../safety'
import { fakeMappers, fixtureDesign } from './fixtures'

import { terraformAvailable } from './tfFmt'

beforeEach(() => {
  clearComponents()
  clearRules()
  registerComponents(testComponents)
  registerRules([ec2InSubnet])
})

const fileOf = (result: ReturnType<typeof exportDesign>, path: string) =>
  result.files.find((f) => f.path === path)?.content ?? ''

describe('REQ-010.1 zip with a pinned provider', () => {
  it('produces a zip of Terraform files whose required_providers pins an exact version', async () => {
    const blob = await exportDesignZip(fixtureDesign(), { mappers: fakeMappers })
    expect(blob.type).toBe('application/zip')
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    const names = Object.keys(zip.files).filter((n) => !zip.files[n]?.dir)
    expect(names.sort()).toEqual(
      [
        '.gitignore',
        'README.md',
        'main.tf',
        'outputs.tf',
        'providers.tf',
        'variables.tf',
        'versions.tf',
      ].map((n) => `fixture-network-terraform/${n}`),
    )
    const versions = await zip.file('fixture-network-terraform/versions.tf')?.async('string')
    expect(versions).toMatch(/required_providers \{\n\s+aws = \{/)
    expect(versions).toContain('source  = "hashicorp/aws"')
    expect(versions).toContain(`version = "${AWS_PROVIDER_VERSION}"`)
    // Exact pin: no operator, no range.
    expect(AWS_PROVIDER_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })

  it('is deterministic: the same design gives the same bytes, whenever it is exported', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-03-01T10:00:00Z'))
      const a = await exportDesignZipBytes(fixtureDesign(), { mappers: fakeMappers })
      vi.setSystemTime(new Date('2027-09-09T23:59:59Z'))
      const b = await exportDesignZipBytes(fixtureDesign(), { mappers: fakeMappers })
      expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('REQ-010.4 refuses on blocking violations', () => {
  const misplaced = () => {
    const d = sampleDesign()
    d.nodes[3] = { ...d.nodes[3]!, parentId: 'v' }
    return d
  }

  it('returns the violations and no files', () => {
    const result = exportDesign(misplaced(), { mappers: fakeMappers })
    expect(result.ok).toBe(false)
    expect(result.files).toEqual([])
    expect(result.violations).toHaveLength(1)
    expect(result.violations[0]?.ruleId).toBe('test.ec2.in-subnet')
    expect(result.violations[0]?.nodeIds).toEqual(['i'])
  })

  it('rejects the zip with the same list', async () => {
    const error = await exportDesignZip(misplaced(), { mappers: fakeMappers }).catch((e) => e)
    expect(error).toBeInstanceOf(ExportRefusedError)
    expect((error as ExportRefusedError).result.violations).toHaveLength(1)
  })

  it('does not refuse for warnings', () => {
    const warn: Rule = {
      id: 'test.warn',
      title: 'w',
      severity: 'warn',
      docUrl: 'https://docs.aws.amazon.com/',
      evaluate: ({ design }) => [
        { nodeIds: [design.nodes[0]?.id ?? ''], what: { key: 'w', fallback: 'advice' } },
      ],
    }
    registerRules([warn])
    const result = exportDesign(fixtureDesign(), { mappers: fakeMappers })
    expect(result.ok).toBe(true)
    expect(result.warnings.map((w) => w.ruleId)).toEqual(['test.warn'])
  })

  it('refuses a structurally broken design', () => {
    const d = fixtureDesign()
    d.nodes[0] = { ...d.nodes[0]!, parentId: 'ghost' }
    const result = exportDesign(d, { mappers: fakeMappers })
    expect(result.ok).toBe(false)
    expect(result.diagnostics[0]?.code).toBe('invalid-design')
  })
})

describe('REQ-010.5 variables with the design values as defaults', () => {
  it('exposes region and CIDRs in variables.tf', () => {
    const result = exportDesign(fixtureDesign(), { mappers: fakeMappers })
    expect(result.ok).toBe(true)
    const vars = fileOf(result, 'variables.tf')
    expect(vars).toMatch(/variable "region" \{[^}]*default\s+= "eu-west-1"/s)
    expect(vars).toMatch(/variable "main_vpc_cidr_block" \{[^}]*default\s+= "10\.0\.0\.0\/16"/s)
    expect(vars).toMatch(/variable "public_a_cidr_block" \{[^}]*default\s+= "10\.0\.1\.0\/24"/s)
    // Resources read the variables, never the literal.
    const main = fileOf(result, 'main.tf')
    expect(main).toMatch(/cidr_block\s+= var\.main_vpc_cidr_block/)
    expect(main).not.toContain('"10.0.0.0/16"')
    expect(fileOf(result, 'providers.tf')).toContain('region = var.region')
  })

  it('puts region first and sorts the rest', () => {
    const vars = fileOf(exportDesign(fixtureDesign(), { mappers: fakeMappers }), 'variables.tf')
    const order = [...vars.matchAll(/variable "(\w+)"/g)].map((m) => m[1])
    expect(order).toEqual([
      'region',
      'main_vpc_cidr_block',
      'public_a_cidr_block',
      'public_b_cidr_block',
    ])
  })

  it('defaults to us-east-1 and says so when the design has no region code', () => {
    const d = fixtureDesign()
    d.nodes = d.nodes
      .filter((n) => n.type !== 'region')
      .map((n) => ({ ...n, parentId: n.parentId === 'region-1' ? null : n.parentId }))
    const result = exportDesign(d, { mappers: fakeMappers })
    expect(fileOf(result, 'variables.tf')).toContain('default     = "us-east-1"')
    expect(result.diagnostics.map((x) => x.code)).toContain('region-defaulted')
  })

  it('keeps variables of different nodes apart even when their joined names look alike', () => {
    const d = fixtureDesign()
    d.nodes = [
      node('v1', 'vpc', 'region-1'),
      node('v2', 'vpc', 'region-1'),
      d.nodes.find((n) => n.id === 'region-1')!,
    ]
    d.nodes[0] = { ...d.nodes[0]!, name: 'web' }
    d.nodes[1] = { ...d.nodes[1]!, name: 'web_a' }
    const vpc: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [
        resource('aws_vpc', ctx.name(), {
          one: ctx.variable({
            name: ctx.node.id === 'v1' ? 'a_b' : 'b',
            type: 'string',
            default: ctx.node.id,
          }),
        }),
      ],
    }
    const result = exportDesign(d, { mappers: [...fakeMappers, vpc] })
    expect(result.ok).toBe(true)
    const names = [...fileOf(result, 'variables.tf').matchAll(/variable "(\w+)"/g)].map((m) => m[1])
    expect(names.sort()).toEqual(['region', 'web_a_b', 'web_a_b_2'])
  })

  it('refuses a default that does not fit the declared type', () => {
    const bad: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [
        resource('aws_vpc', ctx.name(), {
          cidr_block: ctx.variable({ name: 'cidr', type: 'number', default: 'ten' }),
        }),
      ],
    }
    const result = exportDesign(fixtureDesign(), {
      mappers: [bad, ...fakeMappers.filter((m) => m.componentId !== 'vpc')],
    })
    expect(result.ok).toBe(false)
    expect(result.diagnostics.map((x) => x.code)).toContain('variable-type')
  })
})

describe('REQ-010.6 nothing real in the export', () => {
  it('writes no credentials, backend, account id or profile, and a README that says it was never applied', () => {
    const result = exportDesign(fixtureDesign(), { mappers: fakeMappers })
    expect(result.ok).toBe(true)
    expect(scanForForbidden(result.files)).toEqual([])
    const all = result.files.map((f) => f.content).join('\n')
    expect(all).not.toMatch(/access_key|secret_key|backend|assume_role|profile|token|\b\d{12}\b/i)
    expect(fileOf(result, 'README.md')).toMatch(/never been applied/)
    expect(fileOf(result, 'providers.tf')).not.toMatch(/skip_|endpoint/)
  })

  it.each([
    ['access_key', { access_key: str('AKIAABCDEFGHIJKLMNOP') }],
    ['secret_key', { secret_key: str('abc') }],
    ['account id', { owner: str('123456789012') }],
    ['an ARN with an account id', { role: str('arn:aws:iam::123456789012:role/x') }],
    ['a literal password', { password: str('hunter2') }],
    ['a literal master_password', { master_password: str('hunter2') }],
    [
      'an ECR image URI with an account id',
      { image: str('123456789012.dkr.ecr.us-east-1.amazonaws.com/app:1') },
    ],
    ['an account id in a bucket name', { bucket: str('logs-123456789012') }],
  ])('refuses a mapper that leaks %s', (_label, attrs) => {
    const leaky: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [resource('aws_vpc', ctx.name(), attrs)],
    }
    const result = exportDesign(fixtureDesign(), { mappers: [...fakeMappers, leaky] })
    expect(result.ok).toBe(false)
    expect(result.files).toEqual([])
    expect(result.diagnostics.map((d) => d.code)).toContain('forbidden-content')
  })

  it('refuses a secret-looking variable that has a default (the default lands in variables.tf)', () => {
    const leaky: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [
        resource('aws_vpc', ctx.name(), {
          cidr_block: ctx.variable({ name: 'db_password', type: 'string', default: 'hunter2' }),
        }),
      ],
    }
    const result = exportDesign(fixtureDesign(), { mappers: [...fakeMappers, leaky] })
    expect(result.ok).toBe(false)
    expect(result.diagnostics.map((d) => d.code)).toContain('forbidden-content')
  })

  it('does not let a mapper emit terraform, provider or backend blocks', () => {
    const sneaky: TerraformMapper = {
      componentId: 'vpc',
      map: () => [
        {
          type: 'terraform',
          labels: [],
          body: { attributes: [], blocks: [nested('backend', {})] },
        },
        { type: 'provider', labels: ['aws'], body: { attributes: [], blocks: [] } },
      ],
    }
    const result = exportDesign(fixtureDesign(), { mappers: [...fakeMappers, sneaky] })
    expect(result.ok).toBe(false)
    expect(result.diagnostics.filter((d) => d.code === 'forbidden-block')).toHaveLength(2)
  })

  it('catches a backend block written as text', () => {
    const hits = scanForForbidden([
      { path: 'x.tf', content: 'terraform {\n  backend "s3" {}\n}\n' },
    ])
    expect(hits.map((h) => h.rule)).toContain('backend-block')
  })

  it('escapes hostile node names so they stay inert text', () => {
    const d = fixtureDesign()
    d.nodes = d.nodes.map((n) =>
      n.id === 'vpc-1' ? { ...n, name: 'x"} resource "aws_iam_user" "pwn" {\n${evil}' } : n,
    )
    const result = exportDesign(d, { mappers: fakeMappers })
    expect(result.ok).toBe(true)
    const main = fileOf(result, 'main.tf')
    // The hostile text survives only as comment and string content, never as a block.
    expect(
      main
        .split('\n')
        .filter((l) => l.startsWith('resource '))
        .map((l) => l.split(' ')[1]),
    ).toEqual(['"aws_vpc"', '"aws_subnet"', '"aws_subnet"'])
    expect(main).toContain('Name = "x\\"} resource \\"aws_iam_user\\" \\"pwn\\" {\\n$${evil}"')
  })
})

describe('REQ-010.2 mapper contract (framework)', () => {
  it('gives unique, valid resource names and keeps them stable', () => {
    const d = fixtureDesign()
    d.nodes = d.nodes.map((n) =>
      n.id === 'sn-a' || n.id === 'sn-b' ? { ...n, name: 'Public Subnet!' } : n,
    )
    d.nodes.push(node('sn-c', 'subnet', 'vpc-1'), node('sn-d', 'subnet', 'vpc-1'))
    d.nodes[d.nodes.length - 2] = { ...d.nodes[d.nodes.length - 2]!, name: '3 ünïcode' }
    d.nodes[d.nodes.length - 1] = { ...d.nodes[d.nodes.length - 1]!, name: '' }
    const result = exportDesign(d, { mappers: fakeMappers })
    expect(result.ok).toBe(true)
    const names = [...fileOf(result, 'main.tf').matchAll(/resource "aws_subnet" "(\w+)"/g)].map(
      (m) => m[1],
    )
    expect(new Set(names).size).toBe(names.length)
    expect(names.sort()).toEqual(
      ['public_subnet', 'public_subnet_2', 'r_3_unicode', 'subnet'].sort(),
    )
    for (const n of names) expect(n).toMatch(/^[a-z_][a-z0-9_]*$/)
    expect(exportDesign(d, { mappers: fakeMappers }).files).toEqual(result.files)
  })

  it('orders blocks so referenced resources come first, whatever the node order', () => {
    const main = fileOf(exportDesign(fixtureDesign(), { mappers: fakeMappers }), 'main.tf')
    const vpc = main.indexOf('resource "aws_vpc"')
    const first = main.indexOf('resource "aws_subnet" "public_b"')
    expect(vpc).toBeGreaterThan(-1)
    expect(vpc).toBeLessThan(first)
  })

  it('reports a component without a mapper and leaves it out', () => {
    const d = fixtureDesign()
    d.nodes.push(node('i-1', 'ec2', 'sn-a'))
    const result = exportDesign(d, { mappers: fakeMappers, rules: [] })
    expect(result.ok).toBe(true)
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'unmapped-component', severity: 'warning', nodeId: 'i-1' }),
    )
    expect(fileOf(result, 'main.tf')).not.toContain('i-1')
  })

  it('fails with a diagnostic, not an exception, when a mapper throws', () => {
    const boom: TerraformMapper = {
      componentId: 'vpc',
      map: () => {
        throw new Error('nope')
      },
    }
    const result = exportDesign(fixtureDesign(), { mappers: [...fakeMappers, boom] })
    expect(result.ok).toBe(false)
    expect(result.diagnostics[0]).toMatchObject({ code: 'mapper-failed', nodeId: 'vpc-1' })
  })

  it('fails when a reference points at a resource nobody produced', () => {
    const noVpc = fakeMappers.map((m) =>
      m.componentId === 'vpc' ? { componentId: 'vpc', map: () => [] } : m,
    )
    const result = exportDesign(fixtureDesign(), { mappers: noVpc })
    expect(result.ok).toBe(false)
    expect(result.diagnostics.filter((d) => d.code === 'unresolved-reference')).toHaveLength(2)
  })

  it('detects a dependency cycle and a duplicated address', () => {
    const a: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [resource('aws_vpc', ctx.name(), { x: ctx.ref('sn-a', 'aws_subnet') })],
    }
    const result = exportDesign(fixtureDesign(), {
      mappers: [a, ...fakeMappers.filter((m) => m.componentId !== 'vpc')],
    })
    // A cycle between nodes is reported but does not refuse: terraform validate has the last word.
    expect(result.ok).toBe(true)
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'dependency-cycle', severity: 'warning' }),
    )

    const twice: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [resource('aws_vpc', ctx.name()), resource('aws_vpc', ctx.name())],
    }
    const dup = exportDesign(fixtureDesign(), {
      mappers: [twice, ...fakeMappers.filter((m) => m.componentId !== 'vpc')],
    })
    expect(dup.diagnostics.map((d) => d.code)).toContain('duplicate-address')
  })

  it('lets a mapper emit several resources per node and reference its own', () => {
    const multi: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [
        resource('aws_vpc', ctx.name(), { cidr_block: str('10.0.0.0/16') }),
        resource('aws_internet_gateway', ctx.name(ctx.node.id, 'igw'), {
          vpc_id: ctx.ref(ctx.node.id, 'aws_vpc'),
          upstream: ctx.ref(ctx.node.id, 'aws_internet_gateway', 'id', 'igw'),
          fn: call('length', ref('var.region')),
        }),
      ],
    }
    const result = exportDesign(fixtureDesign(), {
      mappers: [multi, ...fakeMappers.filter((m) => m.componentId !== 'vpc')],
    })
    expect(result.ok).toBe(true)
    expect(fileOf(result, 'main.tf')).toContain('resource "aws_internet_gateway" "main_vpc_igw"')
    expect(fileOf(result, 'main.tf')).toContain('vpc_id   = aws_vpc.main_vpc.id')
  })

  it('moves output blocks from mappers to outputs.tf', () => {
    const withOutput: TerraformMapper = {
      componentId: 'vpc',
      map: (ctx) => [
        resource('aws_vpc', ctx.name(), {}),
        {
          type: 'output',
          labels: [`${ctx.name()}_id`],
          body: { attributes: [['value', ctx.ref(ctx.node.id, 'aws_vpc')]], blocks: [] },
        },
      ],
    }
    const result = exportDesign(fixtureDesign(), {
      mappers: [withOutput, ...fakeMappers.filter((m) => m.componentId !== 'vpc')],
    })
    expect(fileOf(result, 'outputs.tf')).toContain('output "main_vpc_id"')
    expect(fileOf(result, 'outputs.tf')).toContain('output "region"')
    expect(fileOf(result, 'main.tf')).not.toContain('output')
  })
})

describe('REQ-010.7 provenance (framework)', () => {
  it('records the node and the exact line range of every block it produced', () => {
    const result = exportDesign(fixtureDesign(), { mappers: fakeMappers })
    const main = fileOf(result, 'main.tf').split('\n')

    const subnetEntries = blocksForNode(result.sourceMap, 'sn-a')
    expect(subnetEntries.map((e) => [e.file, e.blockType, e.address]).sort()).toEqual([
      ['main.tf', 'resource', 'aws_subnet.public_a'],
      ['variables.tf', 'variable', 'var.public_a_cidr_block'],
    ])
    const entry = subnetEntries.find((e) => e.file === 'main.tf')!
    expect(main[entry.startLine - 1]).toBe('resource "aws_subnet" "public_a" {')
    expect(main[entry.endLine - 1]).toBe('}')
    expect(main[entry.startLine - 2]).toBe('# Public A (subnet)')

    // Every entry points at a block of the right kind in the real file text.
    for (const e of result.sourceMap) {
      const lines = fileOf(result, e.file).split('\n')
      expect(lines[e.startLine - 1]).toMatch(new RegExp(`^${e.blockType} `))
      expect(lines[e.endLine - 1]).toBe('}')
    }
  })

  it('ties the region node to the provider block and variable, and answers a line lookup', () => {
    const result = exportDesign(fixtureDesign(), { mappers: fakeMappers })
    expect(
      blocksForNode(result.sourceMap, 'region-1')
        .map((e) => e.address)
        .sort(),
    ).toEqual(['output.region', 'provider.aws', 'var.region'])
    const vpc = blocksForNode(result.sourceMap, 'vpc-1').find((e) => e.blockType === 'resource')!
    expect(
      nodesAtLine(result.sourceMap, 'main.tf', vpc.startLine + 1).map((e) => e.nodeId),
    ).toEqual(['vpc-1'])
    expect(nodesAtLine(result.sourceMap, 'main.tf', 9999)).toEqual([])
  })

  it('keeps an edge id when a mapper sets it', () => {
    const d = fixtureDesign()
    d.edges.push({ id: 'e1', source: 'sn-a', target: 'sn-b', type: 'traffic', config: {} })
    const withEdge: TerraformMapper = {
      componentId: 'subnet',
      map: (ctx) => [
        ...(fakeMappers.find((m) => m.componentId === 'subnet') as TerraformMapper).map(ctx),
        ...(ctx.node.id === 'sn-a'
          ? [{ ...resource('aws_x', 'link'), edgeId: 'e1', nodeIds: ['sn-a', 'sn-b'] }]
          : []),
      ],
    }
    const result = exportDesign(d, {
      mappers: [withEdge, ...fakeMappers.filter((m) => m.componentId !== 'subnet')],
    })
    const link = result.sourceMap.filter((e) => e.address === 'aws_x.link')
    expect(link.map((e) => [e.nodeId, e.edgeId])).toEqual([
      ['sn-a', 'e1'],
      ['sn-b', 'e1'],
    ])
  })
})

describe('download helper', () => {
  it('hands the zip to downloadBlob, or returns the refusal without downloading', async () => {
    const io = await import('../../files/io')
    const spy = vi.spyOn(io, 'downloadBlob').mockImplementation(() => {})
    const { downloadTerraformZip } = await import('../export')
    const ok = await downloadTerraformZip(fixtureDesign(), { mappers: fakeMappers })
    expect(ok.ok).toBe(true)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0]?.[0]).toBe('fixture-network-terraform.zip')

    spy.mockClear()
    const bad = sampleDesign()
    bad.nodes[3] = { ...bad.nodes[3]!, parentId: 'v' }
    const refused = await downloadTerraformZip(bad, { mappers: fakeMappers })
    expect(refused.ok).toBe(false)
    expect(refused.violations).toHaveLength(1)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('terraform fmt on a full export', () => {
  it.skipIf(!terraformAvailable)('every .tf file passes `terraform fmt -check`', () => {
    const result = exportDesign(fixtureDesign(), { mappers: fakeMappers })
    const dir = mkdtempSync(join(tmpdir(), 'tf-export-'))
    try {
      for (const f of result.files) {
        const target = join(dir, f.path)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, f.content)
      }
      const run = spawnSync('terraform', ['fmt', '-check', '-no-color', dir], {
        encoding: 'utf8',
        windowsHide: true,
      })
      expect({ status: run.status, out: run.stdout, err: run.stderr }).toEqual({
        status: 0,
        out: '',
        err: '',
      })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
