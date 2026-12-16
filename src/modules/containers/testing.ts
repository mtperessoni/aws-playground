/**
 * Test support for the containers module (not discovered by bootstrap: the file name is not a
 * convention). The tests run on the real network and services modules through `core/bootstrap`,
 * so public and private subnets come from real route tables.
 */
import { type DesignBuilder, designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { evaluateDesign } from '@/core/rules/engine'
import type { Finding, Rule } from '@/core/rules/types'
import { EDGE_TYPE } from '@/modules/network/model'

export interface Scene {
  b: DesignBuilder
  region: string
  vpc: string
  azA: string
  azB: string
  /** Private subnets (no route to the internet gateway). */
  privA: string
  privB: string
  /** Public subnets (route 0.0.0.0/0 to the internet gateway). */
  pubA: string
  pubB: string
  igw: string
}

export interface SceneOptions {
  /** CIDRs of the two private subnets. */
  cidrA?: string
  cidrB?: string
  /** Put both private subnets in the first AZ. */
  oneAz?: boolean
  vpcConfig?: JsonObject
  /** Skip the public subnets and the internet gateway. */
  noPublic?: boolean
  /** Skip the private subnets. */
  noPrivate?: boolean
  /** Config of the public subnets (for example `autoAssignPublicIp`). */
  publicConfig?: JsonObject
}

/** Region > VPC > two AZs, each with a private and a public subnet, and an internet gateway. */
export function scene(opts: SceneOptions = {}): Scene {
  const b = designBuilder('test')
  const region = b.node('region', { id: 'region', name: 'us-east-1' })
  const vpc = b.node('vpc', {
    id: 'vpc',
    parent: region,
    name: 'app-vpc',
    config: { cidr: '10.0.0.0/16', ...(opts.vpcConfig ?? {}) },
  })
  const azA = b.node('az', { id: 'azA', parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const azB = b.node('az', { id: 'azB', parent: vpc, name: 'us-east-1b', config: { zone: 'b' } })
  const privA = opts.noPrivate
    ? 'privA'
    : b.node('subnet', {
        id: 'privA',
        parent: azA,
        name: 'private-a',
        config: { cidr: opts.cidrA ?? '10.0.1.0/24' },
      })
  const privB = opts.noPrivate
    ? 'privB'
    : b.node('subnet', {
        id: 'privB',
        parent: opts.oneAz ? azA : azB,
        name: 'private-b',
        config: { cidr: opts.cidrB ?? '10.0.2.0/24' },
      })
  let pubA = 'pubA'
  let pubB = 'pubB'
  let igw = 'igw'
  if (!opts.noPublic) {
    igw = b.node('internet-gateway', { id: 'igw', parent: vpc, name: 'igw' })
    pubA = b.node('subnet', {
      id: 'pubA',
      parent: azA,
      name: 'public-a',
      config: { cidr: '10.0.101.0/24', ...(opts.publicConfig ?? {}) },
    })
    pubB = b.node('subnet', {
      id: 'pubB',
      parent: azB,
      name: 'public-b',
      config: { cidr: '10.0.102.0/24', ...(opts.publicConfig ?? {}) },
    })
    const rt = b.node('route-table', {
      id: 'rt-public',
      parent: vpc,
      name: 'public-routes',
      config: {
        main: false,
        routes: [
          { destination: 'local', target: 'local' },
          { destination: '0.0.0.0/0', target: igw },
        ],
      },
    })
    b.edge(pubA, rt, { type: EDGE_TYPE.association })
    b.edge(pubB, rt, { type: EDGE_TYPE.association })
  }
  return { b, region, vpc, azA, azB, privA, privB, pubA, pubB, igw }
}

/** Findings of one rule, or of a list of rules, over a design. */
export function run(design: Design, rule: Rule | Rule[]): Finding[] {
  return evaluateDesign(design, Array.isArray(rule) ? rule : [rule])
}

export function blocks(findings: Finding[]): Finding[] {
  return findings.filter((f) => f.severity === 'block')
}

export function warns(findings: Finding[]): Finding[] {
  return findings.filter((f) => f.severity === 'warn')
}

/** Rule ids that fire on a design, over every registered rule. */
export function fired(design: Design): string[] {
  return [...new Set(evaluateDesign(design).map((f) => f.ruleId))]
}
