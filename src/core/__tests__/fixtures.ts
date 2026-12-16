import { z } from 'zod'
import type { ComponentDefinition } from '../catalog/types'
import { createDesign } from '../design/design'
import type { Design, DesignNode } from '../design/schema'
import type { Rule } from '../rules/types'

export const testComponents: ComponentDefinition[] = ['region', 'vpc', 'subnet', 'ec2'].map(
  (id) => ({
    id,
    category: id === 'ec2' ? 'compute' : 'network',
    label: id.toUpperCase(),
    aliases: [],
    summary: id,
    icon: id,
    container: id !== 'ec2',
    defaultSize: { width: 300, height: 200 },
    defaultConfig: {},
    configSchema: z.object({}).loose() as unknown as ComponentDefinition['configSchema'],
    settings: [],
  }),
)

export function node(id: string, type: string, parentId: string | null = null): DesignNode {
  return { id, type, parentId, position: { x: 10, y: 10 }, name: id, config: {} }
}

export function sampleDesign(): Design {
  return {
    ...createDesign('Sample'),
    nodes: [
      node('r', 'region'),
      node('v', 'vpc', 'r'),
      node('s', 'subnet', 'v'),
      node('i', 'ec2', 's'),
    ],
    edges: [],
  }
}

/** EC2 may live only in a subnet. */
export const ec2InSubnet: Rule = {
  id: 'test.ec2.in-subnet',
  title: 'EC2 in a subnet',
  severity: 'block',
  docUrl: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/using-vpc.html',
  evaluate: ({ design, index }) =>
    design.nodes
      .filter((n) => n.type === 'ec2' && index.parent(n.id)?.type !== 'subnet')
      .map((n) => ({
        nodeIds: [n.id],
        what: { key: 'test.ec2', fallback: 'EC2 must be launched in a subnet' },
      })),
}
