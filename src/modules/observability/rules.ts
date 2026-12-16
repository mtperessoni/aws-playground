import type { DesignNode } from '@/core/design/schema'
import type { Explanation, LessonRef, Rule, RuleContext, Violation } from '@/core/rules/types'
import { analyzeAllEgress, type EgressProblem } from './egress'
import { agentFormOn, hostKindLabel, noFormReason } from './forms'
import { type AgentId, BACKEND_ID, type HostKind, isAgentId, isHostId, MODE_AUTO } from './ids'
import { type Attachment, agentNodes, attachmentsOf, backendsOf, nameOf, str } from './topology'

/**
 * Observability rules (PRD-009). Placement is "which agent form runs on which compute"
 * (REQ-009.2); egress is "can the host ship the data" (REQ-009.3). Everything is a pure rule over
 * the design, so the canvas refuses what AWS and the vendors do not support and warns about what
 * cannot work yet. The attachment model is documented in docs/adr/0014-observability-agents.md.
 */

const AWS = 'https://docs.aws.amazon.com'
const LAMBDA_PARTNERS = `${AWS}/lambda/latest/dg/extensions-api-partners.html`
const EKS_FARGATE = `${AWS}/eks/latest/userguide/fargate.html`
const ECS_SERVICE_OPTIONS = `${AWS}/AmazonECS/latest/developerguide/ecs_service-options.html`

const ex = (key: string, fallback: string, params?: Explanation['params']): Explanation => ({
  key,
  fallback,
  params,
})

const lesson = (lessonId: string, section?: LessonRef['section']): LessonRef => ({
  lessonId,
  section,
})

/** A function that yields the agent nodes and the attachments of every agent of a design. */
function eachAttachment(
  ctx: RuleContext,
  fn: (agent: DesignNode & { type: AgentId }, att: Attachment) => Violation | undefined,
): Violation[] {
  const out: Violation[] = []
  for (const agent of agentNodes(ctx.index)) {
    for (const att of attachmentsOf(ctx.index, agent)) {
      const v = fn(agent, att)
      if (v) out.push(v)
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// REQ-009.2: placement
// ---------------------------------------------------------------------------------------------

/** The backend is the vendor's cloud, so it is drawn outside every Region. */
const backendPlacement: Rule = {
  id: 'obs.backend.placement',
  title: 'A vendor backend sits outside AWS',
  severity: 'block',
  docUrl: 'https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/',
  assumed: true,
  req: 'REQ-009.2',
  lesson: lesson('backend', 'what-it-is'),
  evaluate: ({ index }) =>
    index.nodesOfType(BACKEND_ID).flatMap((n) =>
      n.parentId === null
        ? []
        : [
            {
              nodeIds: [n.id],
              what: ex(
                'obs.backend.placement.what',
                '{{name}} is a vendor backend, so it cannot be placed inside a Region, a VPC or a subnet.',
                { name: nameOf(n) },
              ),
              why: ex(
                'obs.backend.placement.why',
                'A vendor such as New Relic or Datadog runs its own platform outside your AWS account. Draw it beside the Region; the agent reaches it over the internet or through PrivateLink.',
              ),
            },
          ],
    ),
}

/** Edges that touch an agent: agent to host, agent to backend, nothing else. */
const attachTarget: Rule = {
  id: 'obs.attach.target',
  title: 'An agent runs on compute and ships to a backend',
  severity: 'block',
  docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html`,
  req: 'REQ-009.2',
  lesson: lesson('compare-observability-agents'),
  evaluate({ index, design }) {
    const out: Violation[] = []
    for (const e of design.edges) {
      const source = index.node(e.source)
      const target = index.node(e.target)
      if (!source || !target) continue
      const sourceIsAgent = isAgentId(source.type)
      const targetIsAgent = isAgentId(target.type)
      if (sourceIsAgent && (isHostId(target.type) || target.type === BACKEND_ID)) continue
      if (!sourceIsAgent && !targetIsAgent) continue
      if (sourceIsAgent) {
        out.push({
          nodeIds: [source.id, target.id],
          edgeIds: [e.id],
          discriminator: 'target',
          what: ex(
            'obs.attach.target.what',
            '{{agent}} cannot be attached to {{target}} ({{type}}): an agent runs only on compute (EC2, an Auto Scaling group, EKS, ECS or Lambda).',
            { agent: nameOf(source), target: nameOf(target), type: target.type },
          ),
          why: ex(
            'obs.attach.target.why',
            'An agent is software, and it needs somewhere to run. Managed data stores and queues give you no host to install it on; their metrics reach CloudWatch from AWS itself, or you read them with an integration.',
          ),
        })
      } else {
        out.push({
          nodeIds: [target.id, source.id],
          edgeIds: [e.id],
          discriminator: 'direction',
          what: ex(
            'obs.attach.direction.what',
            'An edge into {{agent}} from {{source}} is the wrong way round: draw it from the agent to its host.',
            { agent: nameOf(target), source: nameOf(source) },
          ),
          why: ex(
            'obs.attach.direction.why',
            'The agent is installed on the host and sends telemetry out, so the edge starts at the agent.',
          ),
        })
      }
    }
    return out
  },
}

type ModeProblem = 'fargate-daemonset' | 'fargate-daemon' | 'lambda' | 'no-form' | 'mode'

/** Why an attachment is not a supported form, or undefined when it is. */
function modeProblem(agent: DesignNode, kind: HostKind): ModeProblem | undefined {
  const form = agentFormOn(agent.type, kind)
  if (!form) return kind === 'lambda' ? 'lambda' : 'no-form'
  const chosen = str(agent.config, 'mode', MODE_AUTO)
  if (chosen === MODE_AUTO || form.modes.some((m) => m === chosen)) return undefined
  if (chosen === 'daemonset' && kind === 'eks-fargate') return 'fargate-daemonset'
  if (chosen === 'daemon' && kind === 'ecs-fargate') return 'fargate-daemon'
  return kind === 'lambda' ? 'lambda' : 'mode'
}

function modeRule(
  problem: ModeProblem,
  id: string,
  title: string,
  docUrl: string,
  build: (agent: DesignNode, att: Attachment) => { what: Explanation; why: Explanation },
): Rule {
  return {
    id,
    title,
    severity: 'block',
    docUrl,
    req: 'REQ-009.2',
    lesson: lesson('compare-observability-agents'),
    evaluate: (ctx) =>
      eachAttachment(ctx, (agent, att) => {
        if (modeProblem(agent, att.hostKind) !== problem) return undefined
        return {
          nodeIds: [agent.id, att.host.id],
          edgeIds: [att.edgeId],
          discriminator: problem,
          ...build(agent, att),
        }
      }),
  }
}

const daemonsetOnFargate = modeRule(
  'fargate-daemonset',
  'obs.attach.daemonset-fargate',
  'A DaemonSet does not run on EKS Fargate',
  EKS_FARGATE,
  (agent, att) => ({
    what: ex(
      'obs.attach.daemonset-fargate.what',
      '{{agent}} cannot run as a DaemonSet on {{host}}: EKS Fargate does not run DaemonSets.',
      { agent: nameOf(agent), host: nameOf(att.host) },
    ),
    why: ex(
      'obs.attach.daemonset-fargate.why',
      'Every Fargate pod is its own isolated node, so there is no shared node for a DaemonSet pod to land on. AWS tells you to run the daemon as a sidecar container in each pod instead.',
    ),
  }),
)

const daemonOnFargate = modeRule(
  'fargate-daemon',
  'obs.attach.daemon-fargate',
  'An ECS daemon service does not run on Fargate',
  ECS_SERVICE_OPTIONS,
  (agent, att) => ({
    what: ex(
      'obs.attach.daemon-fargate.what',
      '{{agent}} cannot run as an ECS daemon service on {{host}}: Fargate does not support the DAEMON scheduling strategy.',
      { agent: nameOf(agent), host: nameOf(att.host) },
    ),
    why: ex(
      'obs.attach.daemon-fargate.why',
      'The daemon strategy places one task on each container instance, and Fargate has no instances of yours. Add the agent as a sidecar container in the task definition.',
    ),
  }),
)

const lambdaForm = modeRule(
  'lambda',
  'obs.attach.lambda-form',
  'On Lambda an agent is a vendor extension, Lambda Insights or the ADOT layer',
  LAMBDA_PARTNERS,
  (agent, att) => {
    const none = noFormReason(agent.type, 'lambda')
    return {
      what: ex(
        'obs.attach.lambda-form.what',
        '{{agent}} cannot be installed on the Lambda function {{host}} in the mode it has.',
        { agent: nameOf(agent), host: nameOf(att.host) },
      ),
      why: ex(
        'obs.attach.lambda-form.why',
        none?.reason ??
          'A function has no server to install a package on. Its observability runs as a Lambda extension (Datadog, New Relic, CloudWatch Lambda Insights) or as a layer such as the ADOT layer.',
      ),
    }
  },
)

const noForm = modeRule(
  'no-form',
  'obs.attach.no-form',
  'Each agent has a form only where its vendor supports it',
  `${AWS}/AmazonCloudWatch/latest/monitoring/Container-Insights-EKS-otel.html`,
  (agent, att) => ({
    what: ex(
      'obs.attach.no-form.what',
      '{{agent}} has no supported form on {{host}} ({{where}}).',
      {
        agent: nameOf(agent),
        host: nameOf(att.host),
        where: hostKindLabel(att.hostKind),
      },
    ),
    why: ex(
      'obs.attach.no-form.why',
      noFormReason(agent.type, att.hostKind)?.reason ??
        'The vendor documents no way to run this agent on that compute.',
    ),
  }),
)

const wrongMode = modeRule(
  'mode',
  'obs.attach.mode',
  'An agent runs in a mode its host supports',
  `${AWS}/eks/latest/userguide/fargate.html`,
  (agent, att) => {
    const form = agentFormOn(agent.type, att.hostKind)
    return {
      what: ex(
        'obs.attach.mode.what',
        '{{agent}} cannot run as a {{mode}} on {{host}} ({{where}}).',
        {
          agent: nameOf(agent),
          mode: str(agent.config, 'mode'),
          host: nameOf(att.host),
          where: hostKindLabel(att.hostKind),
        },
      ),
      why: ex(
        'obs.attach.mode.why',
        'On this compute the supported forms are: {{modes}}. Set the mode to auto to use the default.',
        { modes: form?.modes.join(', ') ?? 'none' },
      ),
    }
  },
)

/** An agent drawn on several hosts: one agent node is one installation. */
const singleHost: Rule = {
  id: 'obs.attach.single-host',
  title: 'An agent node stands for one installation',
  severity: 'warn',
  docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html`,
  assumed: true,
  req: 'REQ-009.2',
  lesson: lesson('compare-observability-agents'),
  evaluate: ({ index }) =>
    agentNodes(index).flatMap((agent) => {
      const hosts = attachmentsOf(index, agent)
      if (hosts.length < 2) return []
      return [
        {
          nodeIds: [agent.id, ...hosts.map((h) => h.host.id)],
          edgeIds: hosts.map((h) => h.edgeId),
          what: ex(
            'obs.attach.single-host.what',
            '{{agent}} is attached to {{count}} hosts. Draw one agent per host.',
            { agent: nameOf(agent), count: hosts.length },
          ),
          why: ex(
            'obs.attach.single-host.why',
            'An agent is installed on each host (one process, one DaemonSet pod per node, one sidecar per pod), and each installation ships and costs on its own. The playground models that as one node per host.',
          ),
        },
      ]
    }),
}

const duplicate: Rule = {
  id: 'obs.attach.duplicate',
  title: 'One agent of a kind per host',
  severity: 'warn',
  docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html`,
  assumed: true,
  req: 'REQ-009.2',
  lesson: lesson('compare-observability-agents', undefined),
  evaluate({ index }) {
    const byHost = new Map<string, DesignNode[]>()
    for (const agent of agentNodes(index)) {
      for (const att of attachmentsOf(index, agent)) {
        const key = `${att.host.id}|${agent.type}`
        byHost.set(key, [...(byHost.get(key) ?? []), agent])
      }
    }
    const out: Violation[] = []
    for (const [key, agents] of byHost) {
      if (agents.length < 2) continue
      const hostId = key.split('|')[0] as string
      out.push({
        nodeIds: [hostId, ...agents.map((a) => a.id)],
        what: ex(
          'obs.attach.duplicate.what',
          '{{host}} has {{count}} agents of the same kind ({{agent}}).',
          {
            host: nameOf(index.node(hostId) as DesignNode),
            count: agents.length,
            agent: nameOf(agents[0] as DesignNode),
          },
        ),
        why: ex(
          'obs.attach.duplicate.why',
          'Two copies of one agent collect the same signals twice: double the overhead and double the data you pay to ship.',
        ),
      })
    }
    return out
  },
}

const unattached: Rule = {
  id: 'obs.attach.unattached',
  title: 'An agent is attached to a host',
  severity: 'warn',
  docUrl: `${AWS}/AmazonCloudWatch/latest/monitoring/Install-CloudWatch-Agent.html`,
  assumed: true,
  req: 'REQ-009.2',
  lesson: lesson('compare-observability-agents'),
  evaluate: ({ index }) =>
    agentNodes(index).flatMap((agent) =>
      attachmentsOf(index, agent).length > 0
        ? []
        : [
            {
              nodeIds: [agent.id],
              what: ex(
                'obs.attach.unattached.what',
                '{{agent}} is not attached to a host yet: draw an edge from it to the instance, node group, task or function it runs on.',
                { agent: nameOf(agent) },
              ),
              why: ex(
                'obs.attach.unattached.why',
                'An agent that runs nowhere collects nothing. The host also decides which form the agent takes and which network path its data has to find.',
              ),
            },
          ],
    ),
}

// ---------------------------------------------------------------------------------------------
// The destination: backends and vendors
// ---------------------------------------------------------------------------------------------

/** What each agent can ship to: a vendor-specific agent ships to its own vendor only. */
const OWN_VENDOR: Partial<Record<AgentId, 'datadog' | 'newrelic' | 'aws'>> = {
  'agent-datadog': 'datadog',
  'agent-newrelic': 'newrelic',
  'agent-cloudwatch': 'aws',
}

const backendVendor: Rule = {
  id: 'obs.backend.vendor',
  title: 'A vendor agent ships to its own vendor',
  severity: 'warn',
  docUrl: 'https://docs.datadoghq.com/agent/',
  assumed: true,
  req: 'REQ-009.3',
  lesson: lesson('backend', 'common-mistakes'),
  evaluate: ({ index }) =>
    agentNodes(index).flatMap((agent) => {
      const own = OWN_VENDOR[agent.type]
      if (!own) return []
      return backendsOf(index, agent).flatMap((backend) => {
        const vendor = str(backend.config, 'vendor', 'other')
        const matches = vendor === own || vendor === 'other'
        if (own !== 'aws' && matches) return []
        const edge = index.edgesFrom(agent.id).find((e) => e.target === backend.id)
        return [
          {
            nodeIds: [agent.id, backend.id],
            edgeIds: edge ? [edge.id] : [],
            what:
              own === 'aws'
                ? ex(
                    'obs.backend.vendor.cloudwatch.what',
                    '{{agent}} ships to CloudWatch only, so {{backend}} will receive nothing from it.',
                    { agent: nameOf(agent), backend: nameOf(backend) },
                  )
                : ex(
                    'obs.backend.vendor.what',
                    '{{agent}} ships to {{own}}, but {{backend}} is a {{vendor}} backend.',
                    { agent: nameOf(agent), backend: nameOf(backend), own, vendor },
                  ),
            why: ex(
              'obs.backend.vendor.why',
              'A vendor agent speaks its vendor intake protocol. To reach another backend use the OpenTelemetry Collector or Fluent Bit, which can ship to many.',
            ),
          },
        ]
      })
    }),
}

/** Agents that must say where they ship: a backend node, unless they ship to CloudWatch. */
function needsBackend(agent: DesignNode): boolean {
  switch (agent.type) {
    case 'agent-cloudwatch':
      return false
    case 'agent-otel':
      return str(agent.config, 'exporter', 'otlp') !== 'aws'
    case 'agent-fluent-bit':
      return str(agent.config, 'output', 'cloudwatch-logs') === 'backend'
    default:
      return true
  }
}

const noBackend: Rule = {
  id: 'obs.backend.missing',
  title: 'An agent that ships to a vendor has a backend drawn',
  severity: 'warn',
  docUrl: 'https://docs.newrelic.com/docs/new-relic-solutions/get-started/networks/',
  assumed: true,
  req: 'REQ-009.4',
  lesson: lesson('backend', 'how-it-works'),
  evaluate: ({ index }) =>
    agentNodes(index).flatMap((agent) =>
      attachmentsOf(index, agent).length > 0 &&
      needsBackend(agent) &&
      backendsOf(index, agent).length === 0
        ? [
            {
              nodeIds: [agent.id],
              what: ex(
                'obs.backend.missing.what',
                '{{agent}} has no backend drawn: draw an edge from it to the vendor backend it ships to.',
                { agent: nameOf(agent) },
              ),
              why: ex(
                'obs.backend.missing.why',
                'The backend node is where the telemetry ends up, and the simulation draws the flow to it. Without one the playground assumes the internet.',
              ),
            },
          ]
        : [],
    ),
}

// ---------------------------------------------------------------------------------------------
// REQ-009.3: egress
// ---------------------------------------------------------------------------------------------

function egressRule(
  id: string,
  title: string,
  docUrl: string,
  ref: LessonRef,
  pick: (p: EgressProblem) => boolean,
): Rule {
  return {
    id,
    title,
    severity: 'warn',
    docUrl,
    req: 'REQ-009.3',
    lesson: ref,
    evaluate: ({ design }) =>
      analyzeAllEgress(design).flatMap((result) =>
        result.problems.filter(pick).map((p) => ({
          nodeIds: p.nodeIds,
          discriminator: `${p.kind}:${p.vendor ?? ''}`,
          what: ex(
            `${id}.what`,
            '{{agent}} on {{host}} cannot ship data to {{destination}}. Missing hop: {{hop}}',
            {
              agent: nameOf(design.nodes.find((n) => n.id === result.agentId) as DesignNode),
              host: nameOf(design.nodes.find((n) => n.id === result.hostId) as DesignNode),
              destination: result.destination,
              hop: p.missingHop,
            },
          ),
          why: ex(`${id}.why`, p.why),
        })),
      ),
  }
}

const egressInternet = egressRule(
  'obs.egress.internet',
  'An agent host has a path to its backend',
  'https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html',
  lesson('nat-gateway', 'how-it-works'),
  (p) => p.kind === 'internet',
)

const egressDatadog = egressRule(
  'obs.egress.privatelink-datadog',
  'Datadog PrivateLink exists for some sites and Regions',
  'https://docs.datadoghq.com/agent/guide/private-link/',
  lesson('agent-datadog', 'common-mistakes'),
  (p) => p.vendor === 'datadog',
)

const egressNewRelic = egressRule(
  'obs.egress.privatelink-newrelic',
  'New Relic PrivateLink exists in some Regions',
  'https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/',
  lesson('agent-newrelic', 'common-mistakes'),
  (p) => p.vendor === 'newrelic',
)

const egressCloudWatch = egressRule(
  'obs.egress.cloudwatch-endpoints',
  'Private CloudWatch egress needs an interface endpoint per service',
  'https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html',
  lesson('agent-cloudwatch', 'common-mistakes'),
  (p) => p.kind === 'aws-endpoints',
)

const rules: Rule[] = [
  backendPlacement,
  attachTarget,
  daemonsetOnFargate,
  daemonOnFargate,
  lambdaForm,
  noForm,
  wrongMode,
  singleHost,
  duplicate,
  unattached,
  backendVendor,
  noBackend,
  egressInternet,
  egressDatadog,
  egressNewRelic,
  egressCloudWatch,
]

export default rules
