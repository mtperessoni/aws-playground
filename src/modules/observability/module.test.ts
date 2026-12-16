import { describe, expect, it } from 'vitest'
import { getComponent, listComponents } from '@/core/catalog/registry'
import { evaluateChange, evaluateDesign } from '@/core/rules/engine'
import { allConnectionEntries, findConnection } from '@/modules/services/connections'
import examples from './examples'
import { agentFormFor, agentFormsFor, hostKindOf } from './forms'
import { AGENT_IDS, BACKEND_ID, HOST_KINDS, SIGNALS } from './ids'
import { overheadFor, telemetryKbPerMinute } from './overhead'
import { privateLinkAvailability } from './privateLink'
import { SIGNAL_TABLE, signalsFor } from './signals'
import { baseNetwork, withAgent } from './testkit'

describe('REQ-009.1 the palette shows the agent form per host', () => {
  it('lists the five agents in the Observability category and the backend as external', () => {
    const observability = listComponents().filter((c) => c.category === 'observability')
    expect(observability.map((c) => c.id).sort()).toEqual([...AGENT_IDS].sort())
    expect(getComponent(BACKEND_ID)?.category).toBe('external')
  })

  it('shows the New Relic Lambda extension on Lambda and the infrastructure agent on EC2', () => {
    expect(agentFormFor('lambda', 'agent-newrelic')?.label).toBe('New Relic Lambda extension')
    expect(agentFormFor('lambda', 'agent-newrelic')?.mode).toBe('lambda-extension')
    expect(agentFormFor('ec2', 'agent-newrelic')?.label).toBe('New Relic infrastructure agent')
  })

  it('maps every host of PRD-009 to its form', () => {
    expect(agentFormFor('eks-node-group', 'agent-datadog')?.mode).toBe('daemonset')
    expect(agentFormFor('fargate-profile', 'agent-datadog')?.mode).toBe('sidecar')
    expect(agentFormFor('ecs-service', 'agent-datadog', { launchType: 'ec2' })?.mode).toBe('daemon')
    expect(agentFormFor('ecs-service', 'agent-datadog', { launchType: 'fargate' })?.mode).toBe(
      'sidecar',
    )
    expect(agentFormFor('lambda', 'agent-cloudwatch')?.label).toBe(
      'CloudWatch Lambda Insights extension',
    )
    expect(agentFormFor('lambda', 'agent-otel')?.mode).toBe('lambda-layer')
    expect(agentFormFor('auto-scaling-group', 'agent-fluent-bit')?.mode).toBe('host-agent')
  })

  it('has all five agents on EC2 and none on a data store', () => {
    expect(agentFormsFor('ec2').map((f) => f.agentId)).toEqual([...AGENT_IDS])
    expect(agentFormsFor('s3')).toEqual([])
    expect(agentFormFor('s3', 'agent-datadog')).toBeUndefined()
  })

  it('has no form where the vendor offers none', () => {
    expect(agentFormFor('lambda', 'agent-fluent-bit')).toBeUndefined()
    expect(agentFormFor('fargate-profile', 'agent-cloudwatch')).toBeUndefined()
    expect(
      agentFormFor('ecs-service', 'agent-cloudwatch', { launchType: 'fargate' }),
    ).toBeUndefined()
  })

  it('gives every form a doc URL, its default mode first, and never a DaemonSet or daemon on Fargate', () => {
    for (const host of ['ec2', 'eks-node-group', 'fargate-profile', 'ecs-service', 'lambda']) {
      for (const f of agentFormsFor(host)) {
        expect(f.docUrl).toMatch(/^https:\/\//)
        expect(f.modes[0]).toBe(f.mode)
      }
    }
    for (const f of [
      ...agentFormsFor('fargate-profile'),
      ...agentFormsFor('ecs-service', { launchType: 'fargate' }),
    ])
      expect(f.modes).not.toContain(f.hostKind === 'eks-fargate' ? 'daemonset' : 'daemon')
  })

  it('classifies hosts', () => {
    expect(hostKindOf('eks-cluster')).toBe('eks-ec2')
    expect(hostKindOf('ecs-cluster', { launchType: 'FARGATE' })).toBe('ecs-fargate')
    expect(hostKindOf('rds')).toBeUndefined()
  })
})

describe('REQ-009.6 the signals each agent collects in its mode', () => {
  it('has a signal row for every mode of every form', () => {
    for (const host of ['ec2', 'eks-node-group', 'fargate-profile', 'ecs-service', 'lambda']) {
      for (const f of agentFormsFor(host)) {
        for (const mode of f.modes)
          expect(signalsFor(f.agentId, mode), `${f.agentId} ${mode}`).toBeDefined()
      }
    }
  })

  it('gives Fluent Bit logs as its core signal and the Lambda extensions all they ship', () => {
    expect(signalsFor('agent-fluent-bit', 'host-agent')?.primary).toEqual(['logs'])
    expect(signalsFor('agent-fluent-bit', 'host-agent')?.collected).toEqual([
      'logs',
      'metrics',
      'traces',
    ])
    expect(signalsFor('agent-datadog', 'lambda-extension')?.primary).toEqual([...SIGNALS])
    expect(signalsFor('agent-cloudwatch', 'lambda-extension')?.signals.traces).toBe('no')
    expect(signalsFor('agent-otel', 'lambda-layer')?.primary).toEqual(['traces'])
  })

  it('reports no signals for a mode the agent does not have', () => {
    expect(signalsFor('agent-fluent-bit', 'lambda-extension')).toBeUndefined()
    expect(signalsFor('agent-cloudwatch', 'sidecar')).toBeUndefined()
  })

  it('labels the rows our own reading of a guide as assumed and cites a doc on each', () => {
    for (const rows of Object.values(SIGNAL_TABLE))
      for (const row of Object.values(rows)) expect(row.docUrl).toMatch(/^https:\/\//)
    expect(signalsFor('agent-newrelic', 'host-agent')?.assumed).toBe(true)
    expect(signalsFor('agent-cloudwatch', 'host-agent')?.assumed).toBe(false)
  })
})

describe('data for the simulation round (REQ-009.5)', () => {
  it('has assumed overhead for every mode, none of it CPU on Lambda', () => {
    expect(overheadFor('agent-datadog', 'host-agent')).toMatchObject({
      assumed: true,
      cpuPercent: 2,
    })
    expect(overheadFor('agent-datadog', 'lambda-extension')?.cpuPercent).toBe(0)
    expect(overheadFor('agent-fluent-bit', 'lambda-extension')).toBeUndefined()
  })

  it('ships more with more signals', () => {
    expect(telemetryKbPerMinute('agent-datadog', 'host-agent')).toBeGreaterThan(
      telemetryKbPerMinute('agent-fluent-bit', 'host-agent'),
    )
    expect(telemetryKbPerMinute('agent-fluent-bit', 'lambda-extension')).toBe(0)
  })

  it('exposes every runtime kind to the simulation', () => {
    expect([...HOST_KINDS]).toHaveLength(6)
  })
})

describe('vendor PrivateLink availability', () => {
  it('follows the vendors pages', () => {
    expect(privateLinkAvailability('datadog', 'us1', 'us-east-1')).toMatchObject({
      siteSupported: true,
      regionSupported: true,
    })
    expect(privateLinkAvailability('datadog', 'us3', 'us-east-1').siteSupported).toBe(false)
    expect(privateLinkAvailability('datadog', 'ap1', 'us-east-1')).toMatchObject({
      siteSupported: true,
      regionSupported: false,
    })
    expect(privateLinkAvailability('newrelic', 'us', 'us-west-2').regionSupported).toBe(true)
    expect(privateLinkAvailability('newrelic', 'eu', 'eu-central-1').regionSupported).toBe(true)
    expect(privateLinkAvailability('newrelic', 'eu', 'us-east-1').regionSupported).toBe(false)
  })
})

describe('components and the connection matrix', () => {
  it('registers a lesson id, an icon and a default config that satisfies its schema', () => {
    for (const id of [...AGENT_IDS, BACKEND_ID]) {
      const def = getComponent(id)
      expect(def, id).toBeDefined()
      expect(def?.icon).toBe(id)
      expect(def?.container).toBe(false)
      expect(def?.configSchema.safeParse(def?.defaultConfig).success, id).toBe(true)
    }
  })

  it('lists every agent to its three service hosts in the services matrix', () => {
    for (const id of AGENT_IDS)
      for (const host of ['ec2', 'auto-scaling-group', 'lambda'])
        expect(findConnection(id, host), `${id} -> ${host}`).toBeDefined()
    expect(allConnectionEntries().filter((e) => e.from.startsWith('agent-'))).toHaveLength(15)
    expect(findConnection('agent-datadog', 's3')).toBeUndefined()
  })

  it('lets the canvas add an agent to an instance and draw its backend edge', () => {
    const before = baseNetwork()
    const after = withAgent(before, 'agent-datadog', 'web', {}, { backend: { vendor: 'datadog' } })
    const verdict = evaluateChange(before, after)
    expect(verdict.allowed).toBe(true)
    expect(verdict.blocking).toEqual([])
  })
})

describe('"Try it" examples', () => {
  it('has one example per component of the module', () => {
    expect(examples.map((e) => e.componentId).sort()).toEqual([...AGENT_IDS, BACKEND_ID].sort())
  })

  it.each(examples.map((e) => [e.componentId, e] as const))(
    '%s builds a design with no finding at all',
    (_id, e) => {
      const findings = evaluateDesign(e.build()).map((f) => `${f.ruleId}: ${f.what.fallback}`)
      expect(findings).toEqual([])
    },
  )
})
