import { clearComponents, registerComponents } from '@/core/catalog/registry'
import { designBuilder } from '@/core/design/builder'
import type { Design, DesignEdge, DesignNode } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { registerNetworkFacts } from '@/core/reachability'
import { evaluateDesign } from '@/core/rules/engine'
import { clearRules, registerRules } from '@/core/rules/registry'
import components from './components'
import { LOCAL } from './config'
import { EDGE_TYPE } from './model'
import reachability from './reachability'
import rules from './rules'

/** Registers this module's own components, rules and reachability (tests do not depend on other modules). */
export function registerNetwork(): void {
  clearComponents()
  clearRules()
  registerComponents(components)
  registerRules(rules)
  registerNetworkFacts(reachability)
}

/**
 * A complete, valid web network used as the starting point of most tests:
 *
 *   region > vpc 10.0.0.0/16 > az-a > pub-a 10.0.1.0/24 (alb, nat-a) and priv-a 10.0.2.0/24 (web)
 *   igw; rt-public (0.0.0.0/0 -> igw) on pub-a; rt-private (0.0.0.0/0 -> nat-a) on priv-a
 *   sg-alb (443 from anywhere) on alb; sg-app (443 from sg-alb) on web
 *
 * It has no findings. `web` can reach the internet through the NAT gateway; the internet can reach `alb`.
 */
export function baseNetwork(): Design {
  const b = designBuilder('Base network')
  const region = b.node('region', { id: 'region', name: 'us-east-1' })
  const vpc = b.node('vpc', {
    id: 'vpc',
    parent: region,
    name: 'app-vpc',
    config: { cidr: '10.0.0.0/16' },
  })
  const az = b.node('az', { id: 'az-a', parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const pubA = b.node('subnet', {
    id: 'pub-a',
    parent: az,
    name: 'public-a',
    config: { cidr: '10.0.1.0/24', autoAssignPublicIp: true },
  })
  const privA = b.node('subnet', {
    id: 'priv-a',
    parent: az,
    name: 'private-a',
    config: { cidr: '10.0.2.0/24' },
  })
  const igw = b.node('internet-gateway', { id: 'igw', parent: vpc, name: 'igw' })
  const nat = b.node('nat-gateway', {
    id: 'nat-a',
    parent: pubA,
    name: 'nat-a',
    config: { mode: 'zonal', elasticIp: true },
  })
  const rtPublic = b.node('route-table', {
    id: 'rt-public',
    parent: vpc,
    name: 'public-routes',
    config: {
      main: false,
      routes: [
        { destination: LOCAL, target: LOCAL },
        { destination: '0.0.0.0/0', target: igw },
      ],
    },
  })
  const rtPrivate = b.node('route-table', {
    id: 'rt-private',
    parent: vpc,
    name: 'private-routes',
    config: {
      main: false,
      routes: [
        { destination: LOCAL, target: LOCAL },
        { destination: '0.0.0.0/0', target: nat },
      ],
    },
  })
  const sgAlb = b.node('security-group', {
    id: 'sg-alb',
    parent: vpc,
    name: 'alb-sg',
    config: { inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '0.0.0.0/0' }] },
  })
  const sgApp = b.node('security-group', {
    id: 'sg-app',
    parent: vpc,
    name: 'app-sg',
    config: { inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, securityGroupId: sgAlb }] },
  })
  const alb = b.node('alb', { id: 'alb', parent: pubA, name: 'alb' })
  const web = b.node('ec2', { id: 'web', parent: privA, name: 'web' })
  b.edge(pubA, rtPublic, { id: 'e-pub', type: EDGE_TYPE.association })
  b.edge(privA, rtPrivate, { id: 'e-priv', type: EDGE_TYPE.association })
  b.edge(alb, sgAlb, { id: 'e-alb-sg', type: EDGE_TYPE.securityGroup })
  b.edge(web, sgApp, { id: 'e-web-sg', type: EDGE_TYPE.securityGroup })
  b.node('clients', { id: 'clients', parent: undefined, name: 'users' })
  b.node('s3', { id: 's3', parent: region, name: 'bucket' })
  return b.build()
}

/** Edit a copy of a design in place: `edit(design)` may mutate nodes, edges and configs freely. */
export function edit(design: Design, fn: (d: Design) => void): Design {
  const copy = structuredClone(design)
  fn(copy)
  return copy
}

export function node(d: Design, id: string): DesignNode {
  const n = d.nodes.find((x) => x.id === id)
  if (!n) throw new Error(`no node ${id}`)
  return n
}

export function setConfig(d: Design, id: string, patch: JsonObject): void {
  node(d, id).config = { ...node(d, id).config, ...patch }
}

export function addNode(
  d: Design,
  id: string,
  type: string,
  parentId: string | null,
  config: JsonObject = {},
  name = id,
): DesignNode {
  const n: DesignNode = { id, type, parentId, position: { x: 0, y: 0 }, name, config }
  d.nodes.push(n)
  return n
}

export function addEdge(
  d: Design,
  id: string,
  source: string,
  target: string,
  type: string = EDGE_TYPE.association,
): DesignEdge {
  const e: DesignEdge = { id, source, target, type, config: {} }
  d.edges.push(e)
  return e
}

export function removeNode(d: Design, id: string): void {
  d.nodes = d.nodes.filter((n) => n.id !== id)
  d.edges = d.edges.filter((e) => e.source !== id && e.target !== id)
}

/** Rule ids that fire on a design. */
export function fired(d: Design): string[] {
  return evaluateDesign(d).map((f) => f.ruleId)
}
