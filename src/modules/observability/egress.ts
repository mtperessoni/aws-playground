import type { DesignIndex } from '@/core/design/design'
import { indexDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import { explain } from '@/core/i18n'
import { canReach, type Hop } from '@/core/reachability'
import type { AgentId, AgentMode, HostKind, Signal } from './ids'
import {
  CLOUDWATCH_ENDPOINT_DOC,
  DEFAULT_SITE,
  ENDPOINT_FOR_SIGNAL,
  privateLinkAvailability,
  privateLinkDoc,
  type Vendor,
} from './privateLink'
import { signalsFor } from './signals'
import {
  agentNodes,
  attachmentsOf,
  backendsOf,
  effectiveMode,
  nameOf,
  regionCodeOf,
  str,
  vpcOfNode,
} from './topology'

/**
 * REQ-009.3: can the agent's host get its telemetry out? The analysis names the hop that is
 * missing instead of saying "no connectivity", so the learner knows what to add:
 *  - to a vendor over the internet: the route to a NAT or internet gateway (`canReach`);
 *  - to a vendor over PrivateLink: the vendor offers it for the site, the endpoint service is in
 *    (or reachable from) the VPC's Region, and the VPC has the interface endpoint;
 *  - to AWS (CloudWatch agent, ADOT to CloudWatch and X-Ray, Fluent Bit to CloudWatch Logs): the
 *    internet path, or one interface endpoint per signal (`monitoring` and `logs` for CloudWatch).
 */

export type EgressProblemKind =
  'internet' | 'privatelink-site' | 'privatelink-region' | 'privatelink-endpoint' | 'aws-endpoints'

export interface EgressProblem {
  kind: EgressProblemKind
  /** Vendor whose PrivateLink the problem is about (`privatelink-*` kinds). */
  vendor?: Vendor
  /** Nodes the finding is about: the agent, its host, and the node that blocks when there is one. */
  nodeIds: string[]
  /** The hop that is missing, in learner words. */
  missingHop: string
  /** Why it is needed. */
  why: string
  docUrl: string
}

export type EgressPath = 'internet' | 'private-link' | 'aws-endpoints' | 'none'

export interface EgressResult {
  agentId: string
  agentType: AgentId
  hostId: string
  hostKind: HostKind
  mode: AgentMode | undefined
  /** What the telemetry is sent to, for the lesson text and the telemetry flow: `Datadog`, `CloudWatch`... */
  destination: string
  /** The backend node the agent is wired to, when it is. */
  backendId?: string
  /** The path that works, or `none` when it has problems. */
  path: EgressPath
  /** The NAT gateway the traffic goes through (the sim adds telemetry bytes to its processed data). */
  natGatewayId?: string
  problems: EgressProblem[]
}

const ENDPOINT_LABEL: Record<string, string> = {
  monitoring: 'Amazon CloudWatch (monitoring)',
  logs: 'CloudWatch Logs (logs)',
  xray: 'AWS X-Ray (xray)',
}

const VENDOR_NAME: Record<Vendor, string> = { datadog: 'Datadog', newrelic: 'New Relic' }

const NAT_DOC = 'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html'

type Plan =
  | { kind: 'vendor'; vendor?: Vendor; site: string; connectivity: 'internet' | 'private-link' }
  | { kind: 'aws'; services: string[]; connectivity: 'internet' | 'private-link' }

/** Where an agent ships, from its id, mode and settings. */
function planOf(
  agent: DesignNode,
  mode: AgentMode | undefined,
  backend: DesignNode | undefined,
): Plan {
  const connectivity =
    str(agent.config, 'connectivity') === 'private-link' ? 'private-link' : 'internet'
  const vendorFromBackend = (): { vendor?: Vendor; site: string } => {
    const v = backend ? str(backend.config, 'vendor') : ''
    const vendor = v === 'datadog' || v === 'newrelic' ? v : undefined
    const site = (backend && str(backend.config, 'site')) || (vendor ? DEFAULT_SITE[vendor] : '')
    return { vendor, site }
  }
  switch (agent.type) {
    case 'agent-datadog':
    case 'agent-newrelic': {
      const vendor: Vendor = agent.type === 'agent-datadog' ? 'datadog' : 'newrelic'
      const site =
        (backend && str(backend.config, 'site')) ||
        str(agent.config, 'site') ||
        DEFAULT_SITE[vendor]
      return { kind: 'vendor', vendor, site, connectivity }
    }
    case 'agent-cloudwatch':
      return {
        kind: 'aws',
        services: mode === 'lambda-extension' ? ['logs'] : ['monitoring', 'logs'],
        connectivity,
      }
    case 'agent-otel': {
      if (str(agent.config, 'exporter') === 'aws') {
        const primary =
          (mode && signalsFor('agent-otel', mode)?.primary) || (['metrics', 'traces'] as Signal[])
        return { kind: 'aws', services: primary.map((s) => ENDPOINT_FOR_SIGNAL[s]), connectivity }
      }
      return { kind: 'vendor', ...vendorFromBackend(), connectivity }
    }
    default: {
      // agent-fluent-bit
      if (str(agent.config, 'output') === 'backend')
        return { kind: 'vendor', ...vendorFromBackend(), connectivity }
      return { kind: 'aws', services: ['logs'], connectivity }
    }
  }
}

function destinationLabel(plan: Plan, backend: DesignNode | undefined): string {
  if (plan.kind === 'aws') return 'CloudWatch'
  if (backend) return nameOf(backend)
  return plan.vendor ? VENDOR_NAME[plan.vendor] : 'the vendor backend'
}

const hopText = (hop: Hop | undefined): string =>
  hop?.note ? explain(hop.note) : 'there is no path out of the VPC'

const natIn = (index: DesignIndex, hops: Hop[]): string | undefined =>
  hops.find((h) => h.via?.kind === 'gateway' && index.node(h.via.id)?.type === 'nat-gateway')?.via
    ?.id

/** Interface endpoints of the host's VPC for a service, with private DNS on so the usual name resolves to them. */
function interfaceEndpoints(
  index: DesignIndex,
  vpcId: string,
  matches: (service: string) => boolean,
): DesignNode[] {
  return index.nodesOfType('vpc-endpoint').filter((e) => {
    if (str(e.config, 'type') !== 'interface') return false
    if (vpcOfNode(index, e.id)?.id !== vpcId) return false
    const service = str(e.config, 'service').replace(/^com\.amazonaws\.[a-z0-9-]+\./, '')
    return matches(service)
  })
}

function analyzeOne(
  design: Design,
  index: DesignIndex,
  agent: DesignNode & { type: AgentId },
  hostId: string,
  hostKind: HostKind,
): EgressResult {
  const host = index.node(hostId) as DesignNode
  const mode = effectiveMode(agent, hostKind)
  const backend = backendsOf(index, agent)[0]
  const plan = planOf(agent, mode, backend)
  const base: EgressResult = {
    agentId: agent.id,
    agentType: agent.type,
    hostId,
    hostKind,
    mode,
    destination: destinationLabel(plan, backend),
    backendId: backend?.id,
    path: 'none',
    problems: [],
  }
  const nodeIds = [agent.id, hostId]
  const vpc = vpcOfNode(index, hostId)
  const target = backend?.id ?? 'internet'
  const internet = canReach(design, hostId, target)
  const region = regionCodeOf(index, hostId)

  if (plan.kind === 'vendor') {
    if (plan.connectivity === 'internet' || !plan.vendor) {
      if (plan.connectivity === 'private-link' && !plan.vendor) {
        base.problems.push({
          kind: 'privatelink-site',
          nodeIds,
          missingHop: 'a backend that offers PrivateLink (only New Relic and Datadog do here)',
          why: 'PrivateLink needs the vendor to publish an endpoint service. A generic OTLP backend has none to connect to.',
          docUrl: 'https://docs.aws.amazon.com/vpc/latest/privatelink/concepts.html',
        })
        return base
      }
      if (internet.reachable)
        return { ...base, path: 'internet', natGatewayId: natIn(index, internet.hops) }
      base.problems.push({
        kind: 'internet',
        nodeIds: withBlocker(nodeIds, internet.blockedAt),
        missingHop: hopText(internet.blockedAt),
        why: `${nameOf(agent)} sends to ${base.destination} over the internet, so ${nameOf(host)} needs a route out: a NAT gateway for a private subnet, or an internet gateway with a public address.`,
        docUrl: NAT_DOC,
      })
      return base
    }

    // Vendor PrivateLink.
    const vendor = plan.vendor
    const availability = privateLinkAvailability(vendor, plan.site, region)
    const doc = privateLinkDoc(vendor)
    if (!availability.siteSupported) {
      base.problems.push({
        kind: 'privatelink-site',
        vendor,
        nodeIds,
        missingHop: `${VENDOR_NAME[vendor]} offers no PrivateLink endpoint service for site ${availability.siteLabel}`,
        why: `${VENDOR_NAME[vendor]} publishes PrivateLink only for some sites, so ${nameOf(agent)} has to use the internet for this one.`,
        docUrl: doc,
      })
      return base
    }
    if (!availability.regionSupported) {
      base.problems.push({
        kind: 'privatelink-region',
        vendor,
        nodeIds,
        missingHop: `a cross-Region link: the ${VENDOR_NAME[vendor]} endpoint service for site ${availability.siteLabel} is in ${availability.serviceRegions.join(', ')}, not in ${region ?? 'this Region'}`,
        why: 'An endpoint service exists only in the Region where the vendor created it. Another Region reaches it through VPC peering or cross-Region PrivateLink, and pays data transfer between the Regions.',
        docUrl: doc,
      })
    }
    const matches = (s: string) => s.toLowerCase().includes(vendor)
    const endpoints = vpc ? interfaceEndpoints(index, vpc.id, matches) : []
    if (endpoints.length === 0) {
      base.problems.push({
        kind: 'privatelink-endpoint',
        vendor,
        nodeIds,
        missingHop: `an interface VPC endpoint for ${VENDOR_NAME[vendor]} PrivateLink in ${vpc ? nameOf(vpc) : 'a VPC'}`,
        why: `${nameOf(agent)} is set to use PrivateLink, which ends in an interface endpoint inside the VPC; without one nothing receives its traffic.`,
        docUrl: doc,
      })
      return base
    }
    const reach = endpoints.map((e) => ({ e, r: canReach(design, hostId, e.id) }))
    const ok = reach.find((x) => x.r.reachable)
    if (!ok) {
      const first = reach[0]
      base.problems.push({
        kind: 'privatelink-endpoint',
        vendor,
        nodeIds: withBlocker(nodeIds, first?.r.blockedAt),
        missingHop: hopText(first?.r.blockedAt),
        why: `${nameOf(host)} has to reach the ${VENDOR_NAME[vendor]} endpoint on port 443 for PrivateLink to carry the telemetry.`,
        docUrl: doc,
      })
      return base
    }
    return base.problems.length ? base : { ...base, path: 'private-link' }
  }

  // AWS destinations: one interface endpoint per signal, or the internet path.
  const wanted = plan.services
  const present = (svc: string) =>
    vpc
      ? interfaceEndpoints(index, vpc.id, (s) => s === svc).filter(
          (e) => e.config.privateDns !== false,
        )
      : []
  const missing = wanted.filter((svc) => present(svc).length === 0)
  const names = (list: string[]) => list.map((s) => ENDPOINT_LABEL[s] ?? s).join(' and ')
  const endpointProblem = (list: string[], viaInternet: boolean): EgressProblem => ({
    kind: 'aws-endpoints',
    nodeIds,
    missingHop: `an interface VPC endpoint for ${names(list)}`,
    why: viaInternet
      ? `Without a route to the internet, ${nameOf(agent)} reaches CloudWatch only through interface endpoints with private DNS, one for each service it sends to: ${names(wanted)}.`
      : `${nameOf(agent)} is set to use private endpoints, and each service it sends to has its own: ${names(wanted)}.`,
    docUrl: CLOUDWATCH_ENDPOINT_DOC,
  })

  if (plan.connectivity === 'internet' && internet.reachable)
    return { ...base, path: 'internet', natGatewayId: natIn(index, internet.hops) }

  if (!vpc) {
    // Not in a VPC: the public endpoints are reachable by default.
    return { ...base, path: 'internet' }
  }
  if (missing.length > 0) {
    if (plan.connectivity === 'internet' && missing.length === wanted.length) {
      base.problems.push({
        kind: 'internet',
        nodeIds: withBlocker(nodeIds, internet.blockedAt),
        missingHop: hopText(internet.blockedAt),
        why: `${nameOf(agent)} sends to CloudWatch, so ${nameOf(host)} needs a route out (a NAT gateway or an internet gateway), or an interface endpoint for ${names(wanted)}.`,
        docUrl: NAT_DOC,
      })
    } else {
      base.problems.push(endpointProblem(missing, plan.connectivity === 'internet'))
    }
    return base
  }
  for (const svc of wanted) {
    const eps = present(svc)
    const reach = eps.map((e) => canReach(design, hostId, e.id))
    if (!reach.some((r) => r.reachable)) {
      base.problems.push({
        kind: 'aws-endpoints',
        nodeIds: withBlocker(nodeIds, reach[0]?.blockedAt),
        missingHop: hopText(reach[0]?.blockedAt),
        why: `${nameOf(host)} has to reach the ${ENDPOINT_LABEL[svc] ?? svc} endpoint on port 443.`,
        docUrl: CLOUDWATCH_ENDPOINT_DOC,
      })
      return base
    }
  }
  return { ...base, path: 'aws-endpoints' }
}

function withBlocker(nodeIds: string[], hop: Hop | undefined): string[] {
  return hop && !nodeIds.includes(hop.nodeId) ? [...nodeIds, hop.nodeId] : nodeIds
}

const cache = new WeakMap<Design, EgressResult[]>()

/**
 * The egress of every agent of the design, one result per (agent, host) pair. Agents that are not
 * attached to a host have none. Memoised per design object, like the design index.
 */
export function analyzeAllEgress(design: Design): EgressResult[] {
  const hit = cache.get(design)
  if (hit) return hit
  const index = indexDesign(design)
  const out: EgressResult[] = []
  for (const agent of agentNodes(index)) {
    for (const att of attachmentsOf(index, agent)) {
      if (!agentFormExists(agent, att.hostKind)) continue
      out.push(analyzeOne(design, index, agent, att.host.id, att.hostKind))
    }
  }
  cache.set(design, out)
  return out
}

/** An agent with no form on its host is refused by the placement rule; egress is not analysed for it. */
function agentFormExists(agent: DesignNode, kind: HostKind): boolean {
  return effectiveMode(agent, kind) !== undefined
}

/** REQ-009.3 for one agent node. */
export function analyzeEgress(design: Design, agentNodeId: string): EgressResult[] {
  return analyzeAllEgress(design).filter((r) => r.agentId === agentNodeId)
}
