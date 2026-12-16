import { Gauge, Zap } from 'lucide-react'
import { useState } from 'react'
import {
  BOUNDARY_KINDS,
  type BoundaryState,
  COMPONENT_ICON_IDS,
  ComponentIcon,
  ContainerBoundary,
  categoryOf,
  type DiagramScope,
  EDGE_KINDS,
  EdgeSample,
  ExplanationBlock,
  MetricBar,
  MiniDiagram,
  NodeCard,
  StatTile,
  ViolationItem,
} from '@/ui'
import { Caption, Demo, Item, Section } from './parts'

const SCOPES: DiagramScope[] = ['global', 'region', 'vpc', 'az', 'subnet']
const BOUNDARY_STATES: BoundaryState[] = ['default', 'accepting', 'dimmed', 'violation']

function Icons() {
  return (
    <Demo
      title="ComponentIcon"
      note="Every component id from the engineering guide, plus a generic fallback for ids nobody mapped. Colour comes from the category."
    >
      <ul
        aria-label="Component icons"
        className="grid w-full grid-cols-3 gap-2 md:grid-cols-4 lg:grid-cols-6"
      >
        {[
          ...COMPONENT_ICON_IDS.filter(
            (id) =>
              ![
                'server',
                'database',
                'queue',
                'storage',
                'network',
                'cloud',
                'container',
                'rocket',
                'anchor',
              ].includes(id),
          ),
          'unknown-new-component',
        ].map((id) => (
          <li
            key={id}
            className="flex items-center gap-2 rounded-md border border-border bg-surface p-2"
          >
            <ComponentIcon id={id} tile />
            <span className="min-w-0">
              <code className="block truncate text-xs text-fg">{id}</code>
              <span className="block text-xs text-fg-muted">
                {id === 'unknown-new-component' ? 'fallback' : categoryOf(id)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </Demo>
  )
}

function Nodes() {
  return (
    <Demo
      title="NodeCard"
      note="Selection is a ring and halo. Validation uses a dashed border plus an icon. Run state uses a coloured border plus an icon and a word for screen readers."
    >
      <Item label="default">
        <NodeCard componentId="ec2" name="web-1" subtitle="t3.micro" />
      </Item>
      <Item label="selected">
        <NodeCard componentId="ec2" name="web-1" subtitle="t3.micro" selected />
      </Item>
      <Item label="warning (dashed + icon)">
        <NodeCard
          componentId="nat-gateway"
          name="nat-a"
          subtitle="Single AZ"
          validation="warning"
        />
      </Item>
      <Item label="error (dashed + icon)">
        <NodeCard componentId="rds" name="orders-db" subtitle="db.t3.medium" validation="error" />
      </Item>
      <Item label="running: ok">
        <NodeCard
          componentId="alb"
          name="web-alb"
          subtitle="internet-facing"
          run="ok"
          badge="1.2k req/s"
        />
      </Item>
      <Item label="running: warn + utilisation">
        <NodeCard
          componentId="ec2"
          name="web-2"
          subtitle="t3.micro"
          run="warn"
          utilization={0.78}
          badge="78 % CPU"
        />
      </Item>
      <Item label="running: fail + utilisation">
        <NodeCard
          componentId="lambda"
          name="resize"
          subtitle="512 MB"
          run="fail"
          utilization={1.2}
          badge="Throttled"
        />
      </Item>
      <Item label="dimmed">
        <NodeCard componentId="s3" name="assets" subtitle="Standard" dimmed />
      </Item>
      <Item label="other categories">
        <div className="flex gap-3">
          <NodeCard componentId="sqs" name="jobs" subtitle="Standard queue" className="w-40" />
          <NodeCard componentId="cloudfront" name="cdn" subtitle="Distribution" className="w-40" />
          <NodeCard componentId="eks-cluster" name="main" subtitle="k8s 1.31" className="w-40" />
          <NodeCard
            componentId="agent-datadog"
            name="dd-agent"
            subtitle="DaemonSet"
            className="w-40"
          />
        </div>
      </Item>
    </Demo>
  )
}

function Boundaries() {
  return (
    <>
      <Demo
        title="ContainerBoundary: kinds"
        note="Region is dashed and outermost; AZ is dashed blue; VPC is solid brand. Public subnets are warm with a diagonal hatch and a Public tag; private subnets are cool with a dot grid and a Private tag."
      >
        {BOUNDARY_KINDS.map((b) => (
          <Item key={b.kind} label={b.describe}>
            <ContainerBoundary
              kind={b.kind}
              label={b.label}
              meta={
                b.kind.startsWith('subnet')
                  ? '10.0.1.0/24'
                  : b.kind === 'vpc'
                    ? '10.0.0.0/16'
                    : undefined
              }
              className="mt-3 h-28 w-72"
            />
          </Item>
        ))}
      </Demo>
      <Demo
        title="ContainerBoundary: states"
        note="accepting = this container takes the dragged component; dimmed = it does not; violation = a rule is broken inside."
      >
        {BOUNDARY_STATES.map((s) => (
          <Item key={s} label={s}>
            <ContainerBoundary
              kind="subnet-private"
              label="app-subnet"
              meta="10.0.11.0/24"
              state={s}
              className="mt-3 h-28 w-72"
            >
              <NodeCard componentId="ec2" name="web-1" subtitle="t3.micro" className="w-40" />
            </ContainerBoundary>
          </Item>
        ))}
      </Demo>
      <Demo
        title="Edges"
        note="Every edge kind has its own stroke pattern, so a printed or colour-blind view still tells them apart."
      >
        <div className="flex flex-col gap-2 rounded-md border border-border bg-bg p-4">
          {EDGE_KINDS.map((e) => (
            <div key={e.kind} className="flex items-center gap-4">
              <EdgeSample kind={e.kind} label={e.label} className="w-40" />
              <Caption>{e.description}</Caption>
            </div>
          ))}
        </div>
      </Demo>
    </>
  )
}

function Explanations() {
  const [selected, setSelected] = useState('a')
  return (
    <>
      <Demo
        title="ExplanationBlock"
        note="Used for every refusal and every violation: what rule, why AWS works that way, a link to the lesson and to the AWS documentation."
      >
        <div className="flex w-full max-w-3xl flex-col gap-3">
          <ExplanationBlock
            what="An EC2 instance must be launched in a subnet, not directly in a VPC."
            why="An instance gets its network interface, and its private IP address, from a subnet's CIDR range. A VPC alone has no addresses to give."
            lesson={{ lessonId: 'ec2', section: 'how-it-works' }}
            docUrl="https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-vpc.html"
          />
          <ExplanationBlock
            severity="warn"
            what="A NAT gateway in one Availability Zone is a single point of failure."
            why="If that AZ fails, private subnets in other AZs lose outbound internet access. AWS advises one NAT gateway per AZ."
            lesson={{ lessonId: 'nat-gateway', section: 'common-mistakes' }}
            docUrl="https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html"
          />
          <ExplanationBlock
            severity="info"
            what="Route 53 is a global service: it has no Region or subnet."
            assumed
          />
        </div>
      </Demo>
      <Demo
        title="ViolationItem"
        note="A row in the violations list. The row focuses the node on the canvas; the chevron shows the explanation."
      >
        <ul aria-label="Violations" className="flex w-full max-w-3xl flex-col gap-2">
          <ViolationItem
            severity="block"
            what="An EC2 instance must be launched in a subnet."
            why="Instances get their address from a subnet."
            subject="web-1"
            lesson={{ lessonId: 'ec2' }}
            docUrl="https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-vpc.html"
            selected={selected === 'a'}
            onSelect={() => setSelected('a')}
          />
          <ViolationItem
            severity="warn"
            what="Database is not Multi-AZ."
            why="A single instance has no automatic failover."
            subject="orders-db"
            lesson={{ lessonId: 'rds', section: 'common-mistakes' }}
            selected={selected === 'b'}
            onSelect={() => setSelected('b')}
            defaultExpanded
          />
          <ViolationItem
            severity="info"
            what="Subnet has no route table association; the main route table applies."
            subject="app-subnet"
            selected={selected === 'c'}
            onSelect={() => setSelected('c')}
          />
        </ul>
      </Demo>
    </>
  )
}

function Diagrams() {
  return (
    <Demo
      title="MiniDiagram"
      note="Where a component sits, for a lesson's scope. Drawn with the same boundary styles as the canvas."
    >
      <div className="grid w-full grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
        {SCOPES.map((s) => (
          <Item key={s} label={`scope: ${s}`} className="w-full">
            <MiniDiagram
              scope={s}
              className="w-full"
              componentId={
                {
                  global: 'route53',
                  region: 'vpc',
                  vpc: 'internet-gateway',
                  az: 'subnet',
                  subnet: 'nat-gateway',
                }[s]
              }
              componentName={
                {
                  global: 'Route 53',
                  region: 'VPC',
                  vpc: 'Internet gateway',
                  az: 'Subnet',
                  subnet: 'NAT gateway',
                }[s]
              }
              subnetKind="public"
            />
          </Item>
        ))}
      </div>
    </Demo>
  )
}

function Stats() {
  return (
    <Demo
      title="StatTile and MetricBar"
      note="Utilisation turns warn at 70 % and fail at 90 % by default; the icon and the word repeat the colour."
    >
      <div className="grid w-full max-w-4xl grid-cols-1 gap-3 md:grid-cols-3">
        <StatTile
          label="Throughput"
          value="1,240"
          unit="req/s"
          hint="of 5,000 limit"
          icon={<Zap />}
          status="ok"
        />
        <StatTile
          label="p99 latency"
          value="480"
          unit="ms"
          hint="target 300 ms"
          icon={<Gauge />}
          status="warn"
        />
        <StatTile
          label="Error rate"
          value="6.2"
          unit="%"
          hint="first failure at t=02:14"
          status="fail"
        />
      </div>
      <div className="flex w-full max-w-xl flex-col gap-4">
        <MetricBar label="web-1 CPU" value={0.42} caption="2 vCPU" />
        <MetricBar label="web-2 CPU" value={0.78} caption="2 vCPU" />
        <MetricBar label="orders-db connections" value={0.96} valueLabel="480 / 500" />
        <MetricBar label="resize concurrency" value={1.2} valueLabel="1,200 / 1,000" />
      </div>
    </Demo>
  )
}

export function DomainSection() {
  return (
    <Section
      id="domain"
      title="Domain visuals"
      description="Presentational building blocks for the product itself. They do not import the canvas library, so any feature can reuse them."
    >
      <Icons />
      <Nodes />
      <Boundaries />
      <Explanations />
      <Diagrams />
      <Stats />
    </Section>
  )
}
