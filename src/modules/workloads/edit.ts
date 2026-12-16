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
import { DEFAULT_NAMESPACE, WORKLOADS_KEY } from './ids'
import {
  type ClusterWorkloads,
  emptyCluster,
  KIND_LIST_KEY,
  KIND_SCHEMAS,
  type KindMap,
  type NewObject,
  readWorkloads,
  serializeWorkloads,
  type WorkloadsState,
} from './model'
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

function withState(design: Design, next: WorkloadsState): Design {
  return {
    ...design,
    extensions: { ...design.extensions, [WORKLOADS_KEY]: serializeWorkloads(next) },
  }
}

function withCluster(
  design: Design,
  clusterId: string,
  change: (c: ClusterWorkloads) => ClusterWorkloads,
): Design {
  const state = readWorkloads(design)
  const current = state.clusters[clusterId] ?? emptyCluster()
  return withState(design, {
    ...state,
    clusters: { ...state.clusters, [clusterId]: change(current) },
  })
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
  const cluster = readWorkloads(design).clusters[clusterId] ?? emptyCluster()
  const key = nameKey(kind, object as unknown as Record<string, unknown>)
  const clash = (cluster[KIND_LIST_KEY[kind]] as unknown as Record<string, unknown>[]).some(
    (o) => o.id !== (ignoreId ?? input.id) && nameKey(kind, o) === key,
  )
  if (clash) issues.push(duplicateIssue(kind, object as unknown as Record<string, unknown>))
  return issues
}

/** Add a namespace to a cluster. A no-op when it exists. */
export function addNamespace(design: Design, clusterId: string, name: string): EditResult {
  const issues = namespaceNameIssues(name)
  if (issues.length > 0) return { ok: false, issues }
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
  return withCluster(design, clusterId, (c) => ({
    ...c,
    namespaces: c.namespaces.filter((n) => n !== name),
    deployments: c.deployments.filter((o) => o.namespace !== name),
    services: c.services.filter((o) => o.namespace !== name),
    ingresses: c.ingresses.filter((o) => o.namespace !== name),
    hpas: c.hpas.filter((o) => o.namespace !== name),
  }))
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
  const cluster = readWorkloads(design).clusters[clusterId]
  const list = (cluster?.[KIND_LIST_KEY[kind]] ?? []) as unknown as (KindMap[K] & { id: string })[]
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
  return withCluster(design, clusterId, (c) => ({
    ...c,
    [KIND_LIST_KEY[kind]]: (c[KIND_LIST_KEY[kind]] as unknown as { id: string }[]).filter(
      (o) => o.id !== id,
    ),
  }))
}

/** Drop all workloads of a cluster, e.g. when its node is deleted from the canvas. */
export function removeCluster(design: Design, clusterId: string): Design {
  const state = readWorkloads(design)
  if (!(clusterId in state.clusters)) return design
  const { [clusterId]: _gone, ...rest } = state.clusters
  return withState(design, { ...state, clusters: rest })
}

/**
 * Turn a pure edit into a recipe for `useDesignStore().commit` (one undo step). A failed edit
 * changes nothing, so the store does not record a step.
 */
export function asRecipe(edit: (design: Design) => Design | EditResult): (draft: Design) => void {
  return (draft) => {
    const out = edit(draft)
    const next = 'ok' in out ? (out.ok ? out.design : undefined) : out
    if (next && next.extensions[WORKLOADS_KEY] !== undefined)
      draft.extensions[WORKLOADS_KEY] = next.extensions[WORKLOADS_KEY]
  }
}
