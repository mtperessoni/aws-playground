// @vitest-environment node
import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { designBuilder } from '@/core/design/builder'
import type { Design } from '@/core/design/schema'
import { terraformAvailable, terraformFmtCheck } from '@/core/terraform/__tests__/tfFmt'
import { exportDesign } from '@/core/terraform/export'
import examples from './examples'
import { CONTAINER_IDS } from './ids'
import mappers from './terraform'

function main(design: Design): { ok: boolean; text: string; types: string[]; errors: string[] } {
  const result = exportDesign(design)
  const text = result.files.find((f) => f.path === 'main.tf')?.content ?? ''
  return {
    ok: result.ok,
    text,
    types: [...text.matchAll(/^resource "(\w+)"/gm)].map((m) => m[1] as string),
    errors: result.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message),
  }
}

const example = (id: string, title?: RegExp) => {
  const found = examples.find((e) => e.componentId === id && (!title || title.test(e.title)))
  if (!found) throw new Error(`no example for ${id}`)
  return found.build()
}

describe('REQ-010.2 the containers module maps every component', () => {
  it('has one mapper per container component id', () => {
    expect(mappers.map((m) => m.componentId).sort()).toEqual([...CONTAINER_IDS].sort())
  })

  it.each(examples.map((e) => [e.title, e] as const))('%s exports without errors', (_t, e) => {
    const r = main(e.build())
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
  })
})

describe('EKS mappings', () => {
  it('maps a cluster, its node group and a Fargate profile to the EKS resources and their IAM roles', () => {
    const b = designBuilder('eks')
    const region = b.node('region', { name: 'us-east-1' })
    const vpc = b.node('vpc', { parent: region, config: { cidr: '10.0.0.0/16' } })
    const a = b.node('az', { parent: vpc, config: { zone: 'a' } })
    const z = b.node('az', { parent: vpc, config: { zone: 'b' } })
    const s1 = b.node('subnet', { parent: a, config: { cidr: '10.0.1.0/24' } })
    const s2 = b.node('subnet', { parent: z, config: { cidr: '10.0.2.0/24' } })
    const cluster = b.node('eks-cluster', { parent: vpc, config: { subnetIds: [s1, s2] } })
    b.node('eks-node-group', {
      parent: cluster,
      config: { subnetIds: [s1, s2], instanceType: 'm7g.large', capacityType: 'spot' },
    })
    b.node('fargate-profile', {
      parent: cluster,
      config: { subnetIds: [s1, s2], namespace: 'prod', labels: 'app=web' },
    })
    const r = main(b.build())
    expect(r.errors).toEqual([])
    expect(r.types).toEqual(
      expect.arrayContaining([
        'aws_eks_cluster',
        'aws_eks_node_group',
        'aws_eks_fargate_profile',
        'aws_iam_role',
      ]),
    )
    expect(r.text).toContain('AmazonEKSClusterPolicy')
    expect(r.text).toContain('AmazonEKSWorkerNodePolicy')
    expect(r.text).toContain('AmazonEKSFargatePodExecutionRolePolicy')
    expect(r.text).toMatch(/capacity_type[ ]+= "SPOT"/)
    expect(r.text).toContain('AL2023_ARM_64_STANDARD')
    expect(r.text).toMatch(/app[ ]+= "web"/)
  })

  it('refuses the export of a cluster whose subnets are in one AZ (REQ-007.1)', () => {
    const b = designBuilder('eks')
    const region = b.node('region', { name: 'us-east-1' })
    const vpc = b.node('vpc', { parent: region, config: { cidr: '10.0.0.0/16' } })
    const a = b.node('az', { parent: vpc, config: { zone: 'a' } })
    const s1 = b.node('subnet', { parent: a, config: { cidr: '10.0.1.0/24' } })
    b.node('eks-cluster', { parent: vpc, config: { subnetIds: [s1] } })
    const result = exportDesign(b.build())
    expect(result.ok).toBe(false)
    expect(result.violations.map((v) => v.ruleId)).toContain('ctr.eks.two-azs')
  })
})

describe('ECS mappings', () => {
  it('maps a Fargate service to a task definition, a service and an execution role', () => {
    const r = main(example('ecs-service'))
    expect(r.types).toEqual(
      expect.arrayContaining([
        'aws_ecs_cluster',
        'aws_ecs_cluster_capacity_providers',
        'aws_ecs_task_definition',
        'aws_ecs_service',
        'aws_lb_target_group',
        'aws_lb_listener_rule',
      ]),
    )
    expect(r.text).toMatch(/network_mode[ ]+= "awsvpc"/)
    expect(r.text).toMatch(/launch_type[ ]+= "FARGATE"/)
    expect(r.text).toContain('target_type')
    expect(r.text).toContain('"ip"')
  })

  it('maps EC2 capacity to an Auto Scaling group and a capacity provider', () => {
    const r = main(example('ecs-cluster', /EC2/))
    expect(r.types).toEqual(
      expect.arrayContaining([
        'aws_launch_template',
        'aws_autoscaling_group',
        'aws_ecs_capacity_provider',
      ]),
    )
    expect(r.text).toContain(
      '/aws/service/ecs/optimized-ami/amazon-linux-2023/recommended/image_id',
    )
    expect(r.text).toMatch(/launch_type[ ]+= "EC2"/)
    expect(r.text).toMatch(/network_mode[ ]+= "bridge"/)
  })

  it('adds Application Auto Scaling when the service scales (REQ-007.9 data)', () => {
    const d = example('ecs-service')
    const svc = d.nodes.find((n) => n.type === 'ecs-service')
    if (svc) svc.config = { ...svc.config, scalingMetric: 'memory', minCount: 2, maxCount: 8 }
    const r = main(d)
    expect(r.types).toEqual(
      expect.arrayContaining(['aws_appautoscaling_target', 'aws_appautoscaling_policy']),
    )
    expect(r.text).toContain('ECSServiceAverageMemoryUtilization')
  })

  it('writes no credential, account id or password', () => {
    for (const e of examples) {
      const result = exportDesign(e.build())
      expect(result.diagnostics.filter((d) => d.code === 'forbidden-content')).toEqual([])
    }
  })
})

describe.skipIf(!terraformAvailable)('terraform fmt', () => {
  it('prints container examples fmt-clean', () => {
    for (const e of examples) {
      const result = exportDesign(e.build())
      expect(terraformFmtCheck(result.files), e.title).toEqual([])
    }
    // One terraform process per example: allow for a loaded machine (the assertion is unchanged).
  }, 60_000)
})
