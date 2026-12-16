import { designBuilder } from '../design/builder'
import type { Design } from '../design/schema'

/**
 * A full highly available web design built from the real components: Route 53, an ALB over two
 * AZs, an Auto Scaling group in private subnets, a Multi-AZ RDS database, ElastiCache, and one
 * NAT gateway per AZ. Used by the Terraform export tests and `validate-terraform.mjs --ha`; call
 * it after `@/core/bootstrap` has registered the modules.
 */
export function haWebDesign(): Design {
  const b = designBuilder('HA web application')
  const region = b.node('region', {
    id: 'region',
    name: 'us-east-1',
    config: { code: 'us-east-1' },
  })
  const vpc = b.node('vpc', {
    id: 'vpc',
    parent: region,
    name: 'app-vpc',
    config: { cidr: '10.0.0.0/16' },
  })
  const azA = b.node('az', { id: 'az-a', parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
  const azB = b.node('az', { id: 'az-b', parent: vpc, name: 'us-east-1b', config: { zone: 'b' } })
  const pubA = b.node('subnet', {
    id: 'pub-a',
    parent: azA,
    name: 'public-a',
    config: { cidr: '10.0.1.0/24', autoAssignPublicIp: true },
  })
  const pubB = b.node('subnet', {
    id: 'pub-b',
    parent: azB,
    name: 'public-b',
    config: { cidr: '10.0.2.0/24', autoAssignPublicIp: true },
  })
  const privA = b.node('subnet', {
    id: 'priv-a',
    parent: azA,
    name: 'private-a',
    config: { cidr: '10.0.11.0/24' },
  })
  const privB = b.node('subnet', {
    id: 'priv-b',
    parent: azB,
    name: 'private-b',
    config: { cidr: '10.0.12.0/24' },
  })
  const igw = b.node('internet-gateway', { id: 'igw', parent: vpc, name: 'igw' })
  const natA = b.node('nat-gateway', {
    id: 'nat-a',
    parent: pubA,
    name: 'nat-a',
    config: { mode: 'zonal', elasticIp: true },
  })
  const natB = b.node('nat-gateway', {
    id: 'nat-b',
    parent: pubB,
    name: 'nat-b',
    config: { mode: 'zonal', elasticIp: true },
  })
  const local = { destination: 'local', target: 'local' }
  const rtPublic = b.node('route-table', {
    id: 'rt-public',
    parent: vpc,
    name: 'public-routes',
    config: { main: false, routes: [local, { destination: '0.0.0.0/0', target: igw }] },
  })
  const rtPrivA = b.node('route-table', {
    id: 'rt-private-a',
    parent: vpc,
    name: 'private-routes-a',
    config: { main: false, routes: [local, { destination: '0.0.0.0/0', target: natA }] },
  })
  const rtPrivB = b.node('route-table', {
    id: 'rt-private-b',
    parent: vpc,
    name: 'private-routes-b',
    config: { main: false, routes: [local, { destination: '0.0.0.0/0', target: natB }] },
  })
  for (const [subnet, table] of [
    [pubA, rtPublic],
    [pubB, rtPublic],
    [privA, rtPrivA],
    [privB, rtPrivB],
  ] as const) {
    b.edge(subnet, table, { type: 'association' })
  }

  const sgAlb = b.node('security-group', {
    id: 'sg-alb',
    parent: vpc,
    name: 'alb-sg',
    config: {
      description: 'HTTPS from the internet',
      inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '0.0.0.0/0' }],
      outbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }],
    },
  })
  const sgApp = b.node('security-group', {
    id: 'sg-app',
    parent: vpc,
    name: 'app-sg',
    config: {
      description: 'HTTP from the load balancer',
      inbound: [{ protocol: 'tcp', fromPort: 80, toPort: 80, securityGroupId: sgAlb }],
      outbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }],
    },
  })
  const sgDb = b.node('security-group', {
    id: 'sg-db',
    parent: vpc,
    name: 'db-sg',
    config: {
      description: 'PostgreSQL from the app tier',
      inbound: [{ protocol: 'tcp', fromPort: 5432, toPort: 5432, securityGroupId: sgApp }],
      outbound: [],
    },
  })
  const sgCache = b.node('security-group', {
    id: 'sg-cache',
    parent: vpc,
    name: 'cache-sg',
    config: {
      description: 'Valkey from the app tier',
      inbound: [{ protocol: 'tcp', fromPort: 6379, toPort: 6379, securityGroupId: sgApp }],
      outbound: [],
    },
  })

  const alb = b.node('alb', {
    id: 'alb',
    parent: vpc,
    name: 'web-alb',
    config: { scheme: 'internet-facing', subnetIds: [pubA, pubB] },
  })
  const asg = b.node('auto-scaling-group', {
    id: 'asg',
    parent: vpc,
    name: 'web-fleet',
    config: { subnetIds: [privA, privB], minSize: 2, desiredCapacity: 2, maxSize: 6 },
  })
  const db = b.node('rds', {
    id: 'db',
    parent: privA,
    name: 'orders-db',
    config: { multiAz: true, subnetIds: [privA, privB], standbySubnetId: privB },
  })
  const cache = b.node('elasticache', {
    id: 'cache',
    parent: privA,
    name: 'sessions',
    config: { nodeCount: 2, subnetIds: [privA, privB] },
  })
  const dns = b.node('route53', { id: 'dns', name: 'example.com' })

  b.edge(alb, sgAlb, { type: 'security-group' })
  b.edge(asg, sgApp, { type: 'security-group' })
  b.edge(db, sgDb, { type: 'security-group' })
  b.edge(cache, sgCache, { type: 'security-group' })
  b.edge(dns, alb)
  b.edge(alb, asg)
  b.edge(asg, db)
  b.edge(asg, cache)
  return b.build()
}
