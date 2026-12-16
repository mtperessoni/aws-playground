import type { DesignNode } from '../design/schema'
import type { JsonValue } from '../json'
import { call, type HclExpr, list, obj, resource, str, type TfBlock, tpl } from './hcl'
import type { MapContext } from './mapper'
import { sanitizeIdentifier } from './names'

/**
 * Small helpers shared by the module mappers: tolerant `config` readers (a saved file may hold
 * anything), AWS-style names, and IAM building blocks.
 */

export function cfgString(node: DesignNode, key: string, fallback: string): string {
  const v = node.config[key]
  return typeof v === 'string' && v !== '' ? v : fallback
}

export function cfgNumber(node: DesignNode, key: string, fallback: number): number {
  const v = node.config[key]
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

export function cfgBool(node: DesignNode, key: string, fallback: boolean): boolean {
  const v = node.config[key]
  return typeof v === 'boolean' ? v : fallback
}

/** A list of node ids: a JSON array, or a comma or space separated string (the settings form). */
export function cfgIds(node: DesignNode, key: string): string[] {
  const v: JsonValue | undefined = node.config[key]
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string' && x !== '')
  if (typeof v === 'string') return v.split(/[\s,]+/).filter(Boolean)
  return []
}

/**
 * The zone letter of an AZ node. The network module stores `a`..`f`; a full name such as
 * `us-east-1a` is accepted too. `undefined` when there is none.
 */
export function zoneLetter(az: DesignNode | undefined): string | undefined {
  const raw = az ? cfgString(az, 'zone', '') : ''
  const m = /([a-z])$/.exec(raw)
  return m ? m[1] : undefined
}

/** `${var.region}<zone>`: the availability zone name as an expression. */
export function zoneExpr(ctx: MapContext, zone: string | undefined): HclExpr | undefined {
  return zone ? tpl(ctx.region, zone) : undefined
}

/** A lowercase hyphenated name for AWS resources that do not accept underscores. */
export function awsName(ctx: MapContext, nodeId?: string, max = 40): string {
  return ctx.name(nodeId).replace(/_/g, '-').slice(0, max).replace(/-+$/, '')
}

export function slug(text: string, fallback = 'x'): string {
  return sanitizeIdentifier(text, fallback).replace(/_/g, '-')
}

// ---- IAM -------------------------------------------------------------------------------------

export const AWS_MANAGED = (name: string, path = '') => `arn:aws:iam::aws:policy/${path}${name}`

export function assumeRolePolicy(servicePrincipal: string): HclExpr {
  return call(
    'jsonencode',
    obj({
      Version: str('2012-10-17'),
      Statement: list(
        obj({
          Effect: str('Allow'),
          Action: str('sts:AssumeRole'),
          Principal: obj({ Service: str(servicePrincipal) }),
        }),
      ),
    }),
  )
}

export interface PolicyStatement {
  actions: string[]
  resources: HclExpr[]
}

export function policyDocument(statements: PolicyStatement[]): HclExpr {
  return call(
    'jsonencode',
    obj({
      Version: str('2012-10-17'),
      Statement: list(
        ...statements.map((s) =>
          obj({
            Effect: str('Allow'),
            Action: list(...s.actions.map(str)),
            Resource: list(...s.resources),
          }),
        ),
      ),
    }),
  )
}

export interface RoleSpec {
  /** Suffix of the role's resource name (`role`). */
  suffix: string
  service: string
  /** Names under `arn:aws:iam::aws:policy/`, e.g. `service-role/AWSLambdaBasicExecutionRole`. */
  managed?: string[]
  statements?: PolicyStatement[]
  /** An instance profile is created too (EC2 and Auto Scaling). */
  instanceProfile?: boolean
}

export interface RoleBlocks {
  blocks: TfBlock[]
  /** `aws_iam_role.<name>.arn` */
  arn: HclExpr
  /** `aws_iam_role.<name>.name` */
  name: HclExpr
  profileName?: HclExpr
}

/** An IAM role for the node being mapped, with its managed policies and one inline policy. */
export function iamRole(ctx: MapContext, spec: RoleSpec): RoleBlocks {
  const roleName = ctx.name(ctx.node.id, spec.suffix)
  const blocks: TfBlock[] = [
    resource('aws_iam_role', roleName, {
      name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
      assume_role_policy: assumeRolePolicy(spec.service),
      tags: ctx.tags(),
    }),
  ]
  const role = ctx.ref(ctx.node.id, 'aws_iam_role', 'name', spec.suffix)
  ;(spec.managed ?? []).forEach((managed) => {
    const attachment = ctx.name(
      ctx.node.id,
      `${spec.suffix}_${slug(managed.split('/').pop() ?? managed, 'policy').replace(/-/g, '_')}`,
    )
    blocks.push(
      resource('aws_iam_role_policy_attachment', attachment, {
        role,
        policy_arn: str(AWS_MANAGED(managed)),
      }),
    )
  })
  if (spec.statements && spec.statements.length > 0) {
    blocks.push(
      resource('aws_iam_role_policy', ctx.name(ctx.node.id, `${spec.suffix}_access`), {
        name_prefix: str('access-'),
        role,
        policy: policyDocument(spec.statements),
      }),
    )
  }
  let profileName: HclExpr | undefined
  if (spec.instanceProfile) {
    const profile = ctx.name(ctx.node.id, `${spec.suffix}_profile`)
    blocks.push(
      resource('aws_iam_instance_profile', profile, {
        name_prefix: str(`${awsName(ctx, undefined, 30)}-`),
        role,
      }),
    )
    profileName = ctx.ref(ctx.node.id, 'aws_iam_instance_profile', 'name', `${spec.suffix}_profile`)
  }
  return {
    blocks,
    arn: ctx.ref(ctx.node.id, 'aws_iam_role', 'arn', spec.suffix),
    name: role,
    profileName,
  }
}
