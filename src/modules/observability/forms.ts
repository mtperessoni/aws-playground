import type { JsonObject } from '@/core/json'
import { type AgentId, type AgentMode, type HostKind, isAgentId } from './ids'

/**
 * The agent form per host (REQ-009.1, REQ-009.2): which way each of the five agents runs on each
 * kind of compute, as a data table with the install doc of every cell. Pure functions over it
 * answer the palette ("what does New Relic become on Lambda?") and the placement rules.
 *
 * Verified on 2026-12-16: DaemonSets do not run on Fargate (EKS Fargate considerations), the ECS
 * DAEMON scheduling strategy does not support Fargate (ECS service options), Lambda extensions are
 * offered by partners and by AWS (Lambda extensions partners).
 */

export interface AgentForm {
  agentId: AgentId
  hostKind: HostKind
  /** The form shown by default and used when the agent's `mode` is `auto`. */
  mode: AgentMode
  /** Every mode the vendor supports on this host (`mode` first). */
  modes: AgentMode[]
  /** What the learner sees in the palette, for example `New Relic Lambda extension`. */
  label: string
  summary: string
  /** The vendor's or AWS's install page for this form. */
  docUrl: string
}

interface FormSpec {
  mode: AgentMode
  /** Other modes the vendor supports on the same host. */
  also?: AgentMode[]
  label: string
  summary: string
  docUrl: string
}

const NR = 'https://docs.newrelic.com/docs'
const DD = 'https://docs.datadoghq.com'
const AWS = 'https://docs.aws.amazon.com'
const FB = 'https://docs.fluentbit.io/manual'
const ADOT = 'https://aws-otel.github.io/docs'

const NR_K8S = `${NR}/kubernetes-pixie/kubernetes-integration/installation/kubernetes-integration-install-configure/`
const NR_ECS = `${NR}/infrastructure/elastic-container-service-integration/installation/install-ecs-integration/`

const FORMS: Record<AgentId, Partial<Record<HostKind, FormSpec>>> = {
  'agent-newrelic': {
    ec2: {
      mode: 'host-agent',
      label: 'New Relic infrastructure agent',
      summary: 'A package installed on the instance that reports host metrics and forwards logs.',
      docUrl: `${NR}/infrastructure/install-infrastructure-agent/linux-installation/install-infrastructure-monitoring-agent-linux/`,
    },
    'eks-ec2': {
      mode: 'daemonset',
      also: ['sidecar'],
      label: 'New Relic Kubernetes integration (DaemonSet)',
      summary: 'One infrastructure agent pod on every EC2 node of the cluster.',
      docUrl: NR_K8S,
    },
    'eks-fargate': {
      mode: 'sidecar',
      label: 'New Relic infrastructure sidecar',
      summary:
        'An agent container added to each pod, because Fargate has no nodes to run a DaemonSet on.',
      docUrl: NR_K8S,
    },
    'ecs-ec2': {
      mode: 'daemon',
      also: ['sidecar'],
      label: 'New Relic ECS integration (daemon service)',
      summary: 'One infrastructure agent task on every container instance of the cluster.',
      docUrl: NR_ECS,
    },
    'ecs-fargate': {
      mode: 'sidecar',
      label: 'New Relic infrastructure sidecar',
      summary:
        'An agent container added to each task definition, because Fargate has no instances.',
      docUrl: NR_ECS,
    },
    lambda: {
      mode: 'lambda-extension',
      label: 'New Relic Lambda extension',
      summary: 'A Lambda layer that runs next to the function and sends its telemetry on.',
      docUrl: `${NR}/serverless-function-monitoring/aws-lambda-monitoring/get-started/monitoring-aws-lambda-serverless-monitoring/`,
    },
  },
  'agent-datadog': {
    ec2: {
      mode: 'host-agent',
      label: 'Datadog Agent',
      summary: 'A service installed on the instance that collects host metrics, logs and traces.',
      docUrl: `${DD}/agent/`,
    },
    'eks-ec2': {
      mode: 'daemonset',
      also: ['sidecar'],
      label: 'Datadog Agent DaemonSet',
      summary: 'One Agent pod on every EC2 node, installed with the Helm chart or the Operator.',
      docUrl: `${DD}/containers/kubernetes/installation/`,
    },
    'eks-fargate': {
      mode: 'sidecar',
      label: 'Datadog Agent sidecar',
      summary: 'An Agent container injected into each pod, because Fargate cannot run DaemonSets.',
      docUrl: `${DD}/integrations/eks_fargate/`,
    },
    'ecs-ec2': {
      mode: 'daemon',
      also: ['sidecar'],
      label: 'Datadog Agent daemon service',
      summary: 'One Agent task on every container instance, run as an ECS daemon service.',
      docUrl: `${DD}/containers/amazon_ecs/`,
    },
    'ecs-fargate': {
      mode: 'sidecar',
      label: 'Datadog Agent sidecar',
      summary: 'An Agent container in each task definition, because Fargate has no instances.',
      docUrl: `${DD}/integrations/ecs_fargate/`,
    },
    lambda: {
      mode: 'lambda-extension',
      label: 'Datadog Lambda extension',
      summary: 'A Lambda layer that collects logs, metrics and traces next to the function.',
      docUrl: `${DD}/serverless/libraries_integrations/extension/`,
    },
  },
  'agent-cloudwatch': {
    ec2: {
      mode: 'host-agent',
      label: 'CloudWatch agent',
      summary:
        'A package installed on the instance that sends metrics, logs and traces to CloudWatch.',
      docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/install-CloudWatch-Agent-on-EC2-Instance.html`,
    },
    'eks-ec2': {
      mode: 'daemonset',
      label: 'CloudWatch agent DaemonSet (Container Insights)',
      summary:
        'One CloudWatch agent pod on every EC2 node, collecting node and pod metrics and logs.',
      docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Container-Insights-setup-EKS-quickstart.html`,
    },
    'ecs-ec2': {
      mode: 'daemon',
      label: 'CloudWatch agent daemon service',
      summary: 'One CloudWatch agent task on every container instance, for instance-level metrics.',
      docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS-instancelevel.html`,
    },
    lambda: {
      mode: 'lambda-extension',
      label: 'CloudWatch Lambda Insights extension',
      summary:
        'A Lambda layer that sends system metrics and one performance log event per invocation.',
      docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Lambda-Insights.html`,
    },
  },
  'agent-otel': {
    ec2: {
      mode: 'host-agent',
      label: 'OpenTelemetry Collector (ADOT)',
      summary:
        'The AWS distribution of the OpenTelemetry Collector, run as a service on the instance.',
      docUrl: `${ADOT}/setup/ec2`,
    },
    'eks-ec2': {
      mode: 'daemonset',
      also: ['sidecar'],
      label: 'OpenTelemetry Collector DaemonSet',
      summary: 'One collector pod on every EC2 node, installed with the ADOT add-on.',
      docUrl: `${AWS}/eks/latest/userguide/opentelemetry.html`,
    },
    'eks-fargate': {
      mode: 'sidecar',
      label: 'OpenTelemetry Collector sidecar',
      summary: 'A collector container in each pod, the way Container Insights covers Fargate.',
      docUrl: `${ADOT}/getting-started/container-insights/eks-fargate`,
    },
    'ecs-ec2': {
      mode: 'daemon',
      also: ['sidecar'],
      label: 'OpenTelemetry Collector daemon service',
      summary: 'One collector task on every container instance, or a sidecar in the task.',
      docUrl: `${ADOT}/setup/ecs`,
    },
    'ecs-fargate': {
      mode: 'sidecar',
      label: 'OpenTelemetry Collector sidecar',
      summary: 'A collector container in each task definition.',
      docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS-otel-collector.html`,
    },
    lambda: {
      mode: 'lambda-layer',
      label: 'ADOT Lambda layer',
      summary:
        'A layer with an embedded agent that instruments the function and exports its traces.',
      docUrl: `${ADOT}/getting-started/lambda`,
    },
  },
  'agent-fluent-bit': {
    ec2: {
      mode: 'host-agent',
      label: 'Fluent Bit',
      summary: 'A light log shipper installed on the instance from the Fluent Bit package.',
      docUrl: `${FB}/installation/downloads/linux`,
    },
    'eks-ec2': {
      mode: 'daemonset',
      also: ['sidecar'],
      label: 'Fluent Bit DaemonSet',
      summary: 'One Fluent Bit pod on every EC2 node, reading the container logs of the node.',
      docUrl: `${FB}/installation/downloads/kubernetes`,
    },
    'eks-fargate': {
      mode: 'sidecar',
      label: 'Fargate built-in log router (Fluent Bit)',
      summary:
        'Fargate runs a managed Fluent Bit next to each pod; you configure it with a ConfigMap.',
      docUrl: `${AWS}/eks/latest/userguide/fargate-logging.html`,
    },
    'ecs-ec2': {
      mode: 'sidecar',
      also: ['daemon'],
      label: 'Fluent Bit through FireLens (sidecar)',
      summary: 'A log router container in the task, configured by FireLens.',
      docUrl: `${AWS}/AmazonECS/latest/developerguide/using_firelens.html`,
    },
    'ecs-fargate': {
      mode: 'sidecar',
      label: 'Fluent Bit through FireLens (sidecar)',
      summary: 'A log router container in the task, configured by FireLens.',
      docUrl: `${AWS}/AmazonECS/latest/developerguide/using_firelens.html`,
    },
  },
}

/** Why an agent has no form on a host kind (shown in the refusal and in the palette). */
const NO_FORM: Record<AgentId, Partial<Record<HostKind, { reason: string; docUrl: string }>>> = {
  'agent-newrelic': {},
  'agent-datadog': {},
  'agent-cloudwatch': {
    'eks-fargate': {
      reason:
        'Fargate cannot run DaemonSets, and AWS covers Container Insights on EKS Fargate with the OpenTelemetry (ADOT) collector, not with the CloudWatch agent.',
      docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html`,
    },
    'ecs-fargate': {
      reason:
        'Fargate has no container instances for the CloudWatch agent daemon service. AWS collects Fargate task metrics with an OpenTelemetry collector sidecar and sends logs with FireLens.',
      docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/deploy-container-insights-ECS.html`,
    },
  },
  'agent-otel': {},
  'agent-fluent-bit': {
    lambda: {
      reason:
        'Lambda has no Fluent Bit extension: function logs go to CloudWatch Logs on their own, and the Lambda extensions of the vendors and of AWS ship telemetry instead.',
      docUrl: `${AWS}/lambda/latest/dg/extensions-api-partners.html`,
    },
  },
}

const HOST_KIND_LABEL: Record<HostKind, string> = {
  ec2: 'an EC2 instance',
  'eks-ec2': 'EKS nodes on EC2',
  'eks-fargate': 'EKS on Fargate',
  'ecs-ec2': 'ECS on EC2',
  'ecs-fargate': 'ECS on Fargate',
  lambda: 'a Lambda function',
}

export function hostKindLabel(kind: HostKind): string {
  return HOST_KIND_LABEL[kind]
}

/**
 * The runtime of a host component, from its type and config. `launchType` (`ec2` or `fargate`) is
 * read from ECS clusters and services; without it an ECS host is taken to be on EC2, and an EKS
 * cluster on EC2 nodes. Returns undefined for a component that is not compute.
 */
export function hostKindOf(hostType: string, hostConfig: JsonObject = {}): HostKind | undefined {
  switch (hostType) {
    case 'ec2':
    case 'auto-scaling-group':
      return 'ec2'
    case 'lambda':
      return 'lambda'
    case 'eks-cluster':
    case 'eks-node-group':
      return 'eks-ec2'
    case 'fargate-profile':
      return 'eks-fargate'
    case 'ecs-cluster':
    case 'ecs-service':
      return String(hostConfig.launchType ?? '').toLowerCase() === 'fargate'
        ? 'ecs-fargate'
        : 'ecs-ec2'
    default:
      return undefined
  }
}

/** The agent form on a host kind, or undefined when the vendor has none there. */
export function agentFormOn(agentId: string, kind: HostKind): AgentForm | undefined {
  if (!isAgentId(agentId)) return undefined
  const spec = FORMS[agentId][kind]
  if (!spec) return undefined
  return {
    agentId,
    hostKind: kind,
    mode: spec.mode,
    modes: [spec.mode, ...(spec.also ?? [])],
    label: spec.label,
    summary: spec.summary,
    docUrl: spec.docUrl,
  }
}

/**
 * REQ-009.1: the form an agent takes on a host component, for example `agentFormFor('lambda',
 * 'agent-newrelic')` is the New Relic Lambda extension. Undefined when the host is not compute or
 * the agent has no form there (Fluent Bit on Lambda).
 */
export function agentFormFor(
  hostType: string,
  agentId: string,
  hostConfig: JsonObject = {},
): AgentForm | undefined {
  const kind = hostKindOf(hostType, hostConfig)
  return kind ? agentFormOn(agentId, kind) : undefined
}

/** Every agent that has a form on the host, in palette order. */
export function agentFormsFor(hostType: string, hostConfig: JsonObject = {}): AgentForm[] {
  const kind = hostKindOf(hostType, hostConfig)
  if (!kind) return []
  return (Object.keys(FORMS) as AgentId[]).flatMap((id) => agentFormOn(id, kind) ?? [])
}

export function noFormReason(
  agentId: string,
  kind: HostKind,
): { reason: string; docUrl: string } | undefined {
  return isAgentId(agentId) ? NO_FORM[agentId][kind] : undefined
}

/** The doc that backs the placement rule of an agent on a host kind. */
export function formDocUrl(agentId: string, kind: HostKind): string | undefined {
  return agentFormOn(agentId, kind)?.docUrl ?? noFormReason(agentId, kind)?.docUrl
}
