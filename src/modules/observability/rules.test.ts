import { describe, expect, it } from 'vitest'
import { explain } from '@/core/i18n'
import { evaluateChange } from '@/core/rules/engine'
import { getRule } from '@/core/rules/registry'
import { analyzeEgress } from './egress'
import { telemetryPlan } from './plan'
import {
  addEdge,
  addNode,
  baseNetwork,
  edit,
  findings,
  setConfig,
  withAgent,
  withInterfaceEndpoint,
  withoutNat,
} from './testkit'

const text = (f: { what: Parameters<typeof explain>[0] }) => explain(f.what)
const blocks = (d: ReturnType<typeof baseNetwork>) =>
  findings(d, 'obs.').filter((f) => f.severity === 'block')

describe('registration', () => {
  it('registers every rule with a doc URL and a requirement', () => {
    for (const id of [
      'obs.attach.target',
      'obs.attach.daemonset-fargate',
      'obs.attach.daemon-fargate',
      'obs.attach.lambda-form',
      'obs.attach.no-form',
      'obs.attach.mode',
      'obs.egress.internet',
      'obs.egress.privatelink-datadog',
      'obs.egress.privatelink-newrelic',
      'obs.egress.cloudwatch-endpoints',
    ]) {
      const rule = getRule(id)
      expect(rule, id).toBeDefined()
      expect(rule?.docUrl, id).toMatch(/^https:\/\//)
      expect(rule?.req, id).toMatch(/^REQ-009\./)
    }
  })
})

describe('REQ-009.2 an agent runs on compute, in a form its vendor supports there', () => {
  const agents = [
    'agent-newrelic',
    'agent-datadog',
    'agent-cloudwatch',
    'agent-otel',
    'agent-fluent-bit',
  ]

  it.each(agents)('allows %s installed on an EC2 instance', (type) => {
    expect(blocks(withAgent(baseNetwork(), type))).toEqual([])
  })

  it('refuses an agent on S3', () => {
    const d = withAgent(baseNetwork(), 'agent-datadog', 's3')
    const refused = findings(d, 'obs.attach.target')
    expect(refused).toHaveLength(1)
    expect(refused[0]?.severity).toBe('block')
    expect(text(refused[0] as never)).toContain('cannot be attached to')
  })

  it('refuses the edge when the canvas proposes it', () => {
    const before = baseNetwork()
    const after = withAgent(before, 'agent-datadog', 's3')
    expect(evaluateChange(before, after).allowed).toBe(false)
  })

  it('refuses an edge drawn from the host to the agent', () => {
    const d = edit(baseNetwork(), (x) => {
      addNode(x, 'agent', 'agent-newrelic', 'priv-a')
      addEdge(x, 'wrong-way', 'web', 'agent', 'traffic')
    })
    expect(findings(d, 'obs.attach.target').map((f) => f.severity)).toEqual(['block'])
  })

  describe('EKS', () => {
    const eks = (kind: 'eks-node-group' | 'fargate-profile') =>
      edit(baseNetwork(), (x) => addNode(x, 'host', kind, 'priv-a', {}))

    it('allows the Datadog Agent as a DaemonSet on EKS EC2 nodes (the default form)', () => {
      expect(blocks(withAgent(eks('eks-node-group'), 'agent-datadog', 'host'))).toEqual([])
    })

    it('allows a sidecar on EKS Fargate (the default form)', () => {
      expect(blocks(withAgent(eks('fargate-profile'), 'agent-datadog', 'host'))).toEqual([])
    })

    it('refuses a DaemonSet on Fargate', () => {
      const d = withAgent(eks('fargate-profile'), 'agent-datadog', 'host', { mode: 'daemonset' })
      const refused = findings(d, 'obs.attach.daemonset-fargate')
      expect(refused).toHaveLength(1)
      expect(refused[0]?.severity).toBe('block')
      expect(refused[0]?.docUrl).toContain('/eks/latest/userguide/fargate.html')
    })

    it('refuses a form the vendor does not offer on that compute', () => {
      const d = withAgent(eks('eks-node-group'), 'agent-datadog', 'host', { mode: 'host-agent' })
      expect(findings(d, 'obs.attach.mode')).toHaveLength(1)
    })

    it('refuses the CloudWatch agent on EKS Fargate, which AWS covers with ADOT', () => {
      const d = withAgent(eks('fargate-profile'), 'agent-cloudwatch', 'host')
      expect(findings(d, 'obs.attach.no-form')).toHaveLength(1)
    })
  })

  describe('ECS', () => {
    const ecs = (launchType: string) =>
      edit(baseNetwork(), (x) => addNode(x, 'host', 'ecs-service', 'priv-a', { launchType }))

    it('allows a daemon service on ECS EC2 and a sidecar on ECS Fargate', () => {
      expect(blocks(withAgent(ecs('ec2'), 'agent-newrelic', 'host'))).toEqual([])
      expect(blocks(withAgent(ecs('fargate'), 'agent-newrelic', 'host'))).toEqual([])
    })

    it('refuses a daemon service on Fargate', () => {
      const d = withAgent(ecs('fargate'), 'agent-newrelic', 'host', { mode: 'daemon' })
      expect(findings(d, 'obs.attach.daemon-fargate')).toHaveLength(1)
    })
  })

  describe('Lambda', () => {
    const lambda = () =>
      edit(baseNetwork(), (x) => {
        addNode(x, 'fn', 'lambda', 'region', {})
      })

    it.each(['agent-newrelic', 'agent-datadog', 'agent-cloudwatch', 'agent-otel'])(
      'allows %s as the extension or layer of its vendor',
      (type) => {
        expect(blocks(withAgent(lambda(), type, 'fn', {}, { parent: 'region' }))).toEqual([])
      },
    )

    it('refuses Fluent Bit on Lambda', () => {
      const d = withAgent(lambda(), 'agent-fluent-bit', 'fn', {}, { parent: 'region' })
      const refused = findings(d, 'obs.attach.lambda-form')
      expect(refused).toHaveLength(1)
      expect(refused[0]?.docUrl).toContain('extensions-api-partners')
    })

    it('refuses an installed agent on Lambda', () => {
      const d = withAgent(
        lambda(),
        'agent-datadog',
        'fn',
        { mode: 'host-agent' },
        { parent: 'region' },
      )
      expect(findings(d, 'obs.attach.lambda-form')).toHaveLength(1)
    })
  })

  it('refuses a backend drawn inside a Region and allows one outside AWS', () => {
    const inside = edit(baseNetwork(), (x) => addNode(x, 'b', 'backend', 'region', {}))
    const outside = edit(baseNetwork(), (x) => addNode(x, 'b', 'backend', null, {}))
    expect(findings(inside, 'obs.backend.placement')).toHaveLength(1)
    expect(findings(outside, 'obs.backend.placement')).toEqual([])
  })

  it('warns about an agent with no host, one with two hosts, and two copies on one host', () => {
    const lone = edit(baseNetwork(), (x) => addNode(x, 'agent', 'agent-datadog', 'priv-a'))
    expect(findings(lone, 'obs.attach.unattached')).toHaveLength(1)

    const two = edit(withAgent(baseNetwork(), 'agent-datadog'), (x) =>
      addEdge(x, 'second', 'agent', 'fn2', 'traffic'),
    )
    const twoHosts = edit(two, (x) => addNode(x, 'fn2', 'ec2', 'priv-a'))
    expect(findings(twoHosts, 'obs.attach.single-host')).toHaveLength(1)

    const dup = withAgent(
      withAgent(baseNetwork(), 'agent-datadog'),
      'agent-datadog',
      'web',
      {},
      { id: 'agent-2' },
    )
    expect(findings(dup, 'obs.attach.duplicate')).toHaveLength(1)
  })

  it('warns when an agent that ships to a vendor has no backend, and when the vendor differs', () => {
    expect(findings(withAgent(baseNetwork(), 'agent-datadog'), 'obs.backend.missing')).toHaveLength(
      1,
    )
    const mismatch = withAgent(
      baseNetwork(),
      'agent-datadog',
      'web',
      {},
      { backend: { vendor: 'newrelic' } },
    )
    expect(findings(mismatch, 'obs.backend.vendor')).toHaveLength(1)
    const ok = withAgent(
      baseNetwork(),
      'agent-datadog',
      'web',
      {},
      { backend: { vendor: 'datadog' } },
    )
    expect(findings(ok, 'obs.backend.vendor')).toEqual([])
    expect(findings(ok, 'obs.backend.missing')).toEqual([])
  })
})

describe('REQ-009.3 an agent whose host cannot reach its backend is warned, naming the missing hop', () => {
  const backend = { vendor: 'newrelic' }

  it('allows New Relic on a private EC2 that has a NAT gateway', () => {
    const d = withAgent(baseNetwork(), 'agent-newrelic', 'web', {}, { backend })
    expect(findings(d, 'obs.egress')).toEqual([])
    const [flow] = telemetryPlan(d)
    expect(flow?.ships).toBe(true)
    expect(flow?.path).toBe('internet')
    expect(flow?.natGatewayId).toBe('nat-a')
  })

  it('warns New Relic on a private EC2 without a NAT gateway and names the route', () => {
    const d = withAgent(withoutNat(baseNetwork()), 'agent-newrelic', 'web', {}, { backend })
    const warned = findings(d, 'obs.egress.internet')
    expect(warned).toHaveLength(1)
    expect(warned[0]?.severity).toBe('warn')
    expect(text(warned[0] as never)).toContain(
      'Missing hop: route table: no route to a NAT or internet gateway',
    )
    expect(telemetryPlan(d)[0]?.ships).toBe(false)
  })

  it('names the hop even when no backend is drawn (the internet is the destination)', () => {
    const d = withAgent(withoutNat(baseNetwork()), 'agent-newrelic')
    expect(findings(d, 'obs.egress.internet')).toHaveLength(1)
  })

  describe('vendor PrivateLink', () => {
    const datadog = (site: string, region = 'us-east-1') => {
      const d = withInterfaceEndpoint(withoutNat(baseNetwork()), 'datadog')
      const configured = edit(d, (x) => setConfig(x, 'region', { code: region }))
      return withAgent(
        configured,
        'agent-datadog',
        'web',
        { site, connectivity: 'private-link' },
        { backend: { vendor: 'datadog' } },
      )
    }

    it('allows Datadog PrivateLink on a site and Region that offer it, with the endpoint', () => {
      const d = datadog('us1')
      expect(findings(d, 'obs.egress')).toEqual([])
      expect(analyzeEgress(d, 'agent')[0]?.path).toBe('private-link')
    })

    it('warns Datadog PrivateLink on a site that has none', () => {
      const warned = findings(datadog('eu1'), 'obs.egress.privatelink-datadog')
      expect(warned).toHaveLength(1)
      expect(text(warned[0] as never)).toContain('no PrivateLink endpoint service for site EU1')
      expect(warned[0]?.docUrl).toBe('https://docs.datadoghq.com/agent/guide/private-link/')
    })

    it('warns when the endpoint service is in another Region than the VPC', () => {
      const warned = findings(datadog('us1', 'eu-west-1'), 'obs.egress.privatelink-datadog')
      expect(warned).toHaveLength(1)
      expect(text(warned[0] as never)).toContain('cross-Region')
    })

    it('warns when the VPC has no endpoint for the vendor', () => {
      const d = withAgent(
        withoutNat(baseNetwork()),
        'agent-datadog',
        'web',
        { site: 'us1', connectivity: 'private-link' },
        { backend: { vendor: 'datadog' } },
      )
      const warned = findings(d, 'obs.egress.privatelink-datadog')
      expect(warned).toHaveLength(1)
      expect(text(warned[0] as never)).toContain('interface VPC endpoint for Datadog PrivateLink')
    })

    it('knows which New Relic data centers have endpoints in which Region', () => {
      const nr = (region: string) =>
        withAgent(
          edit(withInterfaceEndpoint(withoutNat(baseNetwork()), 'newrelic'), (x) =>
            setConfig(x, 'region', { code: region }),
          ),
          'agent-newrelic',
          'web',
          { site: 'us', connectivity: 'private-link' },
          { backend: { vendor: 'newrelic' } },
        )
      expect(findings(nr('us-west-2'), 'obs.egress')).toEqual([])
      expect(findings(nr('sa-east-1'), 'obs.egress.privatelink-newrelic')).toHaveLength(1)
    })
  })

  describe('CloudWatch needs both the monitoring and the logs interface endpoints', () => {
    const cw = (d: ReturnType<typeof baseNetwork>, config = {}) =>
      withAgent(d, 'agent-cloudwatch', 'web', config)

    it('allows both endpoints without any route to the internet', () => {
      const d = cw(
        withInterfaceEndpoint(
          withInterfaceEndpoint(withoutNat(baseNetwork()), 'monitoring'),
          'logs',
        ),
      )
      expect(findings(d, 'obs.egress')).toEqual([])
      expect(telemetryPlan(d)[0]?.path).toBe('aws-endpoints')
    })

    it('warns when only the logs endpoint exists, naming the monitoring endpoint', () => {
      const d = cw(withInterfaceEndpoint(withoutNat(baseNetwork()), 'logs'))
      const warned = findings(d, 'obs.egress.cloudwatch-endpoints')
      expect(warned).toHaveLength(1)
      expect(text(warned[0] as never)).toContain(
        'Missing hop: an interface VPC endpoint for Amazon CloudWatch (monitoring)',
      )
    })

    it('warns with the route when there is neither a NAT gateway nor an endpoint', () => {
      const warned = findings(cw(withoutNat(baseNetwork())), 'obs.egress.internet')
      expect(warned).toHaveLength(1)
      expect(text(warned[0] as never)).toContain(
        'Missing hop: route table: no route to a NAT or internet gateway',
      )
    })

    it('allows the NAT gateway path', () => {
      expect(findings(cw(baseNetwork()), 'obs.egress')).toEqual([])
    })

    it('warns when the agent is set to private endpoints and has only the NAT path', () => {
      const d = cw(baseNetwork(), { connectivity: 'private-link' })
      const warned = findings(d, 'obs.egress.cloudwatch-endpoints')
      expect(warned).toHaveLength(1)
      expect(text(warned[0] as never)).toContain('monitoring')
      expect(text(warned[0] as never)).toContain('logs')
    })
  })

  it('does not warn for Lambda outside a VPC, which has the public internet by default', () => {
    const d = withAgent(
      edit(baseNetwork(), (x) => addNode(x, 'fn', 'lambda', 'region', {})),
      'agent-datadog',
      'fn',
      {},
      { parent: 'region', backend: { vendor: 'datadog' } },
    )
    expect(findings(d, 'obs.egress')).toEqual([])
  })
})
