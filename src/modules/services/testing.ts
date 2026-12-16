/**
 * Test support for the services module (not discovered by bootstrap: the file name is not a
 * convention). Registers stand-in containers for the network module's components and stubs its
 * network facts, so these tests do not depend on the network module being merged.
 */
import { z } from 'zod'
import { getComponent, registerComponents } from '@/core/catalog/registry'
import type { ComponentDefinition } from '@/core/catalog/types'
import { type DesignBuilder, designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { registerNetworkFacts } from '@/core/reachability'
import { evaluateDesign } from '@/core/rules/engine'
import type { Finding, Rule } from '@/core/rules/types'

const STAND_IN_IDS = [
  'region',
  'az',
  'vpc',
  'subnet',
  'internet-gateway',
  'nat-gateway',
  'security-group',
  'vpc-endpoint',
]
const CONTAINERS = new Set(['region', 'az', 'vpc', 'subnet'])

/** Register minimal definitions for the network components that are not registered yet. */
export function registerStandIns(): void {
  const defs: ComponentDefinition[] = STAND_IN_IDS.filter((id) => !getComponent(id)).map((id) => ({
    id,
    category: 'network',
    label: id,
    aliases: [],
    summary: `stand-in for ${id}`,
    icon: id,
    container: CONTAINERS.has(id),
    defaultSize: { width: 240, height: 160 },
    defaultConfig: {},
    configSchema: z.looseObject({}) as unknown as ComponentDefinition['configSchema'],
    settings: [],
  }))
  registerComponents(defs)
}

/**
 * Network facts used by these tests:
 *  - a subnet is public when its config says `public: true`;
 *  - a private source reaches a regional service only when the design has a NAT gateway or a VPC
 *    endpoint whose `service` is the callee's component id.
 */
export function stubNetworkFacts(): void {
  registerNetworkFacts({
    isPublicSubnet: (design, id) => design.nodes.find((n) => n.id === id)?.config.public === true,
    canReach: (design, from, to) => {
      const callee = design.nodes.find((n) => n.id === to)
      const ok = design.nodes.some(
        (n) =>
          n.type === 'nat-gateway' ||
          (n.type === 'vpc-endpoint' && n.config.service === callee?.type),
      )
      const hops = [
        { nodeId: from, ok: true },
        {
          nodeId: to,
          ok,
          note: {
            key: 'stub.route',
            fallback: 'route table: no route to a NAT gateway or an endpoint',
          },
        },
      ]
      return { reachable: ok, hops, blockedAt: ok ? undefined : hops[1] }
    },
  })
}

export interface Scene {
  b: DesignBuilder
  region: string
  vpc: string
  azA: string
  azB: string
  subA: string
  subB: string
}

export interface SceneOptions {
  publicA?: boolean
  publicB?: boolean
  /** Add an internet-gateway node inside the VPC. */
  igw?: boolean
  cidrA?: string
  cidrB?: string
  /** Leave the VPC with no subnets. */
  noSubnets?: boolean
}

/** Region > VPC > two AZs > one subnet each, with fixed ids. */
export function scene(opts: SceneOptions = {}): Scene {
  const b = designBuilder('test')
  const region = b.node('region', { id: 'region', name: 'us-east-1' })
  const vpc = b.node('vpc', {
    id: 'vpc',
    parent: region,
    name: 'vpc',
    config: { cidr: '10.0.0.0/16' },
  })
  const azA = b.node('az', { id: 'azA', parent: vpc, name: 'us-east-1a' })
  const azB = b.node('az', { id: 'azB', parent: vpc, name: 'us-east-1b' })
  const subA = opts.noSubnets
    ? 'subA'
    : b.node('subnet', {
        id: 'subA',
        parent: azA,
        name: 'subnet-a',
        config: { cidr: opts.cidrA ?? '10.0.1.0/24', public: opts.publicA ?? false },
      })
  const subB = opts.noSubnets
    ? 'subB'
    : b.node('subnet', {
        id: 'subB',
        parent: azB,
        name: 'subnet-b',
        config: { cidr: opts.cidrB ?? '10.0.2.0/24', public: opts.publicB ?? false },
      })
  if (opts.igw) b.node('internet-gateway', { id: 'igw', parent: vpc, name: 'igw' })
  return { b, region, vpc, azA, azB, subA, subB }
}

/** Findings of one rule over a design. */
export function run(design: Design, rule: Rule): Finding[] {
  return evaluateDesign(design, [rule])
}

export function blocks(findings: Finding[]): Finding[] {
  return findings.filter((f) => f.severity === 'block')
}

export function warns(findings: Finding[]): Finding[] {
  return findings.filter((f) => f.severity === 'warn')
}
