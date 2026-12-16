/**
 * Editing the workload objects as design patches (REQ-008.2, .3, .5, .6, .9).
 *
 * Every function is pure: it takes a design and returns a new one (or a failure), never touching
 * the input. To make one undo step in the store, wrap it with `asRecipe`:
 *
 *   const r = addObject(design, clusterId, 'deployment', input)   // validate first, for the form
 *   if (r.ok) useDesignStore.getState().commit(asRecipe((d) => addObject(d, clusterId, 'deployment', input)))
 *
 * or call `recipeFor(...)` helpers. Referential problems (a Service selecting nothing, an HPA on a
 * missing Deployment) do not stop an edit: the rules report them (`rules.ts`).
 */

import { newId } from '@/core/design/ids'
import type { Design } from '@/core/design/schema'
import { evaluateChange } from '@/core/rules/engine'
import type { Finding } from '@/core/rules/types'
import { DEFAULT_NAMESPACE, WORKLOADS_KEY } from './ids'
import {
  type ClusterWorkloads,
  editableWorkloads,
  KIND_LIST_KEY,
  KIND_SCHEMAS,
  type KindMap,
  type NewObject,
  readClusterLenient,
  withClusterDropped,
  withClusterWritten,
} from './model'
import workloadRules from './rules'
import { blockingIssues, type Issue, issuesOf, namespaceNameIssues } from './validate'

export type EditResult = { ok: true; design: Design; id: string } | { ok: false; issues: Issue[] }

const ID_PREFIX: Record<keyof KindMap, string> = {
  deployment: 'dep',
  service: 'svc',
  ingress: 'ing',
  hpa: 'hpa',
  taskDefinition: 'td',
  ecsService: 'ecs',
}

/**
 * Apply a change to one cluster. Total: it never throws, whatever is stored. A change that returns
 * the same cluster object, or data that cannot be edited safely (newer version, not an object),
 * gives back the SAME design object, so `commit` records no undo step and does not mark it dirty.
 */
function withCluster(
  design: Design,
  clusterId: string,
  change: (c: ClusterWorkloads) => ClusterWorkloads,
): Design {
  const editable = editableWorkloads(design)
  if (!editable) return design
  const current = readClusterLenient(editable.rawClusters, clusterId)
  const next = change(current)
  if (next === current) return design
  return {
    ...design,
    extensions: {
      ...design.extensions,
      [WORKLOADS_KEY]: withClusterWritten(editable, clusterId, next),
    },
  }
}

function clusterOf(design: Design, clusterId: string): ClusterWorkloads | undefined {
  const editable = editableWorkloads(design)
  return editable ? readClusterLenient(editable.rawClusters, clusterId) : undefined
}

/** Name used to detect "same object twice": namespaced kinds by namespace + name, ECS by name. */
function nameKey(kind: keyof KindMap, o: Record<string, unknown>): string {
  if (kind === 'taskDefinition') return String(o.family)
  if (kind === 'ecsService') return String(o.name)
  return `${String(o.namespace)}/${String(o.name)}`
}

function duplicateIssue(kind: keyof KindMap, o: Record<string, unknown>): Issue {
  const label = kind === 'taskDefinition' ? String(o.family) : String(o.name)
  return {
    code: 'duplicate-name',
    field: kind === 'taskDefinition' ? 'family' : 'name',
    detail: `A ${kind} named "${label}" already exists${
      kind === 'taskDefinition' || kind === 'ecsService'
        ? ''
        : ` in namespace "${String(o.namespace)}"`
    }`,
  }
}

/** Validate a form's values the way `addObject` will, without changing anything. */
export function checkObject<K extends keyof KindMap>(
  design: Design,
  clusterId: string,
  kind: K,
  input: NewObject<K> & { id?: string },
  ignoreId?: string,
): Issue[] {
  const parsed = KIND_SCHEMAS[kind].safeParse({ id: input.id ?? 'pending', ...input })
  if (!parsed.success)
    return parsed.error.issues.map((i) => ({
      code: 'form-invalid' as const,
      field: i.path.join('.') || 'form',
      detail: i.message,
    }))
  const object = parsed.data as KindMap[K]
  const issues = blockingIssues(issuesOf(kind, object))
  const cluster = clusterOf(design, clusterId)
  if (!cluster) return [unreadableIssue()]
  const key = nameKey(kind, object as unknown as Record<string, unknown>)
  const clash = (cluster[KIND_LIST_KEY[kind]] as unknown as Record<string, unknown>[]).some(
    (o) => o.id !== (ignoreId ?? input.id) && nameKey(kind, o) === key,
  )
  if (clash) issues.push(duplicateIssue(kind, object as unknown as Record<string, unknown>))
  return issues
}

function unreadableIssue(): Issue {
  return {
    code: 'form-invalid',
    field: 'form',
    detail:
      'The workloads saved in this file were written by another version or are not readable, so they cannot be edited here',
  }
}

/** Add a namespace to a cluster. A no-op (the same design object) when it exists. */
export function addNamespace(design: Design, clusterId: string, name: string): EditResult {
  const issues = namespaceNameIssues(name)
  if (issues.length > 0) return { ok: false, issues }
  if (!editableWorkloads(design)) return { ok: false, issues: [unreadableIssue()] }
  return {
    ok: true,
    id: name,
    design: withCluster(design, clusterId, (c) =>
      c.namespaces.includes(name) ? c : { ...c, namespaces: [...c.namespaces, name] },
    ),
  }
}

/** Remove a namespace and everything in it. The `default` namespace cannot be removed. */
export function removeNamespace(design: Design, clusterId: string, name: string): Design {
  if (name === DEFAULT_NAMESPACE) return design
  return withCluster(design, clusterId, (c) => {
    const holds =
      c.namespaces.includes(name) ||
      [...c.deployments, ...c.services, ...c.ingresses, ...c.hpas].some((o) => o.namespace === name)
    return holds ? withoutNamespace(c, name) : c
  })
}

function withoutNamespace(c: ClusterWorkloads, name: string): ClusterWorkloads {
  return {
    ...c,
    namespaces: c.namespaces.filter((n) => n !== name),
    deployments: c.deployments.filter((o) => o.namespace !== name),
    services: c.services.filter((o) => o.namespace !== name),
    ingresses: c.ingresses.filter((o) => o.namespace !== name),
    hpas: c.hpas.filter((o) => o.namespace !== name),
  }
}

/**
 * Add an object to a cluster. Fails with the form issues when the values are not acceptable or the
 * name is taken. The namespace is created when it does not exist yet.
 */
export function addObject<K extends keyof KindMap>(
  design: Design,
  clusterId: string,
  kind: K,
  input: NewObject<K>,
): EditResult {
  const id = input.id ?? newId(ID_PREFIX[kind])
  const issues = checkObject(design, clusterId, kind, { ...input, id })
  if (issues.length > 0) return { ok: false, issues }
  if (!editableWorkloads(design)) return { ok: false, issues: [unreadableIssue()] }
  const object = KIND_SCHEMAS[kind].parse({ ...input, id }) as KindMap[K]
  return {
    ok: true,
    id,
    design: withCluster(design, clusterId, (c) => {
      const namespace = (object as { namespace?: string }).namespace
      const namespaces =
        namespace && !c.namespaces.includes(namespace) ? [...c.namespaces, namespace] : c.namespaces
      return {
        ...c,
        namespaces,
        [KIND_LIST_KEY[kind]]: [...(c[KIND_LIST_KEY[kind]] as unknown[]), object],
      }
    }),
  }
}

/** Change fields of an existing object. Fails like `addObject`; an unknown id is a failure too. */
export function updateObject<K extends keyof KindMap>(
  design: Design,
  clusterId: string,
  kind: K,
  id: string,
  patch: Partial<NewObject<K>>,
): EditResult {
  const cluster = clusterOf(design, clusterId)
  if (!cluster) return { ok: false, issues: [unreadableIssue()] }
  const list = (cluster[KIND_LIST_KEY[kind]] ?? []) as unknown as (KindMap[K] & { id: string })[]
  const existing = list.find((o) => o.id === id)
  if (!existing)
    return {
      ok: false,
      issues: [
        { code: 'form-invalid', field: 'id', detail: `No ${kind} with id "${id}" in this cluster` },
      ],
    }
  const merged = { ...existing, ...patch, id } as unknown as NewObject<K>
  const issues = checkObject(design, clusterId, kind, merged, id)
  if (issues.length > 0) return { ok: false, issues }
  const object = KIND_SCHEMAS[kind].parse(merged) as KindMap[K]
  const unchanged =
    JSON.stringify(object) === JSON.stringify(existing) &&
    cluster.namespaces.includes((object as { namespace?: string }).namespace ?? DEFAULT_NAMESPACE)
  if (unchanged) return { ok: true, id, design }
  return {
    ok: true,
    id,
    design: withCluster(design, clusterId, (c) => {
      const namespace = (object as { namespace?: string }).namespace
      const namespaces =
        namespace && !c.namespaces.includes(namespace) ? [...c.namespaces, namespace] : c.namespaces
      return {
        ...c,
        namespaces,
        [KIND_LIST_KEY[kind]]: (c[KIND_LIST_KEY[kind]] as unknown as { id: string }[]).map((o) =>
          o.id === id ? object : o,
        ),
      }
    }),
  }
}

/** Remove one object. Objects that pointed at it stay and are flagged by the rules. */
export function removeObject(
  design: Design,
  clusterId: string,
  kind: keyof KindMap,
  id: string,
): Design {
  return withCluster(design, clusterId, (c) => {
    const list = c[KIND_LIST_KEY[kind]] as unknown as { id: string }[]
    if (!list.some((o) => o.id === id)) return c
    return { ...c, [KIND_LIST_KEY[kind]]: list.filter((o) => o.id !== id) }
  })
}

/** What a removal does to the findings: shown to the learner before the removal is committed. */
export interface RemovalResult {
  /** The design without the object (the same object when nothing was removed). */
  design: Design
  /** Blocking findings the removal creates, e.g. an Ingress left routing to a deleted Service. */
  introduces: Finding[]
  /** Warnings the removal creates, e.g. a Service left with no endpoints. */
  warnings: Finding[]
  /** Findings the removal fixes. */
  resolved: Finding[]
}

function checkRemoval(before: Design, after: Design): RemovalResult {
  if (before === after) return { design: after, introduces: [], warnings: [], resolved: [] }
  const verdict = evaluateChange(before, after, workloadRules)
  return {
    design: after,
    introduces: verdict.blocking,
    warnings: verdict.warnings,
    resolved: verdict.resolved,
  }
}

/**
 * `removeObject` plus the findings the removal introduces. Policy (ADR-0013): removing is allowed,
 * and the UI shows `introduces` before it commits; objects that depended on the removed one stay.
 */
export function removeObjectChecked(
  design: Design,
  clusterId: string,
  kind: keyof KindMap,
  id: string,
): RemovalResult {
  return checkRemoval(design, removeObject(design, clusterId, kind, id))
}

/** `removeNamespace` plus the findings it introduces (objects elsewhere that pointed into it). */
export function removeNamespaceChecked(
  design: Design,
  clusterId: string,
  name: string,
): RemovalResult {
  return checkRemoval(design, removeNamespace(design, clusterId, name))
}

/** Drop all workloads of a cluster, e.g. when its node is deleted from the canvas. */
export function removeCluster(design: Design, clusterId: string): Design {
  const editable = editableWorkloads(design)
  if (!editable || !(clusterId in editable.rawClusters)) return design
  return {
    ...design,
    extensions: { ...design.extensions, [WORKLOADS_KEY]: withClusterDropped(editable, clusterId) },
  }
}

/**
 * Turn a pure edit into a recipe for `useDesignStore().commit` (one undo step). A failed edit
 * changes nothing, so the store does not record a step.
 */
export function asRecipe(edit: (design: Design) => Design | EditResult): (draft: Design) => void {
  return (draft) => {
    const out = edit(draft)
    const next = 'ok' in out ? (out.ok ? out.design : undefined) : out
    if (!next || next === draft) return
    const value = next.extensions[WORKLOADS_KEY]
    if (value !== undefined && value !== draft.extensions[WORKLOADS_KEY])
      draft.extensions[WORKLOADS_KEY] = value
  }
}
