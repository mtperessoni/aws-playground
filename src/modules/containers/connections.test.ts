import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import { explain } from '@/core/i18n'
import { proposeConnection } from '@/core/rules/proposals'
import { allConnectionEntries, findConnection } from '@/modules/services/connections'
import { CLIENTS_ID, SERVICE_IDS } from '@/modules/services/ids'
import entries from './connections'
import { CONTAINER_IDS, CTR } from './ids'
import { scene } from './testing'

/** A scene with one node of every container component and one of every service, ready to wire. */
function world() {
  const s = scene()
  const eks = s.b.node('eks-cluster', {
    id: 'eks',
    parent: s.vpc,
    config: { subnetIds: [s.privA, s.privB] },
  })
  const ng = s.b.node('eks-node-group', { id: 'ng', parent: eks })
  const fp = s.b.node('fargate-profile', { id: 'fp', parent: eks })
  const ecs = s.b.node('ecs-cluster', { id: 'ecs', parent: s.vpc })
  const svc = s.b.node('ecs-service', {
    id: 'svc',
    parent: ecs,
    config: { subnetIds: [s.privA, s.privB] },
  })
  const nodes: Record<string, string> = {
    [CTR.eksCluster]: eks,
    [CTR.nodeGroup]: ng,
    [CTR.fargateProfile]: fp,
    [CTR.ecsCluster]: ecs,
    [CTR.ecsService]: svc,
  }
  const others: Record<string, string> = {}
  for (const id of SERVICE_IDS) {
    const parent = ['alb', 'nlb', 'auto-scaling-group'].includes(id)
      ? s.vpc
      : ['ec2', 'rds', 'elasticache'].includes(id)
        ? s.privA
        : s.region
    others[id] = s.b.node(id, {
      id: `svc-${id}`,
      parent: id === 'cloudfront' || id === 'route53' ? undefined : parent,
    })
  }
  others[CLIENTS_ID] = s.b.node('clients', { id: 'clients' })
  return { design: s.b.build(), nodes, others }
}

describe('REQ-007.4 the connection pairs of the containers module', () => {
  it('lists every entry with an AWS or controller documentation URL', () => {
    for (const e of entries) {
      expect(e.docUrl).toMatch(
        /^https:\/\/(docs\.aws\.amazon\.com|kubernetes-sigs\.github\.io\/aws-load-balancer-controller)\//,
      )
      expect(CONTAINER_IDS as readonly string[]).toContain(
        e.from === 'alb' || e.from === 'nlb' || e.from === 'sqs' ? e.to : e.from,
      )
    }
    expect(new Set(entries.map((e) => `${e.from}>${e.to}`)).size).toBe(entries.length)
  })

  it('is read by the services matrix', () => {
    const all = allConnectionEntries()
    for (const e of entries) expect(all).toContain(e)
    expect(findConnection('alb', 'eks-cluster')?.integration).toBe('target-group-binding')
    expect(findConnection('ecs-service', 'rds')?.initiator).toBe('source')
    expect(findConnection('sqs', 'ecs-service')?.initiator).toBe('target')
  })

  it('judges every ordered pair between a container component and a service: listed, or refused with the pair named', () => {
    const { design, nodes, others } = world()
    let listed = 0
    let refused = 0
    for (const mine of CONTAINER_IDS) {
      for (const other of Object.keys(others)) {
        for (const [from, to, fromType, toType] of [
          [nodes[mine], others[other], mine, other],
          [others[other], nodes[mine], other, mine],
        ] as const) {
          const verdict = proposeConnection(design, {
            source: from as string,
            target: to as string,
          })
          const entry = findConnection(fromType, toType)
          if (entry) {
            listed++
            expect(
              verdict.blocking.map((f) => `${f.ruleId}`),
              `${fromType}>${toType}`,
            ).not.toContain(
              fromType in others ? `svc.conn.from-${fromType}` : 'svc.conn.from-other',
            )
          } else {
            refused++
            const finding = verdict.blocking.find((f) => f.what.key === 'svc.conn.refused')
            expect(finding, `${fromType}>${toType} is refused`).toBeDefined()
            expect(explain(finding?.what as never)).toContain(`(${fromType})`)
            expect(explain(finding?.what as never)).toContain(`(${toType})`)
          }
        }
      }
    }
    expect(listed).toBe(entries.length)
    expect(refused).toBe(CONTAINER_IDS.length * Object.keys(others).length * 2 - entries.length)
  })

  it('accepts pods calling a database and an ALB sending requests to the cluster', () => {
    const { design, nodes, others } = world()
    expect(
      proposeConnection(design, {
        source: nodes[CTR.eksCluster] as string,
        target: others.rds as string,
      }).allowed,
    ).toBe(true)
    expect(
      proposeConnection(design, {
        source: others.alb as string,
        target: nodes[CTR.eksCluster] as string,
      }).allowed,
    ).toBe(true)
    expect(
      proposeConnection(design, {
        source: others.alb as string,
        target: nodes[CTR.ecsService] as string,
      }).allowed,
    ).toBe(true)
    expect(
      proposeConnection(design, {
        source: others.sqs as string,
        target: nodes[CTR.ecsService] as string,
      }).allowed,
    ).toBe(true)
  })

  it('refuses a database reaching into a cluster, the internet reaching pods directly and capacity calling services', () => {
    const { design, nodes, others } = world()
    expect(
      proposeConnection(design, {
        source: others.rds as string,
        target: nodes[CTR.eksCluster] as string,
      }).allowed,
    ).toBe(false)
    expect(
      proposeConnection(design, {
        source: others.clients as string,
        target: nodes[CTR.eksCluster] as string,
      }).allowed,
    ).toBe(false)
    expect(
      proposeConnection(design, {
        source: nodes[CTR.nodeGroup] as string,
        target: others.rds as string,
      }).allowed,
    ).toBe(false)
    expect(
      proposeConnection(design, {
        source: nodes[CTR.fargateProfile] as string,
        target: others.s3 as string,
      }).allowed,
    ).toBe(false)
  })
})
