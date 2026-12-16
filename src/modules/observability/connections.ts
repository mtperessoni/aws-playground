import type { ConnectionEntry } from '@/modules/services/connections'
import type { AgentId } from './ids'

/**
 * Connection matrix entries (ADR-0005) for the edges an agent draws to the services that can host
 * it: EC2, Auto Scaling groups and Lambda. The services module discovers this file by the
 * `src/modules/<name>/connections.ts` convention. The edge runs agent -> host ("installed on").
 *
 * Edges between an agent and the container components (EKS, ECS) are judged by this module's own
 * rules, because neither end is a service of the matrix. Whether an agent has a form on a given
 * host is a rule too (`obs.attach.*`), so the pair is listed here for every agent and the rule
 * explains the refusals, for example Fluent Bit on Lambda.
 */

const AWS = 'https://docs.aws.amazon.com'

const AGENTS: { id: AgentId; docUrl: string; what: string }[] = [
  {
    id: 'agent-newrelic',
    docUrl:
      'https://docs.newrelic.com/docs/infrastructure/install-infrastructure-agent/linux-installation/install-infrastructure-monitoring-agent-linux/',
    what: 'The New Relic infrastructure agent',
  },
  {
    id: 'agent-datadog',
    docUrl: 'https://docs.datadoghq.com/agent/',
    what: 'The Datadog Agent',
  },
  {
    id: 'agent-cloudwatch',
    docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html`,
    what: 'The CloudWatch agent',
  },
  {
    id: 'agent-otel',
    docUrl: `${AWS}/xray/latest/devguide/xray-services-adot.html`,
    what: 'The OpenTelemetry Collector',
  },
  {
    id: 'agent-fluent-bit',
    docUrl: 'https://docs.fluentbit.io/manual/',
    what: 'Fluent Bit',
  },
]

const HOSTS = ['ec2', 'auto-scaling-group', 'lambda']

const entries: ConnectionEntry[] = AGENTS.flatMap((a) =>
  HOSTS.map((host) => ({
    from: a.id,
    to: host,
    integration: host === 'lambda' ? 'lambda-extension' : 'host-agent',
    protocol: 'none (runs on the host)',
    initiator: 'source' as const,
    docUrl: host === 'lambda' ? `${AWS}/lambda/latest/dg/extensions-api-partners.html` : a.docUrl,
    summary:
      host === 'lambda'
        ? `${a.what} can run on a function only in the form its vendor offers for Lambda (an extension or a layer).`
        : `${a.what} is installed on the instance and ships its telemetry from there.`,
  })),
)

export default entries
