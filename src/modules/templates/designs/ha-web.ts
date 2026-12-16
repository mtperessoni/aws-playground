import { designBuilder } from '@/core/design/builder'
import { defineTemplate } from '../define'
import { attach, defaultRoute, region, securityGroup, subnet, vpc, zone } from '../network'

/**
 * The classic highly available web tier: DNS, a load balancer, a fleet that scales across two
 * zones, a cache and a Multi-AZ database, with one NAT gateway per zone for outbound traffic.
 */
export default defineTemplate({
  id: 'ha-web',
  name: 'Highly available web app',
  level: 'intermediate',
  description:
    'Route 53 sends users to an Application Load Balancer, which spreads requests over an Auto Scaling group running in two Availability Zones. A Multi-AZ RDS database holds the data, ElastiCache answers repeated reads, and one NAT gateway per zone lets the private servers reach the internet. Losing a server or a whole zone no longer takes the site down.',
  nextTemplateId: 'serverless-api',
  build() {
    const b = designBuilder('Highly available web app')
    const users = b.node('clients', { id: 'users', name: 'Users' })
    const dns = b.node('route53', {
      id: 'dns',
      name: 'example.com',
      config: { zoneName: 'example.com', zoneType: 'public' },
    })
    const reg = region(b)
    const net = vpc(b, reg, 'web-vpc')
    const azA = zone(b, net, 'a')
    const azB = zone(b, net, 'b')
    const pubA = subnet(b, azA, 'public-a', 'public-a', '10.0.1.0/24', { publicIp: true })
    const pubB = subnet(b, azB, 'public-b', 'public-b', '10.0.2.0/24', { publicIp: true })
    const privA = subnet(b, azA, 'private-a', 'private-a', '10.0.11.0/24')
    const privB = subnet(b, azB, 'private-b', 'private-b', '10.0.12.0/24')

    const igw = b.node('internet-gateway', { id: 'igw', parent: net, name: 'igw' })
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
    defaultRoute(b, net, 'rt-public', 'public-routes', igw, [pubA, pubB])
    defaultRoute(b, net, 'rt-private-a', 'private-routes-a', natA, [privA])
    defaultRoute(b, net, 'rt-private-b', 'private-routes-b', natB, [privB])

    const sgAlb = securityGroup(b, net, 'sg-alb', 'alb-sg', 'HTTPS from the internet', [
      { port: 443, note: 'HTTPS from anywhere' },
    ])
    const sgApp = securityGroup(
      b,
      net,
      'sg-app',
      'app-sg',
      'Application port from the load balancer',
      [{ port: 8080, from: sgAlb, note: 'App traffic from the load balancer only' }],
    )
    const sgData = securityGroup(b, net, 'sg-data', 'data-sg', 'Database and cache from the app', [
      { port: 5432, from: sgApp, note: 'PostgreSQL from the app tier' },
      { port: 6379, from: sgApp, note: 'Valkey from the app tier' },
    ])

    const alb = b.node('alb', {
      id: 'alb',
      parent: net,
      name: 'web-alb',
      config: {
        scheme: 'internet-facing',
        subnetIds: [pubA, pubB],
        listenerProtocol: 'HTTPS',
        listenerPort: 443,
        deletionProtection: true,
        dropInvalidHeaders: true,
        accessLogsBucketId: 'access-logs',
      },
    })
    b.node('s3', {
      id: 'access-logs',
      parent: reg,
      name: 'access-logs',
      config: { storageClass: 'STANDARD', versioning: true, staticWebsite: false },
    })
    const fleet = b.node('auto-scaling-group', {
      id: 'web-fleet',
      parent: net,
      name: 'web-fleet',
      config: {
        subnetIds: [privA, privB],
        instanceType: 't4g.micro',
        minSize: 2,
        desiredCapacity: 2,
        maxSize: 10,
        healthCheckType: 'elb',
        scalingMetric: 'cpu',
        targetValue: 60,
      },
    })
    const cache = b.node('elasticache', {
      id: 'cache',
      parent: privA,
      name: 'session-cache',
      config: {
        engine: 'valkey',
        nodeType: 'cache.t3.micro',
        nodeCount: 2,
        subnetIds: [privA, privB],
      },
    })
    const db = b.node('rds', {
      id: 'db',
      parent: privA,
      name: 'orders-db',
      config: {
        engine: 'postgres',
        instanceClass: 'db.t3.micro',
        multiAz: true,
        subnetIds: [privA, privB],
        standbySubnetId: privB,
        deletionProtection: true,
      },
    })
    const agent = b.node('agent-cloudwatch', {
      id: 'cw-agent',
      parent: net,
      name: 'CloudWatch agent',
    })
    b.edge(agent, fleet, { id: 'e-agent-fleet', name: 'installed on' })

    attach(b, alb, sgAlb)
    attach(b, fleet, sgApp)
    attach(b, cache, sgData)
    attach(b, db, sgData)

    b.edge(users, dns, { id: 'e-users-dns' })
    b.edge(dns, alb, { id: 'e-dns-alb' })
    b.edge(alb, fleet, { id: 'e-alb-fleet', config: { port: 8080 } })
    b.edge(fleet, cache, { id: 'e-fleet-cache', config: { port: 6379 } })
    b.edge(fleet, db, { id: 'e-fleet-db', config: { port: 5432 } })
    return b.build()
  },
  tour: [
    {
      nodeId: 'dns',
      why: 'Route 53 turns the name users type into the address of the load balancer; it is a global service with no network interface in your VPC, so it needs no subnet, and neither does the regional S3 bucket that keeps the access logs.',
      lesson: { lessonId: 'route53', section: 'how-it-works' },
    },
    {
      nodeId: 'alb',
      why: 'The load balancer is the single public entry point: it is drawn on the VPC rather than in one subnet because it runs its nodes in public-a and public-b, and it spreads requests over the healthy servers of both zones.',
      lesson: { lessonId: 'alb', section: 'how-it-works' },
    },
    {
      nodeId: 'web-fleet',
      why: 'The Auto Scaling group is drawn on the VPC because it spans private-a and private-b, yet every EC2 instance it launches lives in one of those private subnets, spread across both zones, with more added when the CPU climbs.',
      lesson: { lessonId: 'auto-scaling-group', section: 'how-it-works' },
    },
    {
      nodeId: 'cache',
      why: 'ElastiCache answers repeated reads from memory so most requests never reach the database; like everything with a network interface it lives in a subnet, and its subnet group spreads the nodes over private-a and private-b.',
      lesson: { lessonId: 'elasticache', section: 'when-to-use' },
    },
    {
      nodeId: 'db',
      why: 'RDS Multi-AZ runs the primary in private-a and keeps a synchronous standby in private-b, in the other zone, so the data survives the loss of a whole Availability Zone.',
      lesson: { lessonId: 'rds', section: 'how-it-works' },
    },
  ],
  load: {
    targetRps: 8_000,
    shape: 'ramp',
    durationSeconds: 120,
    entryNodeId: 'users',
    work: { readRatio: 0.9, payloadKb: 8, cpuMs: 2, dbQueries: 3, cacheHitRatio: 0.5 },
    rationale:
      'Eight thousand light requests per second is easy for the fleet once it scales out, but every cache miss still costs the database three queries.',
  },
  expected: {
    summary:
      'The load balancer and the fleet scale out and hold, so the bottleneck moves to the database: it runs out of connections before anything else gives way.',
    firstFailure: {
      nodeId: 'db',
      componentId: 'rds',
      cause:
        'Database connections: a db.t3.micro allows only a small number of connections, and the cache misses of 8,000 requests per second need far more.',
    },
  },
})
