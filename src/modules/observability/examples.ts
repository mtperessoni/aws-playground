import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { asSmallExample } from '@/core/rules/practices'

/** A minimal valid design for one component, offered by the "Try it" button (PRD-005). */
export interface Example {
  componentId: string
  title: string
  build(): Design
}

type Builder = ReturnType<typeof designBuilder>

interface Network {
  region: string
  vpc: string
  subnet: string
}

/**
 * Region > VPC > one AZ > one public subnet with an internet gateway, so an instance with a public
 * address has a path to the vendor. Network config keys follow the network module's contract
 * (docs/trds/TRD-002-rules-engine/README.md).
 */
function publicNetwork(b: Builder): Network {
  const region = b.node('region', { name: 'us-east-1' })
  const vpc = b.node('vpc', { parent: region, name: 'app-vpc', config: { cidr: '10.0.0.0/16' } })
  const az = b.node('az', { parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const subnet = b.node('subnet', {
    parent: az,
    name: 'public-a',
    config: { cidr: '10.0.1.0/24', autoAssignPublicIp: true },
  })
  const igw = b.node('internet-gateway', { parent: vpc, name: 'igw' })
  const routes = b.node('route-table', {
    parent: vpc,
    name: 'public-routes',
    config: {
      main: false,
      routes: [
        { destination: 'local', target: 'local' },
        { destination: '0.0.0.0/0', target: igw },
      ],
    },
  })
  b.edge(subnet, routes, { type: 'association' })
  return { region, vpc, subnet }
}

/** A web server with a public address in the public subnet, the host most examples attach to. */
function webServer(b: Builder, n: Network): string {
  return b.node('ec2', {
    parent: n.subnet,
    name: 'web-1',
    config: { associatePublicIp: true },
  })
}

const examples: Example[] = [
  {
    componentId: 'agent-newrelic',
    title: 'New Relic as a Lambda extension',
    build() {
      const b = designBuilder('New Relic on Lambda')
      const region = b.node('region', { name: 'us-east-1' })
      const fn = b.node('lambda', { parent: region, name: 'orders-handler' })
      const agent = b.node('agent-newrelic', { parent: region, name: 'New Relic' })
      const backend = b.node('backend', {
        name: 'New Relic',
        config: { vendor: 'newrelic', site: 'us' },
      })
      b.edge(agent, fn, { name: 'extension' })
      b.edge(agent, backend, { name: 'telemetry' })
      return b.build()
    },
  },
  {
    componentId: 'agent-datadog',
    title: 'The Datadog Agent on an EC2 instance',
    build() {
      const b = designBuilder('Datadog on EC2')
      const n = publicNetwork(b)
      const web = webServer(b, n)
      const agent = b.node('agent-datadog', { parent: n.subnet, name: 'Datadog Agent' })
      const backend = b.node('backend', {
        name: 'Datadog',
        config: { vendor: 'datadog', site: 'us1' },
      })
      b.edge(agent, web, { name: 'installed on' })
      b.edge(agent, backend, { name: 'telemetry' })
      return b.build()
    },
  },
  {
    componentId: 'agent-cloudwatch',
    title: 'The CloudWatch agent on a private instance with two endpoints',
    build() {
      const b = designBuilder('CloudWatch agent with endpoints')
      const region = b.node('region', { name: 'us-east-1' })
      const vpc = b.node('vpc', {
        parent: region,
        name: 'app-vpc',
        config: { cidr: '10.0.0.0/16' },
      })
      const az = b.node('az', { parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
      const subnet = b.node('subnet', {
        parent: az,
        name: 'private-a',
        config: { cidr: '10.0.2.0/24' },
      })
      const sg = b.node('security-group', {
        parent: vpc,
        name: 'endpoints-sg',
        config: {
          inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.0.0/16' }],
        },
      })
      for (const service of ['monitoring', 'logs']) {
        const endpoint = b.node('vpc-endpoint', {
          parent: subnet,
          name: `${service}-endpoint`,
          config: { type: 'interface', service, privateDns: true },
        })
        b.edge(endpoint, sg, { type: 'security-group' })
      }
      const app = b.node('ec2', { parent: subnet, name: 'app-1' })
      const agent = b.node('agent-cloudwatch', { parent: subnet, name: 'CloudWatch agent' })
      b.edge(agent, app, { name: 'installed on' })
      return b.build()
    },
  },
  {
    componentId: 'agent-otel',
    title: 'The OpenTelemetry Collector shipping to an OTLP backend',
    build() {
      const b = designBuilder('OpenTelemetry Collector on EC2')
      const n = publicNetwork(b)
      const web = webServer(b, n)
      const agent = b.node('agent-otel', { parent: n.subnet, name: 'OTel Collector' })
      const backend = b.node('backend', { name: 'OTLP backend', config: { vendor: 'other' } })
      b.edge(agent, web, { name: 'installed on' })
      b.edge(agent, backend, { name: 'OTLP' })
      return b.build()
    },
  },
  {
    componentId: 'agent-fluent-bit',
    title: 'Fluent Bit sending logs to CloudWatch Logs',
    build() {
      const b = designBuilder('Fluent Bit on EC2')
      const n = publicNetwork(b)
      const web = webServer(b, n)
      const agent = b.node('agent-fluent-bit', { parent: n.subnet, name: 'Fluent Bit' })
      b.edge(agent, web, { name: 'installed on' })
      return b.build()
    },
  },
  {
    componentId: 'backend',
    title: 'A New Relic backend receiving from an instance',
    build() {
      const b = designBuilder('Vendor backend')
      const n = publicNetwork(b)
      const web = webServer(b, n)
      const agent = b.node('agent-newrelic', { parent: n.subnet, name: 'Infrastructure agent' })
      const backend = b.node('backend', {
        name: 'New Relic',
        config: { vendor: 'newrelic', site: 'us' },
      })
      b.edge(agent, web, { name: 'installed on' })
      b.edge(agent, backend, { name: 'telemetry' })
      return b.build()
    },
  },
]

/** Examples open at the `essentials` best-practice level (`core/rules/practices.ts`). */
export default examples.map(asSmallExample)
