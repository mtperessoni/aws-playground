import { createDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import { serializeDesign } from '@/core/files/designFile'
import type {
  AutosaveMeta,
  ProjectMeta,
  ProjectStorage,
  SaveResult,
} from '@/core/storage/projectStorage'

function node(id: string, type: string, parentId: string | null = null): DesignNode {
  return { id, type, parentId, position: { x: 20, y: 20 }, name: id, config: {} }
}

/** A design with a region, a VPC and an EC2 instance. Valid structurally and by the rules. */
export function sampleDesign(name = 'Sample'): Design {
  return {
    ...createDesign(name),
    nodes: [node('r', 'region'), node('v', 'vpc', 'r'), node('i', 'ec2', 'v')],
    edges: [],
    extensions: { simulation: { rps: 1200 } },
  }
}

/** An EC2 placed straight in a region: AWS would refuse it, the file must still open. */
export function misplacedEc2Design(): Design {
  return {
    ...createDesign('Misplaced'),
    nodes: [node('r', 'region'), node('i', 'ec2', 'r')],
    edges: [],
  }
}

export function fileOf(text: string, name = 'design.awsplayground.json'): File {
  return new File([text], name, { type: 'application/json' })
}

export const designFile = (design: Design) => fileOf(serializeDesign(design))

/** In-memory `ProjectStorage`. `failWith` makes every write fail the way a full or blocked browser does. */
export function fakeStorage(failWith?: 'quota' | 'unavailable'): ProjectStorage & {
  autosaves: Design[]
} {
  const projects = new Map<string, Design>()
  let autosave: Design | null = null
  let autosaveMeta: AutosaveMeta | null = null
  const autosaves: Design[] = []
  const fail = (): SaveResult | null => (failWith ? { ok: false, reason: failWith } : null)
  const meta = (d: Design): ProjectMeta => ({
    id: d.id,
    name: d.name,
    updatedAt: d.updatedAt,
    nodeCount: d.nodes.length,
  })
  return {
    autosaves,
    list: () =>
      [...projects.values()].map(meta).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    load: (id) => projects.get(id) ?? null,
    save(design) {
      const failed = fail()
      if (failed) return failed
      projects.set(design.id, design)
      return { ok: true }
    },
    remove: (id) => void projects.delete(id),
    saveAutosave(design) {
      const failed = fail()
      if (failed) return failed
      autosave = design
      autosaveMeta = { tabId: 'fake-tab', writtenAt: new Date().toISOString() }
      autosaves.push(design)
      return { ok: true }
    },
    loadAutosave: () => autosave,
    loadAutosaveMeta: () => autosaveMeta,
    clearAutosave() {
      autosave = null
      autosaveMeta = null
    },
    clearOwnAutosave() {
      autosave = null
      autosaveMeta = null
      return true
    },
  }
}
