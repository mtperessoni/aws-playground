import { designBuilder } from '@/core/design/builder'
import { defineTemplate } from '../define'
import { attach, defaultRoute, region, securityGroup, subnet, vpc, zone } from '../network'

/**
 * One web server on one EC2 instance in one public subnet: the smallest design that serves the
 * internet, and the baseline every later template improves on.
 */
export default defineTemplate({
  id: 'single-ec2',
  name: 'Single EC2 web server',
  level: 'beginner',
  description:
    'One virtual server in one public subnet of a VPC, reachable from the internet through an internet gateway and guarded by a security group. It is the simplest way to put a web page online, and it shows why one server is also a single point of failure and a hard ceiling on traffic.',
  nextTemplateId: 'ha-web',
  build() {
    const b = designBuilder('Single EC2 web server')
    const users = b.node('clients', { id: 'users', name: 'Users' })
    const reg = region(b)
    const net = vpc(b, reg, 'web-vpc')
    const az = zone(b, net, 'a')
    const pub = subnet(b, az, 'public-a', 'public-a', '10.0.1.0/24', { publicIp: true })
    const igw = b.node('internet-gateway', { id: 'igw', parent: net, name: 'igw' })
    defaultRoute(b, net, 'rt-public', 'public-routes', igw, [pub])
    const sg = securityGroup(b, net, 'sg-web', 'web-sg', 'HTTP and HTTPS from the internet', [
      { port: 80, note: 'HTTP from anywhere' },
      { port: 443, note: 'HTTPS from anywhere' },
    ])
    const web = b.node('ec2', {
      id: 'web',
      parent: pub,
      name: 'web-server',
      config: { instanceType: 't3.micro', associatePublicIp: true },
    })
    attach(b, web, sg)
    b.edge(users, web, { id: 'e-users-web', config: { port: 443 } })
    // A first, deliberately small design: it follows the practices that matter at any size. The
    // production ones (no single point of failure, telemetry) are what the next step adds.
    b.extension('bestPractices', { level: 'essentials' })
    return b.build()
  },
  tour: [
    {
      nodeId: 'igw',
      why: 'The internet gateway is the door between your VPC and the internet, so without it nobody can reach the server.',
      lesson: { lessonId: 'internet-gateway', section: 'how-it-works' },
    },
    {
      nodeId: 'rt-public',
      why: 'This route table sends all outside traffic to the internet gateway, and that route is what makes the subnet public.',
      lesson: { lessonId: 'route-table', section: 'how-it-works' },
    },
    {
      nodeId: 'sg-web',
      why: 'The security group is the instance firewall: it lets web traffic in on ports 80 and 443 and nothing else.',
      lesson: { lessonId: 'security-group', section: 'how-it-works' },
    },
    {
      nodeId: 'web',
      why: 'The EC2 instance runs the web server, and it is the only place your code runs, so everything depends on it.',
      lesson: { lessonId: 'ec2', section: 'when-not-to-use' },
    },
  ],
  load: {
    targetRps: 1_000_000,
    shape: 'ramp',
    durationSeconds: 60,
    entryNodeId: 'users',
    work: { readRatio: 0.9, payloadKb: 4, cpuMs: 20, dbQueries: 0, cacheHitRatio: 0 },
    rationale:
      'A million requests per second ramping up over a minute, each costing 20 ms of CPU, is far more than one small instance can serve.',
  },
  expected: {
    summary:
      'The single instance saturates its CPU almost at once: it can serve a few hundred requests per second, its queue grows and requests start timing out long before the ramp ends.',
    firstFailure: {
      nodeId: 'web',
      componentId: 'ec2',
      cause:
        'CPU saturation: arrivals pass the instance service rate (about 2 vCPUs divided by 20 ms), the queue grows and requests time out.',
    },
  },
})
