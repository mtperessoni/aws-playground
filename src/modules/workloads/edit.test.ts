import { beforeEach, describe, expect, it } from 'vitest'
import { DesignSchema } from '@/core/design/schema'
import { redo, undo, useDesignStore } from '@/core/store/designStore'
import {
  addNamespace,
  addObject,
  asRecipe,
  checkObject,
  removeCluster,
  removeNamespace,
  removeObject,
  updateObject,
} from './edit'
import { WORKLOADS_KEY, WORKLOADS_VERSION } from './ids'
import {
  clusterWorkloads,
  parseWorkloads,
  readWorkloads,
  readWorkloadsSafe,
  WorkloadsFormatError,
} from './model'
import { add, scene, webApp } from './testing'

const deployment = {
  name: 'web',
  image: 'nginx:1.27',
  replicas: 2,
  labels: { app: 'web' },
}

describe('REQ-008.2 creating a Deployment', () => {
  it('stores every form field in design.extensions.workloads under the cluster id', () => {
    const { design, eks } = scene()
    const r = addObject(design, eks, 'deployment', {
      ...deployment,
      resources: {
        requests: { cpuMillis: 250, memoryMiB: 256 },
        limits: { cpuMillis: 500, memoryMiB: 512 },
      },
      ports: [{ containerPort: 8080 }],
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const raw = r.design.extensions[WORKLOADS_KEY] as { version: number; clusters: object }
    expect(raw.version).toBe(WORKLOADS_VERSION)
    const c = clusterWorkloads(r.design, eks)
    expect(c.deployments).toHaveLength(1)
    expect(c.deployments[0]).toMatchObject({
      id: r.id,
      namespace: 'default',
      name: 'web',
      image: 'nginx:1.27',
      replicas: 2,
      labels: { app: 'web' },
      resources: {
        requests: { cpuMillis: 250, memoryMiB: 256 },
        limits: { cpuMillis: 500, memoryMiB: 512 },
      },
      ports: [{ containerPort: 8080, protocol: 'TCP' }],
    })
  })

  it('does not touch the design it was given (pure and immutable)', () => {
    const { design, eks } = scene()
    const before = JSON.stringify(design)
    const r = addObject(design, eks, 'deployment', deployment)
    expect(JSON.stringify(design)).toBe(before)
    expect(r.ok && r.design !== design).toBe(true)
    expect(design.extensions[WORKLOADS_KEY]).toBeUndefined()
  })

  it('refuses invalid values with the issues a form can show', () => {
    const { design, eks } = scene()
    const bad = addObject(design, eks, 'deployment', { ...deployment, name: 'Web_App', labels: {} })
    expect(bad.ok).toBe(false)
    if (bad.ok) return
    expect(bad.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['name-invalid', 'labels-empty']),
    )
    expect(checkObject(design, eks, 'deployment', deployment)).toEqual([])
  })

  it('refuses a second Deployment with the same name in a namespace, allows it in another', () => {
    const { design, eks } = scene()
    const once = add(design, eks, 'deployment', deployment)
    const twice = addObject(once, eks, 'deployment', deployment)
    expect(twice.ok).toBe(false)
    if (!twice.ok) expect(twice.issues[0]?.code).toBe('duplicate-name')
    const other = addObject(once, eks, 'deployment', { ...deployment, namespace: 'shop' })
    expect(other.ok).toBe(true)
    if (other.ok)
      expect(clusterWorkloads(other.design, eks).namespaces).toEqual(['default', 'shop'])
  })

  it('REQ-008.2 update changes fields and keeps the id; the name may stay the same', () => {
    const { design, eks } = scene()
    const first = addObject(design, eks, 'deployment', deployment)
    if (!first.ok) throw new Error('add failed')
    const up = updateObject(first.design, eks, 'deployment', first.id, { replicas: 5 })
    expect(up.ok).toBe(true)
    if (!up.ok) return
    expect(clusterWorkloads(up.design, eks).deployments[0]).toMatchObject({
      id: first.id,
      replicas: 5,
    })
    const missing = updateObject(first.design, eks, 'deployment', 'nope', { replicas: 5 })
    expect(missing.ok).toBe(false)
    const bad = updateObject(first.design, eks, 'deployment', first.id, { replicas: -1 })
    expect(bad.ok).toBe(false)
  })

  it('remove drops the object, keeps the rest, and leaves dangling references to the rules', () => {
    const { design, eks } = scene()
    const full = webApp(design, eks)
    const without = removeObject(full, eks, 'deployment', 'dep-web')
    const c = clusterWorkloads(without, eks)
    expect(c.deployments).toEqual([])
    expect(c.services).toHaveLength(1)
    expect(c.hpas).toHaveLength(1)
  })
})

describe('namespaces', () => {
  it('REQ-008.1 a cluster starts with the default namespace and can add and remove others', () => {
    const { design, eks } = scene()
    expect(clusterWorkloads(design, eks).namespaces).toEqual(['default'])
    const a = addNamespace(design, eks, 'shop')
    expect(a.ok).toBe(true)
    if (!a.ok) return
    const withApp = add(a.design, eks, 'deployment', { ...deployment, namespace: 'shop' })
    expect(clusterWorkloads(withApp, eks).namespaces).toEqual(['default', 'shop'])
    const gone = removeNamespace(withApp, eks, 'shop')
    expect(clusterWorkloads(gone, eks).namespaces).toEqual(['default'])
    expect(clusterWorkloads(gone, eks).deployments).toEqual([])
    expect(removeNamespace(withApp, eks, 'default')).toBe(withApp)
    expect(addNamespace(design, eks, 'Bad Name').ok).toBe(false)
  })
})

describe('persistence', () => {
  it('survives a JSON round trip through the design schema, with unknown keys kept', () => {
    const { design, eks } = scene()
    const full = webApp(design, eks)
    const raw = full.extensions[WORKLOADS_KEY] as Record<string, unknown>
    const withFuture = {
      ...full,
      extensions: { ...full.extensions, [WORKLOADS_KEY]: { ...raw, futureField: { a: 1 } } },
    }
    const back = DesignSchema.parse(JSON.parse(JSON.stringify(withFuture)))
    expect(readWorkloads(back)).toEqual(readWorkloads(withFuture))
    expect((back.extensions[WORKLOADS_KEY] as Record<string, unknown>).futureField).toEqual({
      a: 1,
    })
    // An edit keeps what it does not know about.
    const edited = add(back, eks, 'deployment', { ...deployment, name: 'second' })
    expect((edited.extensions[WORKLOADS_KEY] as Record<string, unknown>).futureField).toEqual({
      a: 1,
    })
  })

  it('a design with no workloads reads as empty; unreadable data throws or reads empty', () => {
    const { design } = scene()
    expect(readWorkloads(design).clusters).toEqual({})
    const broken = { ...design, extensions: { [WORKLOADS_KEY]: { version: 1, clusters: 7 } } }
    expect(() => readWorkloads(broken)).toThrow(WorkloadsFormatError)
    expect(readWorkloadsSafe(broken).clusters).toEqual({})
    const future = { ...design, extensions: { [WORKLOADS_KEY]: { version: 99, clusters: {} } } }
    expect(parseWorkloads(future.extensions[WORKLOADS_KEY]).ok).toBe(false)
  })

  it('fills defaults for a file written with only the required fields', () => {
    const { design, eks } = scene()
    const minimal = {
      ...design,
      extensions: {
        [WORKLOADS_KEY]: {
          version: 1,
          clusters: {
            [eks]: { deployments: [{ id: 'd', name: 'a', image: 'x', labels: { a: 'b' } }] },
          },
        },
      },
    }
    const d = clusterWorkloads(minimal, eks).deployments[0]
    expect(d).toMatchObject({ namespace: 'default', replicas: 1, ports: [] })
    expect(d?.resources.requests).toEqual({ cpuMillis: 100, memoryMiB: 128 })
    expect(clusterWorkloads(minimal, eks).namespaces).toEqual(['default'])
  })

  it('removeCluster drops the workloads of a deleted cluster node', () => {
    const { design, eks } = scene()
    const full = webApp(design, eks)
    expect(readWorkloads(removeCluster(full, eks)).clusters).toEqual({})
    expect(removeCluster(design, eks)).toBe(design)
  })
})

describe('commit-ready recipes (one undo step in the design store)', () => {
  beforeEach(() => {
    const { design } = scene()
    useDesignStore.getState().load(design)
  })

  it('asRecipe makes one undo step and undo restores the previous workloads', () => {
    const { eks } = scene()
    const store = useDesignStore.getState()
    store.commit(asRecipe((d) => addObject(d, eks, 'deployment', { ...deployment, id: 'dep-1' })))
    expect(clusterWorkloads(useDesignStore.getState().design, eks).deployments).toHaveLength(1)
    store.commit(asRecipe((d) => updateObject(d, eks, 'deployment', 'dep-1', { replicas: 9 })))
    expect(clusterWorkloads(useDesignStore.getState().design, eks).deployments[0]?.replicas).toBe(9)
    undo()
    expect(clusterWorkloads(useDesignStore.getState().design, eks).deployments[0]?.replicas).toBe(2)
    undo()
    expect(clusterWorkloads(useDesignStore.getState().design, eks).deployments).toHaveLength(0)
    redo()
    expect(clusterWorkloads(useDesignStore.getState().design, eks).deployments).toHaveLength(1)
  })

  it('a refused edit changes nothing and records no undo step', () => {
    const { eks } = scene()
    const before = useDesignStore.getState().design
    useDesignStore
      .getState()
      .commit(asRecipe((d) => addObject(d, eks, 'deployment', { ...deployment, name: 'BAD' })))
    expect(useDesignStore.getState().design).toBe(before)
  })
})
