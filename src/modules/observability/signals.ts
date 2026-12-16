import { type AgentId, type AgentMode, isAgentId, SIGNALS, type Signal } from './ids'

/**
 * REQ-009.6: which signals (logs, metrics, traces) each agent collects in each mode, as a data
 * table plus pure lookups. Three levels, so the palette and the simulation stay honest:
 *  - `yes`: the agent collects it with its normal setup in that mode;
 *  - `partial`: it can, with extra setup (an application SDK, a plugin) or in a reduced form;
 *  - `no`: it does not in that mode.
 *
 * Rows backed by a sentence the doc was read for have `assumed: false`; the others are our reading
 * of the vendor's install guide and say so (`assumed: true`).
 */

export type SignalSupport = 'yes' | 'partial' | 'no'

export interface SignalRow {
  logs: SignalSupport
  metrics: SignalSupport
  traces: SignalSupport
  /** One sentence for the learner on what is, or is not, collected. */
  note: string
  docUrl: string
  assumed: boolean
}

type Y = SignalSupport

function row(
  logs: Y,
  metrics: Y,
  traces: Y,
  note: string,
  docUrl: string,
  assumed = false,
): SignalRow {
  return { logs, metrics, traces, note, docUrl, assumed }
}

const NR = 'https://docs.newrelic.com/docs'
const DD = 'https://docs.datadoghq.com'
const AWS = 'https://docs.aws.amazon.com'
const FB = 'https://docs.fluentbit.io/manual/'

const NR_INFRA = `${NR}/infrastructure/install-infrastructure-agent/linux-installation/install-infrastructure-monitoring-agent-linux/`
const NR_K8S = `${NR}/kubernetes-pixie/kubernetes-integration/installation/kubernetes-integration-install-configure/`
const NR_ECS = `${NR}/infrastructure/elastic-container-service-integration/installation/install-ecs-integration/`
const NR_TRACE = 'traces need an APM agent inside the application, not the infrastructure agent'

const CW_AGENT = `${AWS}/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html`
const OTEL_NOTE =
  'metrics and traces are the core; logs depend on the receivers in the collector configuration'

export const SIGNAL_TABLE: Record<AgentId, Partial<Record<AgentMode, SignalRow>>> = {
  'agent-newrelic': {
    'host-agent': row(
      'yes',
      'yes',
      'partial',
      `Host metrics and log forwarding; ${NR_TRACE}.`,
      NR_INFRA,
      true,
    ),
    daemonset: row(
      'yes',
      'yes',
      'partial',
      `Node, pod and container metrics and logs; ${NR_TRACE}.`,
      NR_K8S,
      true,
    ),
    sidecar: row(
      'partial',
      'yes',
      'partial',
      `Pod metrics; logs on Fargate need a log router, and ${NR_TRACE}.`,
      NR_K8S,
      true,
    ),
    daemon: row(
      'yes',
      'yes',
      'partial',
      `Instance, task and container metrics and logs; ${NR_TRACE}.`,
      NR_ECS,
      true,
    ),
    'lambda-extension': row(
      'yes',
      'yes',
      'yes',
      'The extension collects, enhances and transports the function telemetry.',
      `${NR}/serverless-function-monitoring/aws-lambda-monitoring/get-started/monitoring-aws-lambda-serverless-monitoring/`,
    ),
  },
  'agent-datadog': {
    'host-agent': row(
      'yes',
      'yes',
      'yes',
      'Host metrics, log collection and APM traces from one Agent.',
      `${DD}/agent/`,
      true,
    ),
    daemonset: row(
      'yes',
      'yes',
      'yes',
      'One Agent per node collects node, pod and container telemetry.',
      `${DD}/containers/kubernetes/installation/`,
      true,
    ),
    sidecar: row(
      'partial',
      'yes',
      'yes',
      'Metrics and traces; Fargate logs go through a log router, not file tailing.',
      `${DD}/integrations/ecs_fargate/`,
      true,
    ),
    daemon: row(
      'yes',
      'yes',
      'yes',
      'One Agent per container instance collects instance and task telemetry.',
      `${DD}/containers/amazon_ecs/`,
      true,
    ),
    'lambda-extension': row(
      'yes',
      'yes',
      'yes',
      'The extension collects function logs, enhanced metrics and, with the library, traces.',
      `${DD}/serverless/aws_lambda/`,
    ),
  },
  'agent-cloudwatch': {
    'host-agent': row(
      'yes',
      'yes',
      'yes',
      'Collects metrics, logs and traces from instances and servers.',
      CW_AGENT,
    ),
    daemonset: row(
      'yes',
      'yes',
      'partial',
      'Container Insights metrics and logs; traces need an instrumented application.',
      `${AWS}/AmazonCloudWatch/latest/monitoring/Container-Insights-setup-EKS-quickstart.html`,
      true,
    ),
    daemon: row(
      'partial',
      'yes',
      'no',
      'Instance-level metrics of the container instances; task logs go through FireLens.',
      `${AWS}/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html`,
    ),
    'lambda-extension': row(
      'yes',
      'yes',
      'no',
      'System metrics and one performance log event per invocation, with embedded metric format.',
      `${AWS}/AmazonCloudWatch/latest/monitoring/Lambda-Insights.html`,
    ),
  },
  'agent-otel': {
    'host-agent': row(
      'partial',
      'yes',
      'yes',
      OTEL_NOTE,
      `${AWS}/xray/latest/devguide/xray-services-adot.html`,
      true,
    ),
    daemonset: row(
      'partial',
      'yes',
      'yes',
      OTEL_NOTE,
      `${AWS}/eks/latest/userguide/opentelemetry.html`,
      true,
    ),
    sidecar: row(
      'partial',
      'yes',
      'yes',
      OTEL_NOTE,
      `${AWS}/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS-otel-collector.html`,
      true,
    ),
    daemon: row(
      'partial',
      'yes',
      'yes',
      OTEL_NOTE,
      'https://aws-otel.github.io/docs/setup/ecs',
      true,
    ),
    'lambda-layer': row(
      'partial',
      'partial',
      'yes',
      'Traces by default; metrics and logs are off until you set the exporters.',
      'https://aws-otel.github.io/docs/getting-started/lambda',
    ),
  },
  'agent-fluent-bit': {
    'host-agent': fluentBit(),
    daemonset: fluentBit(),
    sidecar: fluentBit(),
    daemon: fluentBit(),
  },
}

function fluentBit(): SignalRow {
  return row(
    'yes',
    'partial',
    'partial',
    'Logs are its core job; it can also move Prometheus-style metrics and OpenTelemetry traces.',
    FB,
  )
}

export interface SignalReport {
  agentId: AgentId
  mode: AgentMode
  signals: Record<Signal, SignalSupport>
  /** Signals with `yes` or `partial`: what can flow to the backend in this mode. */
  collected: Signal[]
  /** Signals with `yes`: what the agent does with its normal setup. */
  primary: Signal[]
  note: string
  docUrl: string
  assumed: boolean
}

/**
 * REQ-009.6: the signals an agent collects in a mode. Undefined when the vendor has no such mode
 * (Fluent Bit as a Lambda extension).
 */
export function signalsFor(agentId: string, mode: string): SignalReport | undefined {
  if (!isAgentId(agentId)) return undefined
  const found = (SIGNAL_TABLE[agentId] as Record<string, SignalRow | undefined>)[mode]
  if (!found) return undefined
  const signals: Record<Signal, SignalSupport> = {
    logs: found.logs,
    metrics: found.metrics,
    traces: found.traces,
  }
  return {
    agentId,
    mode: mode as AgentMode,
    signals,
    collected: SIGNALS.filter((s) => signals[s] !== 'no'),
    primary: SIGNALS.filter((s) => signals[s] === 'yes'),
    note: found.note,
    docUrl: found.docUrl,
    assumed: found.assumed,
  }
}
