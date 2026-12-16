import type { DesignNode } from '@/core/design/schema'
import type { LessonRef, Rule, RuleContext, Violation } from '@/core/rules/types'
import { ex, labelOf, nameOf, type SubnetSelection, vpcOf } from '@/modules/services/topology'

/** Helpers the rule files of this module share. */

export const AWS = 'https://docs.aws.amazon.com'

export function where(parent: DesignNode | undefined): string {
  return parent ? `${labelOf(parent.type)} "${nameOf(parent)}"` : 'the canvas root'
}

export interface PlacementSpec {
  id: string
  type: string
  /** Allowed parent component types; `null` stands for the canvas root. */
  parents: (string | null)[]
  what: string
  why: string
  req: string
  docUrl: string
  lesson: LessonRef
}

/** A blocking rule: the component sits in one of the allowed parents. */
export function placementRule(spec: PlacementSpec): Rule {
  return {
    id: spec.id,
    title: spec.what.replace(', not {{where}}', '').replace(' {{where}}', ''),
    severity: 'block',
    docUrl: spec.docUrl,
    req: spec.req,
    lesson: spec.lesson,
    evaluate({ index }) {
      const out: Violation[] = []
      for (const node of index.nodesOfType(spec.type)) {
        const parent = index.parent(node.id)
        if (spec.parents.includes(parent ? parent.type : null)) continue
        out.push({
          nodeIds: [node.id],
          what: ex(spec.id, spec.what, { where: where(parent), name: nameOf(node) }),
          why: ex(`${spec.id}.why`, spec.why),
        })
      }
      return out
    },
  }
}

/** Unknown subnet ids and subnets of another VPC in a component's list. */
export function listProblems(
  ctx: RuleContext,
  node: DesignNode,
  sel: SubnetSelection,
  key: string,
  subject: string,
): Violation[] {
  const out: Violation[] = []
  if (sel.unknown.length > 0)
    out.push({
      nodeIds: [node.id],
      discriminator: 'unknown-subnet',
      what: ex(`${key}.unknown`, '{{name}} lists {{ids}}, which is not a subnet of this design.', {
        name: nameOf(node),
        ids: sel.unknown.join(', '),
      }),
      why: ex(
        `${key}.unknown.why`,
        `${subject} can only use subnets that exist. Fix the list or add the subnet.`,
      ),
    })
  if (sel.foreign.length > 0) {
    const home = sel.vpc ?? vpcOf(ctx, sel.foreign[0] as DesignNode)
    out.push({
      nodeIds: [node.id],
      discriminator: 'foreign-subnet',
      what: ex(`${key}.vpc`, '{{name}} uses subnets outside its VPC ({{ids}} is not in {{vpc}}).', {
        name: nameOf(node),
        ids: sel.foreign.map(nameOf).join(', '),
        vpc: home ? nameOf(home) : 'its VPC',
      }),
      why: ex(
        `${key}.vpc.why`,
        `${subject} lives in one VPC: every subnet it uses must belong to that VPC, because a VPC is a separate network.`,
      ),
    })
  }
  return out
}

/** A component that needs at least one subnet and has none to use. */
export function noSubnets(
  node: DesignNode,
  sel: SubnetSelection,
  key: string,
  subject: string,
  severity: 'block' | 'warn' = 'block',
): Violation[] {
  if (sel.subnets.length > 0 || sel.unknown.length > 0) return []
  return [
    {
      severity,
      nodeIds: [node.id],
      discriminator: 'no-subnet',
      what: ex(`${key}.none`, '{{name}} has no subnet to use.', { name: nameOf(node) }),
      why: ex(
        `${key}.none.why`,
        `${subject} needs at least one subnet of its VPC. Add subnets (one per Availability Zone), then place it again.`,
      ),
    },
  ]
}
