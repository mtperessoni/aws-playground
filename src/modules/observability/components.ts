import { z } from 'zod'
import type { ComponentDefinition, SettingField } from '@/core/catalog/types'
import { AGENT_MODES, BACKEND_ID, MODE_AUTO } from './ids'
import { DATADOG_SITES, DEFAULT_SITE, NEWRELIC_SITES } from './privateLink'

/**
 * The five agents (category `observability`) and the vendor backend (category `external`).
 * Config keys are a contract with the simulation, templates and lessons: document every change in
 * docs/trds/TRD-009-observability-agents/README.md.
 *
 * An agent is attached to its host by an edge drawn from the agent to the host, and ships to a
 * backend by an edge from the agent to a `backend` node (docs/adr/0014-observability-agents.md).
 */

type ConfigSchema = ComponentDefinition['configSchema']

const SIZE = { width: 160, height: 72 }

const modeEnum = z.enum([MODE_AUTO, ...AGENT_MODES])
const connectivityEnum = z.enum(['internet', 'private-link'])

const modeField: SettingField = {
  kind: 'select',
  key: 'mode',
  label: 'Form on the host',
  help: 'Auto picks the form this host takes: installed, DaemonSet, daemon, sidecar or Lambda extension.',
  options: [
    { value: MODE_AUTO, label: 'Auto (by host)' },
    { value: 'host-agent', label: 'Installed on the host' },
    { value: 'daemonset', label: 'DaemonSet (EKS on EC2)' },
    { value: 'daemon', label: 'Daemon service (ECS on EC2)' },
    { value: 'sidecar', label: 'Sidecar (pod or task)' },
    { value: 'lambda-extension', label: 'Lambda extension' },
    { value: 'lambda-layer', label: 'Lambda layer' },
  ],
}

const connectivityField: SettingField = {
  kind: 'select',
  key: 'connectivity',
  label: 'Path to the backend',
  help: 'Internet goes through a NAT or internet gateway. Private link goes through an interface VPC endpoint.',
  options: [
    { value: 'internet', label: 'Internet' },
    { value: 'private-link', label: 'AWS PrivateLink' },
  ],
}

function agent(
  def: Pick<ComponentDefinition, 'id' | 'label' | 'aliases' | 'summary'> & {
    extraDefaults?: ComponentDefinition['defaultConfig']
    extraSchema?: z.ZodRawShape
    extraSettings?: SettingField[]
  },
): ComponentDefinition {
  return {
    id: def.id,
    category: 'observability',
    label: def.label,
    aliases: def.aliases,
    summary: def.summary,
    icon: def.id,
    container: false,
    defaultSize: SIZE,
    defaultConfig: { mode: MODE_AUTO, connectivity: 'internet', ...(def.extraDefaults ?? {}) },
    configSchema: z.looseObject({
      mode: modeEnum,
      connectivity: connectivityEnum,
      ...(def.extraSchema ?? {}),
    }) as unknown as ConfigSchema,
    settings: [modeField, connectivityField, ...(def.extraSettings ?? [])],
    phase: 'next',
  }
}

const siteOptions = (sites: readonly { id: string; label: string }[]) =>
  sites.map((s) => ({ value: s.id, label: s.label }))

const agentNewRelic = agent({
  id: 'agent-newrelic',
  label: 'New Relic',
  aliases: ['new relic', 'newrelic', 'infrastructure agent', 'apm', 'monitoring agent'],
  summary: 'Installs where the code runs and ships logs, metrics and traces to New Relic.',
  extraDefaults: { site: DEFAULT_SITE.newrelic },
  extraSchema: { site: z.string().min(1) },
  extraSettings: [
    {
      kind: 'select',
      key: 'site',
      label: 'Data center',
      help: 'PrivateLink exists in some Regions per data center.',
      options: siteOptions(NEWRELIC_SITES),
    },
  ],
})

const agentDatadog = agent({
  id: 'agent-datadog',
  label: 'Datadog',
  aliases: ['datadog', 'dd agent', 'monitoring agent'],
  summary: 'Installs where the code runs and ships logs, metrics and traces to Datadog.',
  extraDefaults: { site: DEFAULT_SITE.datadog },
  extraSchema: { site: z.string().min(1) },
  extraSettings: [
    {
      kind: 'select',
      key: 'site',
      label: 'Datadog site',
      help: 'PrivateLink exists for some sites only.',
      options: siteOptions(DATADOG_SITES),
    },
  ],
})

const agentCloudWatch = agent({
  id: 'agent-cloudwatch',
  label: 'CloudWatch agent',
  aliases: ['cloudwatch', 'cw agent', 'container insights', 'lambda insights'],
  summary: 'Sends metrics, logs and traces to Amazon CloudWatch from the host or the function.',
})

const agentOtel = agent({
  id: 'agent-otel',
  label: 'OpenTelemetry',
  aliases: ['otel', 'adot', 'collector', 'opentelemetry collector', 'otlp'],
  summary:
    'A vendor-neutral collector that receives telemetry and exports it to AWS or any OTLP backend.',
  extraDefaults: { exporter: 'otlp' },
  extraSchema: { exporter: z.enum(['otlp', 'aws']) },
  extraSettings: [
    {
      kind: 'select',
      key: 'exporter',
      label: 'Exports to',
      help: 'AWS services (CloudWatch, X-Ray) or an OTLP backend such as a vendor.',
      options: [
        { value: 'otlp', label: 'An OTLP backend' },
        { value: 'aws', label: 'AWS (CloudWatch and X-Ray)' },
      ],
    },
  ],
})

const agentFluentBit = agent({
  id: 'agent-fluent-bit',
  label: 'Fluent Bit',
  aliases: ['fluentbit', 'fluent', 'log router', 'firelens', 'log shipper'],
  summary: 'A light log router that reads logs and forwards them to CloudWatch Logs or a vendor.',
  extraDefaults: { output: 'cloudwatch-logs' },
  extraSchema: { output: z.enum(['cloudwatch-logs', 'backend']) },
  extraSettings: [
    {
      kind: 'select',
      key: 'output',
      label: 'Sends logs to',
      options: [
        { value: 'cloudwatch-logs', label: 'CloudWatch Logs' },
        { value: 'backend', label: 'A vendor backend' },
      ],
    },
  ],
})

const backend: ComponentDefinition = {
  id: BACKEND_ID,
  category: 'external',
  label: 'Vendor backend',
  aliases: ['new relic', 'datadog', 'saas', 'observability backend', 'otlp backend'],
  summary: 'The vendor platform outside AWS that receives and stores the telemetry.',
  icon: BACKEND_ID,
  container: false,
  defaultSize: SIZE,
  defaultConfig: { vendor: 'other', site: '' },
  configSchema: z.looseObject({
    vendor: z.enum(['newrelic', 'datadog', 'other']),
    site: z.string(),
  }) as unknown as ConfigSchema,
  settings: [
    {
      kind: 'select',
      key: 'vendor',
      label: 'Vendor',
      options: [
        { value: 'newrelic', label: 'New Relic' },
        { value: 'datadog', label: 'Datadog' },
        { value: 'other', label: 'Other OTLP backend' },
      ],
    },
    {
      kind: 'text',
      key: 'site',
      label: 'Site or data center',
      help: 'Datadog site (us1, eu1, ap1...) or New Relic data center (us, eu, jp). Empty follows the agent.',
      placeholder: 'follow the agent',
    },
  ],
  phase: 'next',
}

export default [agentNewRelic, agentDatadog, agentCloudWatch, agentOtel, agentFluentBit, backend]
