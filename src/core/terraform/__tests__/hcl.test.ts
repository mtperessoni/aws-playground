// @vitest-environment node
// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the HCL interpolation text is what these tests escape.
import { describe, expect, it } from 'vitest'
import {
  bool,
  call,
  dataSource,
  escapeString,
  fromJson,
  heredoc,
  list,
  nested,
  num,
  obj,
  outputBlock,
  printBlock,
  printExpr,
  printFile,
  ref,
  resource,
  str,
  tpl,
  typeExpr,
  variableBlock,
} from '../hcl'

import { terraformAvailable, terraformFmt } from './tfFmt'

describe('HCL escaping', () => {
  it('escapes quotes, backslashes, newlines and control characters', () => {
    expect(escapeString('a"b\\c\nd\te\r')).toBe('a\\"b\\\\c\\nd\\te\\r')
    expect(escapeString('\u0001')).toBe('\\u0001')
  })

  it('escapes interpolation and directive sequences so text can never run as an expression', () => {
    expect(escapeString('${var.secret}')).toBe('$${var.secret}')
    expect(escapeString('%{ if x }')).toBe('%%{ if x }')
    expect(escapeString('cost $5 and 100%')).toBe('cost $5 and 100%')
    expect(printExpr(str('x ${evil}'))).toBe('"x $${evil}"')
  })

  it('rejects invalid identifiers and references instead of printing them', () => {
    expect(() => resource('aws_vpc', 'bad name')).toThrow()
    expect(() => resource('aws vpc', 'ok')).toThrow()
    expect(() => ref('aws_vpc.main; rm -rf')).toThrow()
    expect(() => ref('var.a}${b')).toThrow()
    expect(() => num(Number.NaN)).toThrow()
    expect(() => typeExpr('string) } resource "x')).toThrow()
    expect(() => call('bad fn')).toThrow()
    expect(() => resource('aws_x', 'a', { 'not an attribute': str('x') })).toThrow()
    // A hand-built node cannot bypass the checks either.
    expect(() => printExpr({ kind: 'ref', path: 'a}\nresource "x" "y" {' })).toThrow()
    expect(() => printExpr({ kind: 'call', fn: 'x(', args: [] })).toThrow()
  })

  it('refuses a call with two multi-line arguments, which fmt would re-indent', () => {
    const a = obj({ a: num(1) })
    expect(() => printExpr(call('merge', a, a))).toThrow(/at most one multi-line/)
    expect(printExpr(call('merge', ref('var.tags'), a))).toBe('merge(var.tags, {\n  a = 1\n})')
  })

  it('normalises exotic line separators in heredocs and comments', () => {
    const text = printFile([
      { ...resource('aws_x', 'a', { p: heredoc('one\u2028two\rthree') }), comment: 'x\u2028y' },
    ]).text
    expect(text).toBe('# x\n# y\nresource "aws_x" "a" {\n  p = <<EOT\none\ntwo\nthree\nEOT\n}\n')
  })
})

describe('HCL printing', () => {
  it('prints a resource with aligned one-line attributes and nested blocks', () => {
    const block = resource(
      'aws_security_group',
      'web',
      {
        name: str('web'),
        description: str('Web tier'),
        vpc_id: ref('aws_vpc.main.id'),
        tags: obj({ Name: str('web'), 'cost-center': str('x') }),
        revoke_rules_on_delete: bool(false),
      },
      [nested('ingress', { from_port: num(443), to_port: num(443), protocol: str('tcp') })],
    )
    expect(printBlock(block)).toBe(`resource "aws_security_group" "web" {
  name        = "web"
  description = "Web tier"
  vpc_id      = aws_vpc.main.id
  tags = {
    Name          = "web"
    "cost-center" = "x"
  }
  revoke_rules_on_delete = false

  ingress {
    from_port = 443
    to_port   = 443
    protocol  = "tcp"
  }
}`)
  })

  it('skips undefined attributes and prints empty blocks compactly', () => {
    expect(
      printBlock(resource('aws_x', 'a', { a: str('1'), b: undefined, c: list(), d: obj({}) })),
    ).toBe(`resource "aws_x" "a" {
  a = "1"
  c = []
  d = {}
}`)
    expect(printBlock(resource('aws_x', 'empty'))).toBe('resource "aws_x" "empty" {}')
  })

  it('prints lists inline when short and one item per line otherwise', () => {
    expect(printExpr(list(str('a'), str('b')))).toBe('["a", "b"]')
    expect(printExpr(list(ref('aws_subnet.a.id'), ref('aws_subnet.b.id')))).toBe(
      '[aws_subnet.a.id, aws_subnet.b.id]',
    )
    expect(printExpr(list(obj({ a: num(1) }), obj({ a: num(2) })))).toBe(
      '[\n  {\n    a = 1\n  },\n  {\n    a = 2\n  },\n]',
    )
  })

  it('prints templates, calls and references', () => {
    expect(printExpr(tpl(ref('var.name'), '-web'))).toBe('"${var.name}-web"')
    expect(printExpr(tpl('literal ${x}', ref('var.a')))).toBe('"literal $${x}${var.a}"')
    expect(printExpr(call('cidrsubnet', ref('var.cidr'), num(8), num(1)))).toBe(
      'cidrsubnet(var.cidr, 8, 1)',
    )
    expect(printExpr(call('jsonencode', obj({ Version: str('2012-10-17') })))).toBe(
      'jsonencode({\n  Version = "2012-10-17"\n})',
    )
    expect(printExpr(ref('aws_subnet.private[0].id'))).toBe('aws_subnet.private[0].id')
  })

  it('prints heredocs with escaped interpolation and a tag that cannot be hit by the text', () => {
    const out = printBlock(
      resource('aws_x', 'a', {
        policy: heredoc('line ${one}\nEOT\nlast\n'),
        after: str('x'),
      }),
    )
    expect(out).toBe(`resource "aws_x" "a" {
  policy = <<EOT_
line $\${one}
EOT
last
EOT_
  after  = "x"
}`)
    expect(() => printExpr(list(heredoc('a')))).toThrow(/heredoc/)
  })

  it('converts JSON with sorted keys, so output does not depend on insertion order', () => {
    const a = printExpr(fromJson({ b: 1, a: [true, null, 'x'], c: { z: 1, y: 2 } }))
    const b = printExpr(fromJson({ c: { y: 2, z: 1 }, a: [true, null, 'x'], b: 1 }))
    expect(a).toBe(b)
    expect(a.indexOf('a ')).toBeLessThan(a.indexOf('b '))
  })

  it('prints variables, outputs and data sources', () => {
    expect(
      printBlock(
        variableBlock('region', {
          type: typeExpr('string'),
          description: 'Region',
          default: str('us-east-1'),
        }),
      ),
    ).toBe(`variable "region" {
  type        = string
  description = "Region"
  default     = "us-east-1"
}`)
    expect(
      printBlock(outputBlock('vpc_id', ref('aws_vpc.main.id'), 'VPC id')),
    ).toBe(`output "vpc_id" {
  description = "VPC id"
  value       = aws_vpc.main.id
}`)
    expect(printBlock(dataSource('aws_ami', 'al2023', { most_recent: bool(true) }))).toContain(
      'data "aws_ami" "al2023"',
    )
  })

  it('is deterministic', () => {
    const make = () =>
      printFile([resource('aws_x', 'a', { b: str('1'), a: str('2') }), resource('aws_x', 'b')]).text
    expect(make()).toBe(make())
  })
})

describe('REQ-010.7 line ranges', () => {
  it('reports where each block landed, excluding its comment', () => {
    const a = { ...resource('aws_x', 'a', { k: str('v') }), comment: 'First one' }
    const b = resource('aws_x', 'b', { k: str('v'), t: obj({ x: num(1) }) })
    const { text, ranges } = printFile([a, b])
    const lines = text.split('\n')
    expect(lines[0]).toBe('# First one')
    expect(ranges[0]).toEqual({ index: 0, startLine: 2, endLine: 4 })
    expect(lines[(ranges[0]?.startLine ?? 0) - 1]).toBe('resource "aws_x" "a" {')
    expect(lines[(ranges[1]?.endLine ?? 0) - 1]).toBe('}')
    expect(lines[(ranges[1]?.startLine ?? 0) - 1]).toBe('resource "aws_x" "b" {')
    expect(text.endsWith('}\n')).toBe(true)
  })

  it('keeps comments on one line', () => {
    const { text } = printFile([
      { ...resource('aws_x', 'a'), comment: 'a\nresource "evil" "x" {}' },
    ])
    expect(text.split('\n').filter((l) => !l.startsWith('#') && l.includes('evil'))).toEqual([])
  })
})

describe('terraform fmt compatibility', () => {
  it.skipIf(!terraformAvailable)('printed output passes `terraform fmt -check`', () => {
    const blocks = [
      {
        ...variableBlock('region', {
          type: typeExpr('string'),
          description: 'Region',
          default: str('us-east-1'),
        }),
        comment: 'Variables',
      },
      variableBlock('tags', {
        type: typeExpr('map(string)'),
        default: fromJson({ a: 'b', cc: 'd' }),
      }),
      resource(
        'aws_security_group',
        'web',
        {
          name: str('web ${not} %{interpolated} "quoted" \\ back'),
          description: tpl('Rules for ', ref('var.region')),
          vpc_id: ref('aws_vpc.main.id'),
          cidrs: list(str('10.0.0.0/16'), str('10.1.0.0/16')),
          many: list(...Array.from({ length: 8 }, (_, i) => str(`10.${i}.0.0/16`))),
          tags: obj({
            Name: str('web'),
            'cost-center': str('x'),
            nested: obj({ a: num(1), bbb: num(2) }),
          }),
          policy: call(
            'jsonencode',
            obj({ Version: str('2012-10-17'), items: list(obj({ a: num(1) })) }),
          ),
          doc: heredoc('hello ${x}\nworld\n'),
          enabled: bool(true),
          count: num(2),
          nothing: obj({}),
        },
        [
          nested('ingress', { from_port: num(443), to_port: num(443), protocol: str('tcp') }, [
            nested('inner', { a: num(1) }),
          ]),
          nested('egress', { protocol: str('-1') }),
        ],
      ),
      resource('aws_x', 'empty'),
      outputBlock('id', ref('aws_security_group.web.id')),
    ]
    const text = printFile(blocks).text
    expect(terraformFmt(text)).toBe(text)
  })
})
