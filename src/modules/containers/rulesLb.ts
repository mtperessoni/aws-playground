import { evaluateDesign } from '@/core/rules/engine'
import type { Rule, Violation } from '@/core/rules/types'
import serviceRules from '@/modules/services/rules'
import { ex, flag, nameOf } from '@/modules/services/topology'
import { CTR } from './ids'
import { AWS } from './kit'
import { inTreeLoadBalancerServices, plannedDesign } from './loadBalancers'
import { readWorkloads } from './workloads'

const ALB_DOC = `${AWS}/eks/latest/userguide/alb-ingress.html`
const LBC_OVERVIEW_DOC = `${AWS}/eks/latest/userguide/aws-load-balancer-controller.html`
const LBC_DOC =
  'https://kubernetes-sigs.github.io/aws-load-balancer-controller/latest/guide/ingress/annotations/'

/** The services rules that judge a load balancer: placement, subnets, zones, gateway, free addresses. */
const LB_RULE_IDS = new Set([
  'svc.alb.in-vpc',
  'svc.alb.two-azs',
  'svc.alb.internet-gateway',
  'svc.alb.public-subnets',
  'svc.alb.subnet-size',
  'svc.nlb.in-vpc',
  'svc.nlb.subnets',
])
const lbRules = serviceRules.filter((r) => LB_RULE_IDS.has(r.id))

function describeSources(sources: { kind: string; name: string }[]): string {
  return sources.map((s) => `${s.kind} "${s.name}"`).join(', ')
}

const controllerInstalled: Rule = {
  id: 'ctr.lb.controller',
  title: 'Ingresses and load balancer Services need the AWS Load Balancer Controller',
  severity: 'warn',
  docUrl: LBC_OVERVIEW_DOC,
  req: 'REQ-007.4',
  lesson: { lessonId: 'eks-cluster', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    const w = readWorkloads(ctx.design)
    for (const cluster of ctx.index.nodesOfType(CTR.eksCluster)) {
      if (flag(cluster.config, 'loadBalancerController', true)) continue
      const ingresses = w.ingresses.filter(
        (i) => i.clusterId === cluster.id && i.className === 'alb',
      )
      if (ingresses.length === 0) continue
      out.push({
        nodeIds: [cluster.id],
        what: ex(
          'ctr.lb.controller.what',
          '{{name}} has {{count}} Ingress(es) for an ALB but the AWS Load Balancer Controller is off, so no ALB is created.',
          { name: nameOf(cluster), count: ingresses.length },
        ),
        why: ex(
          'ctr.lb.controller.why',
          'An Ingress is only an object in the cluster. The controller watches it and calls the Elastic Load Balancing API; with no controller nothing creates the load balancer.',
        ),
      })
    }
    return out
  },
}

const inTreeService: Rule = {
  id: 'ctr.lb.in-tree-service',
  title: 'A Service of type LoadBalancer needs the AWS Load Balancer Controller to get an NLB',
  severity: 'warn',
  docUrl: LBC_OVERVIEW_DOC,
  req: 'REQ-007.4',
  lesson: { lessonId: 'eks-cluster', section: 'common-mistakes' },
  evaluate(ctx) {
    return inTreeLoadBalancerServices(ctx.design)
      .filter((s) => ctx.index.node(s.clusterId)?.type === CTR.eksCluster)
      .map((s) => ({
        nodeIds: [s.clusterId],
        discriminator: `service:${s.id}`,
        what: ex(
          'ctr.lb.in-tree-service.what',
          'The Service {{name}} is of type LoadBalancer but the AWS Load Balancer Controller is off, so no NLB is created.',
          { name: s.name },
        ),
        why: ex(
          'ctr.lb.in-tree-service.why',
          'Without the controller Kubernetes falls back to its legacy AWS cloud provider, which creates a Classic Load Balancer by default, not an NLB. Turn the controller on in the cluster settings to get an NLB.',
        ),
      }))
  },
}

const noSubnetsRule: Rule = {
  id: 'ctr.lb.subnets',
  title: 'The controller finds a subnet for every load balancer it creates',
  severity: 'warn',
  docUrl: `${AWS}/eks/latest/userguide/network-reqs.html`,
  req: 'REQ-007.4',
  lesson: { lessonId: 'eks-cluster', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const lb of plannedDesign(ctx.design).loadBalancers) {
      if (lb.subnetIds.length > 0) continue
      out.push({
        nodeIds: [lb.clusterId],
        discriminator: lb.id,
        what: ex(
          'ctr.lb.subnets.what',
          'The {{scheme}} {{kind}} for {{sources}} finds no subnet: the VPC has no {{wanted}} subnet with 8 free addresses.',
          {
            scheme: lb.scheme,
            kind: lb.kind.toUpperCase(),
            sources: describeSources(lb.sources),
            wanted: lb.scheme === 'internet-facing' ? 'public' : 'private',
          },
        ),
        why: ex(
          'ctr.lb.subnets.why',
          'The controller puts an internal load balancer in private subnets and an internet-facing one in public subnets, one per Availability Zone, and skips subnets with fewer than 8 free addresses. Add such a subnet, or change the scheme annotation.',
        ),
      })
    }
    return out
  },
}

const fargateIp: Rule = {
  id: 'ctr.lb.fargate-ip-targets',
  title: 'Pods on Fargate are registered with IP targets',
  severity: 'warn',
  docUrl: ALB_DOC,
  req: 'REQ-007.4',
  lesson: { lessonId: 'fargate-profile', section: 'common-mistakes' },
  evaluate(ctx) {
    const out: Violation[] = []
    for (const lb of plannedDesign(ctx.design).loadBalancers) {
      if (!lb.fargateTargets || lb.targetType === 'ip') continue
      out.push({
        nodeIds: [lb.clusterId],
        discriminator: lb.id,
        what: ex(
          'ctr.lb.fargate-ip-targets.what',
          'The {{kind}} for {{sources}} uses instance targets but some of its pods run on Fargate.',
          { kind: lb.kind.toUpperCase(), sources: describeSources(lb.sources) },
        ),
        why: ex(
          'ctr.lb.fargate-ip-targets.why',
          'Instance targets register EC2 nodes. A Fargate pod has no node of yours, so only IP targets can reach it. Set the target type annotation to ip.',
        ),
      })
    }
    return out
  },
}

/** Re-judge each planned load balancer with the services rules and report the findings on the cluster. */
const servicesRules: Rule = {
  id: 'ctr.lb.services-rules',
  title: 'The load balancers a cluster creates obey the load balancer rules',
  severity: 'warn',
  docUrl: LBC_DOC,
  req: 'REQ-007.4',
  lesson: { lessonId: 'eks-cluster', section: 'how-it-works' },
  evaluate(ctx) {
    const { design, loadBalancers } = plannedDesign(ctx.design)
    if (loadBalancers.length === 0) return []
    const byNode = new Map(loadBalancers.map((lb) => [lb.id, lb]))
    const out: Violation[] = []
    for (const f of evaluateDesign(design, lbRules)) {
      const lb = f.nodeIds.map((id) => byNode.get(id)).find((x) => x !== undefined)
      if (!lb) continue
      // The Kubernetes API accepts the object; the controller then fails to create the load
      // balancer, so a refusal of the services module is a warning here.
      out.push({
        severity: 'warn',
        nodeIds: [lb.clusterId, ...f.nodeIds.filter((id) => !byNode.has(id))],
        discriminator: `${f.ruleId}:${lb.id}:${f.key.split('|').pop() ?? ''}`,
        what: ex(
          `ctr.lb.services-rules.${f.ruleId}`,
          'The {{kind}} the controller would create for {{sources}} breaks a load balancer rule: {{rule}}',
          {
            kind: lb.kind.toUpperCase(),
            sources: describeSources(lb.sources),
            rule: f.what.fallback.replace(/\{\{(\w+)\}\}/g, (_m, k: string) =>
              String(f.what.params?.[k] ?? ''),
            ),
          },
        ),
        why: f.why ?? ex(`ctr.lb.services-rules.${f.ruleId}.why`, 'See the load balancer lesson.'),
      })
    }
    return out
  },
}

const rules: Rule[] = [controllerInstalled, inTreeService, noSubnetsRule, fargateIp, servicesRules]

export default rules
