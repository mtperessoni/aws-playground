import { type DesignBuilder, designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { asSmallExample } from '@/core/rules/practices'
import { LOCAL, NET } from './config'
import { EDGE_TYPE } from './model'

/** A minimal valid design for one component: the "Try it" button of its lesson (PRD-005). */
export interface Example {
  componentId: string
  title: string
  build(): Design
}

function vpcIn(b: DesignBuilder, cidr = '10.0.0.0/16') {
  const region = b.node(NET.region, { name: 'us-east-1' })
  const vpc = b.node(NET.vpc, { parent: region, name: 'app-vpc', config: { cidr } })
  return { region, vpc }
}

function subnetIn(b: DesignBuilder, vpc: string, zone: string, name: string, cidr: string) {
  const az = b.node(NET.az, { parent: vpc, name: `us-east-1${zone}`, config: { zone } })
  const subnet = b.node(NET.subnet, { parent: az, name, config: { cidr } })
  return { az, subnet }
}

const examples: Example[] = [
  {
    componentId: NET.region,
    title: 'A Region',
    build() {
      const b = designBuilder('Region')
      b.node(NET.region, { name: 'us-east-1' })
      return b.build()
    },
  },
  {
    componentId: NET.az,
    title: 'An Availability Zone in a VPC',
    build() {
      const b = designBuilder('Availability Zone')
      const { vpc } = vpcIn(b)
      b.node(NET.az, { parent: vpc, name: 'us-east-1a', config: { zone: 'a' } })
      return b.build()
    },
  },
  {
    componentId: NET.vpc,
    title: 'A VPC in a Region',
    build() {
      const b = designBuilder('VPC')
      vpcIn(b)
      return b.build()
    },
  },
  {
    componentId: NET.subnet,
    title: 'A subnet in one Availability Zone',
    build() {
      const b = designBuilder('Subnet')
      const { vpc } = vpcIn(b)
      subnetIn(b, vpc, 'a', 'app-subnet', '10.0.1.0/24')
      return b.build()
    },
  },
  {
    componentId: NET.routeTable,
    title: 'A public subnet: its route table sends 0.0.0.0/0 to an internet gateway',
    build() {
      const b = designBuilder('Route table')
      const { vpc } = vpcIn(b)
      const { subnet } = subnetIn(b, vpc, 'a', 'public-a', '10.0.1.0/24')
      const igw = b.node(NET.igw, { parent: vpc, name: 'igw' })
      const rt = b.node(NET.routeTable, {
        parent: vpc,
        name: 'public-routes',
        config: {
          main: false,
          routes: [
            { destination: LOCAL, target: LOCAL },
            { destination: '0.0.0.0/0', target: igw },
          ],
        },
      })
      b.edge(subnet, rt, { type: EDGE_TYPE.association })
      return b.build()
    },
  },
  {
    componentId: NET.igw,
    title: 'An internet gateway attached to a VPC',
    build() {
      const b = designBuilder('Internet gateway')
      const { vpc } = vpcIn(b)
      b.node(NET.igw, { parent: vpc, name: 'igw' })
      return b.build()
    },
  },
  {
    componentId: NET.nat,
    title: 'A zonal NAT gateway in a public subnet, serving a private subnet',
    build() {
      const b = designBuilder('NAT gateway')
      const { vpc } = vpcIn(b)
      const igw = b.node(NET.igw, { parent: vpc, name: 'igw' })
      const pub = subnetIn(b, vpc, 'a', 'public-a', '10.0.1.0/24')
      const nat = b.node(NET.nat, {
        parent: pub.subnet,
        name: 'nat-a',
        config: { mode: 'zonal', elasticIp: true },
      })
      const priv = b.node(NET.subnet, {
        parent: pub.az,
        name: 'private-a',
        config: { cidr: '10.0.2.0/24' },
      })
      const publicRoutes = b.node(NET.routeTable, {
        parent: vpc,
        name: 'public-routes',
        config: {
          main: false,
          routes: [
            { destination: LOCAL, target: LOCAL },
            { destination: '0.0.0.0/0', target: igw },
          ],
        },
      })
      const privateRoutes = b.node(NET.routeTable, {
        parent: vpc,
        name: 'private-routes',
        config: {
          main: false,
          routes: [
            { destination: LOCAL, target: LOCAL },
            { destination: '0.0.0.0/0', target: nat },
          ],
        },
      })
      b.edge(pub.subnet, publicRoutes, { type: EDGE_TYPE.association })
      b.edge(priv, privateRoutes, { type: EDGE_TYPE.association })
      return b.build()
    },
  },
  {
    componentId: NET.sg,
    title: 'A security group that allows HTTPS in and everything out',
    build() {
      const b = designBuilder('Security group')
      const { vpc } = vpcIn(b)
      b.node(NET.sg, {
        parent: vpc,
        name: 'web-sg',
        config: {
          description: 'Allow HTTPS from the VPC',
          inbound: [{ protocol: 'tcp', fromPort: 443, toPort: 443, cidr: '10.0.0.0/16' }],
          outbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }],
        },
      })
      return b.build()
    },
  },
  {
    componentId: NET.endpoint,
    title: 'A gateway endpoint that gives a subnet private access to S3',
    build() {
      const b = designBuilder('VPC endpoint')
      const { vpc } = vpcIn(b)
      const { subnet } = subnetIn(b, vpc, 'a', 'private-a', '10.0.2.0/24')
      const rt = b.node(NET.routeTable, {
        parent: vpc,
        name: 'private-routes',
        config: { main: false },
      })
      const endpoint = b.node(NET.endpoint, {
        parent: vpc,
        name: 's3-endpoint',
        config: { type: 'gateway', service: 's3' },
      })
      b.edge(subnet, rt, { type: EDGE_TYPE.association })
      b.edge(endpoint, rt, { type: EDGE_TYPE.association })
      return b.build()
    },
  },
  {
    componentId: NET.peering,
    title: 'Two VPCs with different address ranges, peered',
    build() {
      const b = designBuilder('VPC peering')
      const region = b.node(NET.region, { name: 'us-east-1' })
      const a = b.node(NET.vpc, { parent: region, name: 'vpc-a', config: { cidr: '10.0.0.0/16' } })
      const c = b.node(NET.vpc, { parent: region, name: 'vpc-b', config: { cidr: '10.1.0.0/16' } })
      const peering = b.node(NET.peering, { parent: region, name: 'a-to-b' })
      b.edge(peering, a, { type: EDGE_TYPE.peering })
      b.edge(peering, c, { type: EDGE_TYPE.peering })
      return b.build()
    },
  },
]

/** Examples open at the `essentials` best-practice level (`core/rules/practices.ts`). */
export default examples.map(asSmallExample)
