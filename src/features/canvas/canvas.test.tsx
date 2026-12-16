import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import '@/core/bootstrap'
import { beforeEach, describe, expect, it } from 'vitest'
import { searchComponents } from '@/core/catalog/registry'
import { designBuilder } from '@/core/design/builder'
import { checkIntegrity, createDesign } from '@/core/design/design'
import type { Design, DesignNode } from '@/core/design/schema'
import { explain } from '@/core/i18n'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useShellStore } from '@/core/shell/shellStore'
import { HISTORY_LIMIT, redo, undo, useDesignStore } from '@/core/store/designStore'
import {
  connectNodes,
  executeDelete,
  finishNodeDrag,
  placeComponent,
  planDelete,
  removeFrom,
  resizeContainer,
} from './actions'
import { copySelection, pasteClipboard, remapIds } from './clipboard'
import { minSizeOf } from './geometry'
import { buildFlowNodes, type FlowInputs, type NodeCache } from './mapping'
import { Palette } from './Palette'
import { addFromPalette } from './paletteDrag'
import { handleCanvasKey, setLastPointerOnCanvas } from './shortcuts'
import { useCanvasUi } from './store'
import { placementAnswers } from './verdicts'

function load(design: Design) {
  useDesignStore.getState().load(design)
  useSelectionStore.getState().clear()
  useCanvasUi.setState({ notice: null, pendingDelete: null, drag: null })
}

/** Region > VPC > AZ a, AZ b > subnet each; ids are fixed so tests can name them. */
function scene() {
  const b = designBuilder('scene')
  const region = b.node('region', { id: 'region' })
  const vpc = b.node('vpc', { id: 'vpc', parent: region })
  const azA = b.node('az', { id: 'az-a', parent: vpc, config: { zone: 'a' } })
  const azB = b.node('az', { id: 'az-b', parent: vpc, config: { zone: 'b' } })
  const subA = b.node('subnet', { id: 'sub-a', parent: azA, config: { cidr: '10.0.1.0/24' } })
  b.node('subnet', { id: 'sub-b', parent: azB, config: { cidr: '10.0.2.0/24' } })
  return { design: b.build(), region, vpc, azA, azB, subA }
}

const nodeOf = (id: string): DesignNode => {
  const n = useDesignStore.getState().design.nodes.find((x) => x.id === id)
  if (!n) throw new Error(`no node ${id}`)
  return n
}
const count = (type: string) =>
  useDesignStore.getState().design.nodes.filter((n) => n.type === type).length

describe('REQ-001.1 palette', () => {
  beforeEach(() => load(createDesign()))

  it('lists components grouped by category and filters by name and alias', async () => {
    render(<Palette />)
    for (const heading of ['Network', 'Compute', 'Data', 'Messaging', 'Edge']) {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument()
    }
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search components' }), 'load')
    const ids = [...document.querySelectorAll('[data-component]')].map((e) =>
      e.getAttribute('data-component'),
    )
    expect(ids).toContain('alb')
    expect(ids).toContain('nlb')
    expect(ids).not.toContain('ec2')
  })

  it('finds a component by an alias that is not in its name', () => {
    expect(searchComponents('virtual machine').map((c) => c.id)).toContain('ec2')
  })

  it('REQ-005.1 the info button opens the component lesson', async () => {
    render(<Palette />)
    await userEvent.click(screen.getByRole('button', { name: 'About EC2 instance' }))
    expect(useShellStore.getState().lesson?.lessonId).toBe('ec2')
  })

  it('keyboard add puts a component into the selected container when it is valid', async () => {
    const s = scene()
    load(s.design)
    useSelectionStore.getState().select({ nodeIds: ['sub-a'] })
    render(<Palette />)
    const item = document.querySelector('[data-component="ec2"]') as HTMLElement
    item.focus()
    await userEvent.keyboard('{Enter}')
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2')
    expect(ec2?.parentId).toBe('sub-a')
    expect(useSelectionStore.getState().nodeIds).toEqual([ec2?.id])
  })
})

describe('REQ-001.2 drag highlighting', () => {
  it('accepts a subnet in each AZ and refuses the Region, VPC and subnets', () => {
    const s = scene()
    load(s.design)
    const answers = placementAnswers(useDesignStore.getState().design, 'subnet')
    expect(answers.containers.get('az-a')?.allowed).toBe(true)
    expect(answers.containers.get('az-b')?.allowed).toBe(true)
    expect(answers.containers.get('region')?.allowed).toBe(false)
    expect(answers.containers.get('vpc')?.allowed).toBe(false)
    expect(answers.containers.get('sub-a')?.allowed).toBe(false)
    expect(answers.root.allowed).toBe(false)
  })
})

describe('REQ-001.3 drop places the node as a child', () => {
  it('an EC2 dropped on a subnet becomes its child, inside its box, with the suggested config for a subnet', () => {
    const s = scene()
    load(s.design)
    const ok = placeComponent('ec2', { parentId: 'sub-a' })
    expect(ok.ok).toBe(true)
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2') as DesignNode
    expect(ec2.parentId).toBe('sub-a')
    const sub = nodeOf('sub-a')
    expect(ec2.position.x + 160).toBeLessThanOrEqual((sub.size?.width ?? 0) + 1)

    // A second subnet in the same AZ gets the next free /24, not the default that would overlap.
    const second = placeComponent('subnet', { parentId: 'az-a' })
    expect(second.ok).toBe(true)
    const cidrs = useDesignStore
      .getState()
      .design.nodes.filter((n) => n.type === 'subnet')
      .map((n) => n.config.cidr)
    expect(new Set(cidrs).size).toBe(cidrs.length)
  })

  it('is one undo step', () => {
    load(scene().design)
    const before = useDesignStore.getState().design
    placeComponent('ec2', { parentId: 'sub-a' })
    undo()
    expect(useDesignStore.getState().design.nodes).toEqual(before.nodes)
  })
})

describe('REQ-001.4 a forbidden drop is refused with its explanation', () => {
  it('EC2 on a VPC changes nothing and notifies the rule with its lesson', () => {
    load(scene().design)
    const nodes = useDesignStore.getState().design.nodes
    const result = placeComponent('ec2', { parentId: 'vpc' })
    expect(result.ok).toBe(false)
    expect(useDesignStore.getState().design.nodes).toBe(nodes)
    const notice = useCanvasUi.getState().notice
    expect(notice?.severity).toBe('block')
    const finding = notice?.findings[0]
    expect(explain(finding?.what as never)).toContain('must be launched in a subnet')
    expect(finding?.lesson?.lessonId).toBe('ec2')
    expect(finding?.docUrl).toMatch(/docs\.aws\.amazon\.com/)
  })
})

describe('REQ-001.5 connecting', () => {
  function withServices() {
    const s = scene()
    load(s.design)
    placeComponent('internet-gateway', { parentId: 'vpc' })
    const alb = placeComponent('alb', { parentId: 'vpc' })
    const ec2 = placeComponent('ec2', { parentId: 'sub-a' })
    const s3 = placeComponent('s3', { parentId: 'region' })
    return { alb, ec2, s3 }
  }

  it('ALB to EC2 creates an edge', () => {
    const { alb, ec2 } = withServices()
    if (!alb.ok || !ec2.ok) throw new Error('setup failed')
    expect(connectNodes(alb.nodeId, ec2.nodeId)).toBe(true)
    expect(useDesignStore.getState().design.edges).toHaveLength(1)
  })

  it('S3 to RDS is refused with the reason and creates nothing', () => {
    const { s3 } = withServices()
    if (!s3.ok) throw new Error('setup failed')
    useDesignStore.getState().commit((dr) => {
      dr.nodes.push({
        id: 'rds-x',
        type: 'rds',
        parentId: 'sub-a',
        position: { x: 20, y: 40 },
        name: 'rds',
        config: {},
      })
    })
    useCanvasUi.setState({ notice: null })
    const edgesBefore = useDesignStore.getState().design.edges
    expect(connectNodes(s3.nodeId, 'rds-x')).toBe(false)
    expect(useDesignStore.getState().design.edges).toBe(edgesBefore)
    const notice = useCanvasUi.getState().notice
    expect(notice?.severity).toBe('block')
    expect(explain(notice?.findings[0]?.what as never)).toMatch(/S3/)
  })

  it('uses the edge type the network module reads (security group, route table)', () => {
    load(scene().design)
    placeComponent('security-group', { parentId: 'vpc' })
    placeComponent('ec2', { parentId: 'sub-a' })
    const sg = useDesignStore.getState().design.nodes.find((n) => n.type === 'security-group')
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2')
    expect(connectNodes(ec2?.id ?? '', sg?.id ?? '')).toBe(true)
    expect(useDesignStore.getState().design.edges[0]?.type).toBe('security-group')
  })
})

describe('REQ-001.6 move and resize', () => {
  it('moving a container keeps its children offsets (they are relative)', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    const ec2Before = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2')
    finishNodeDrag({
      nodes: [
        {
          id: 'vpc',
          position: { x: nodeOf('vpc').position.x + 100, y: nodeOf('vpc').position.y + 50 },
        },
      ],
      pointer: { x: 5, y: 5 },
    })
    const ec2After = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2')
    expect(ec2After?.position).toEqual(ec2Before?.position)
    expect(nodeOf('vpc').position.x).toBeGreaterThan(24)
  })

  it('a container is never resized below the box of its children', () => {
    load(scene().design)
    const min = minSizeOf(useDesignStore.getState().design, 'vpc')
    resizeContainer('vpc', { width: 10, height: 10 })
    const size = nodeOf('vpc').size
    expect(size?.width).toBe(min.width)
    expect(size?.height).toBe(min.height)
    const az = nodeOf('az-b')
    expect(az.position.x + (az.size?.width ?? 0)).toBeLessThanOrEqual(min.width)
  })

  it('re-parenting into a container the rules refuse snaps back and explains', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2') as DesignNode
    const vpc = nodeOf('vpc')
    const designBefore = useDesignStore.getState().design
    // Release the EC2 over the VPC's own area (not over any subnet or AZ): an EC2 may not live there.
    finishNodeDrag({
      nodes: [{ id: ec2.id, position: { x: 0, y: 0 } }],
      pointer: { x: vpc.position.x + 4, y: vpc.position.y + 4 },
    })
    expect(useDesignStore.getState().design).toBe(designBefore)
    expect(useCanvasUi.getState().notice?.severity).toBe('block')
  })
})

describe('REQ-001.7 delete', () => {
  it('lists a container and what it holds, removes the dangling edges, in one undo step', () => {
    load(scene().design)
    // A second subnet keeps the zone covered, so the load balancer still spans two zones afterwards.
    placeComponent('subnet', { parentId: 'az-a' })
    placeComponent('internet-gateway', { parentId: 'vpc' })
    placeComponent('alb', { parentId: 'vpc' })
    placeComponent('ec2', { parentId: 'sub-a' })
    const alb = useDesignStore.getState().design.nodes.find((n) => n.type === 'alb') as DesignNode
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2') as DesignNode
    connectNodes(alb.id, ec2.id)
    const design = useDesignStore.getState().design
    const plan = planDelete(design, ['sub-a'], [])
    expect(plan.needsConfirm).toBe(true)
    expect(plan.nodes.map((n) => n.id).sort()).toEqual(['sub-a', ec2.id].sort())
    expect(plan.edges).toHaveLength(1)
    expect(executeDelete(['sub-a'], [])).toBe('deleted')
    const after = useDesignStore.getState().design
    expect(after.nodes.some((n) => n.id === ec2.id)).toBe(false)
    expect(after.edges).toHaveLength(0)
    undo()
    expect(useDesignStore.getState().design.edges).toHaveLength(1)
    expect(useDesignStore.getState().design.nodes.some((n) => n.id === ec2.id)).toBe(true)
  })

  it('a single resource needs no confirmation', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2') as DesignNode
    expect(planDelete(useDesignStore.getState().design, [ec2.id], []).needsConfirm).toBe(false)
  })
})

describe('REQ-001.7 delete is judged by the rules', () => {
  function withAlb() {
    load(scene().design)
    placeComponent('internet-gateway', { parentId: 'vpc' })
    placeComponent('alb', { parentId: 'vpc' })
    return useDesignStore.getState().design
  }

  it('refuses to delete the only subnet of a zone behind a load balancer, and says what breaks', () => {
    const before = withAlb()
    expect(executeDelete(['sub-a'], [])).toBe('refused')
    expect(useDesignStore.getState().design).toBe(before)
    const notice = useCanvasUi.getState().notice
    expect(notice?.severity).toBe('block')
    expect(notice?.findings[0]?.ruleId).toBe('svc.alb.two-azs')
    expect(notice?.message).toMatch(/Not deleted/)
  })

  it('refuses to delete the internet gateway of an internet-facing load balancer', () => {
    const before = withAlb()
    const igw = before.nodes.find((n) => n.type === 'internet-gateway') as DesignNode
    expect(executeDelete([igw.id], [])).toBe('refused')
    expect(useDesignStore.getState().design).toBe(before)
    expect(useCanvasUi.getState().notice?.findings[0]?.ruleId).toBe('svc.alb.internet-gateway')
  })

  it('deleting the whole VPC with its dependents is fine: their findings go with them', () => {
    withAlb()
    expect(executeDelete(['vpc'], [])).toBe('deleted')
    expect(checkIntegrity(useDesignStore.getState().design)).toEqual([])
  })

  it('removes what is inside a container from the design as it is NOW, never leaving an orphan', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2') as DesignNode
    // The learner asked to delete 'sub-a'; meanwhile the instance moved out (as an undo would do).
    useDesignStore.getState().commit((d) => {
      const n = d.nodes.find((x) => x.id === ec2.id)
      if (n) n.parentId = 'sub-b'
    })
    expect(executeDelete(['sub-a'], [])).toBe('deleted')
    const after = useDesignStore.getState().design
    expect(after.nodes.some((n) => n.id === ec2.id)).toBe(true)
    expect(checkIntegrity(after)).toEqual([])
    // A node that moved INTO a container after the plan was made is removed with it.
    const next = removeFrom(after, ['sub-b'], [])
    expect(next.nodes.some((n) => n.id === ec2.id)).toBe(false)
    expect(checkIntegrity(next)).toEqual([])
  })

  it('bails with a message when the target no longer exists', () => {
    load(scene().design)
    useCanvasUi.setState({ notice: null })
    const before = useDesignStore.getState().design
    expect(executeDelete(['gone'], [])).toBe('missing')
    expect(useDesignStore.getState().design).toBe(before)
    expect(useCanvasUi.getState().notice?.message).toMatch(/no longer exist/)
  })
})

describe('REQ-001.8 undo and redo', () => {
  it('no canvas shortcut runs while a modal dialog is open', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'alertdialog')
    document.body.append(dialog)
    const before = useDesignStore.getState().design
    const press = (init: KeyboardEventInit) =>
      handleCanvasKey(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
        null,
      )
    expect(press({ key: 'z', ctrlKey: true })).toBe(false)
    expect(press({ key: 'Z', ctrlKey: true, shiftKey: true })).toBe(false)
    expect(press({ key: 'y', ctrlKey: true })).toBe(false)
    expect(press({ key: 'Delete' })).toBe(false)
    expect(useDesignStore.getState().design).toBe(before)
    dialog.remove()
    expect(press({ key: 'z', ctrlKey: true })).toBe(true)
  })

  it('a multi-node move is one undo step', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    placeComponent('ec2', { parentId: 'sub-a' })
    const [a, b] = useDesignStore.getState().design.nodes.filter((n) => n.type === 'ec2') as [
      DesignNode,
      DesignNode,
    ]
    const steps = () => useDesignStore.temporal.getState().pastStates.length
    const n0 = steps()
    finishNodeDrag({
      nodes: [
        { id: a.id, position: { x: a.position.x + 8, y: a.position.y + 8 } },
        { id: b.id, position: { x: b.position.x + 8, y: b.position.y + 8 } },
      ],
      pointer: { x: 0, y: 0 },
    })
    expect(steps()).toBe(n0 + 1)
  })

  it('Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y, ignored while typing', () => {
    load(createDesign())
    useDesignStore.getState().commit((dr) => void dr.nodes.push(node('a')))
    const press = (init: KeyboardEventInit, target: EventTarget = document.body) => {
      const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
      Object.defineProperty(e, 'target', { value: target })
      return handleCanvasKey(e, null)
    }
    const input = document.createElement('input')
    document.body.append(input)
    expect(press({ key: 'z', ctrlKey: true }, input)).toBe(false)
    expect(useDesignStore.getState().design.nodes).toHaveLength(1)
    expect(press({ key: 'z', ctrlKey: true })).toBe(true)
    expect(useDesignStore.getState().design.nodes).toHaveLength(0)
    expect(press({ key: 'Z', ctrlKey: true, shiftKey: true })).toBe(true)
    expect(useDesignStore.getState().design.nodes).toHaveLength(1)
    press({ key: 'z', ctrlKey: true })
    expect(press({ key: 'y', ctrlKey: true })).toBe(true)
    expect(useDesignStore.getState().design.nodes).toHaveLength(1)
    input.remove()
  })

  it('undoes 100 canvas actions back to the initial design', () => {
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(100)
    load(scene().design)
    const initial = useDesignStore.getState().design.nodes
    for (let i = 0; i < 100; i++) expect(placeComponent('ec2', { parentId: 'sub-a' }).ok).toBe(true)
    expect(count('ec2')).toBe(100)
    for (let i = 0; i < 100; i++) undo()
    expect(useDesignStore.getState().design.nodes).toEqual(initial)
    redo()
    expect(count('ec2')).toBe(1)
  })
})

function d0(type: string): string {
  return (useDesignStore.getState().design.nodes.find((n) => n.type === type) as DesignNode).id
}

function node(id: string): DesignNode {
  return { id, type: 'ec2', parentId: null, position: { x: 0, y: 0 }, name: id, config: {} }
}

describe('canvas shortcuts leave the page alone', () => {
  const press = (init: KeyboardEventInit, canvas: HTMLElement | null) =>
    handleCanvasKey(
      new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
      canvas,
    )

  it('Ctrl+C, Ctrl+A and Backspace do nothing while the learner reads text outside the canvas', () => {
    load(scene().design)
    useSelectionStore.getState().select({ nodeIds: ['sub-a'] })
    const canvas = document.createElement('div')
    const lesson = document.createElement('p')
    lesson.textContent = 'A lesson about subnets'
    const button = document.createElement('button')
    document.body.append(canvas, lesson, button)
    button.focus()
    expect(press({ key: 'c', ctrlKey: true }, canvas)).toBe(false)
    expect(press({ key: 'a', ctrlKey: true }, canvas)).toBe(false)
    expect(press({ key: 'Backspace' }, canvas)).toBe(false)
    expect(useSelectionStore.getState().nodeIds).toEqual(['sub-a'])
    // Focus on nothing, last press outside the canvas: still not the canvas.
    button.blur()
    setLastPointerOnCanvas(false)
    expect(press({ key: 'Backspace' }, canvas)).toBe(false)
    // Text selected while the last press was on the canvas: the selection is the learner's.
    setLastPointerOnCanvas(true)
    const range = document.createRange()
    range.selectNodeContents(lesson)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
    expect(press({ key: 'c', ctrlKey: true }, canvas)).toBe(false)
    expect(press({ key: 'a', ctrlKey: true }, canvas)).toBe(false)
    window.getSelection()?.removeAllRanges()
    // Back on the canvas, they work.
    expect(press({ key: 'c', ctrlKey: true }, canvas)).toBe(true)
    canvas.remove()
    lesson.remove()
    button.remove()
    setLastPointerOnCanvas(false)
  })

  it('focus inside the canvas element gives it the keyboard', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    const ec2 = useDesignStore.getState().design.nodes.find((n) => n.type === 'ec2') as DesignNode
    useSelectionStore.getState().select({ nodeIds: [ec2.id] })
    const canvas = document.createElement('div')
    const inner = document.createElement('div')
    inner.tabIndex = 0
    canvas.append(inner)
    document.body.append(canvas)
    inner.focus()
    expect(press({ key: 'Delete' }, canvas)).toBe(true)
    expect(useDesignStore.getState().design.nodes.some((n) => n.id === ec2.id)).toBe(false)
    canvas.remove()
  })
})

describe('copy, paste and duplicate', () => {
  it('remaps ids inside settings (deep, arrays and comma lists) and leaves foreign ids alone', () => {
    const map = new Map([
      ['a', 'A'],
      ['b', 'B'],
    ])
    expect(
      remapIds({ ids: ['a', 'x'], nested: { t: 'b' }, list: 'a, b ,z', other: 'x', n: 1 }, map),
    ).toEqual({ ids: ['A', 'x'], nested: { t: 'B' }, list: 'A,B,z', other: 'x', n: 1 })
  })

  it('REQ-001.3 duplicating a VPC with a load balancer points the copy at the copied subnets', () => {
    load(scene().design)
    placeComponent('internet-gateway', { parentId: 'vpc' })
    placeComponent('alb', { parentId: 'vpc' })
    useDesignStore.getState().commit((d) => {
      const alb = d.nodes.find((n) => n.type === 'alb')
      if (alb) alb.config = { ...alb.config, subnetIds: ['sub-a', 'sub-b'] }
    })
    useSelectionStore.getState().select({ nodeIds: ['vpc'] })
    copySelection()
    useCanvasUi.setState({ notice: null })
    const result = pasteClipboard()
    expect(useCanvasUi.getState().notice?.message ?? '').not.toMatch(/Skipped/)
    expect(result.skipped).toEqual([])
    const design = useDesignStore.getState().design
    const copies = new Set(result.pasted)
    const albCopy = design.nodes.find((n) => n.type === 'alb' && copies.has(n.id)) as DesignNode
    const subnetCopies = design.nodes
      .filter((n) => n.type === 'subnet' && copies.has(n.id))
      .map((n) => n.id)
    expect([...(albCopy.config.subnetIds as string[])].sort()).toEqual(subnetCopies.sort())
    expect(checkIntegrity(design)).toEqual([])
  })

  it('names the rule that refused a piece, not a generic sentence', () => {
    load(scene().design)
    placeComponent('internet-gateway', { parentId: 'vpc' })
    useSelectionStore.getState().select({ nodeIds: [d0('internet-gateway')] })
    copySelection()
    pasteClipboard()
    const msg = useCanvasUi.getState().notice?.message ?? ''
    expect(msg).toMatch(/Skipped Internet gateway: /)
    expect(msg).not.toMatch(/AWS would refuse it here/)
  })

  it('re-ids, keeps the structure and skips a second internet gateway with a message', () => {
    load(scene().design)
    placeComponent('internet-gateway', { parentId: 'vpc' })
    placeComponent('ec2', { parentId: 'sub-a' })
    useSelectionStore.getState().select({
      nodeIds: useDesignStore
        .getState()
        .design.nodes.filter((n) => n.type === 'ec2' || n.type === 'internet-gateway')
        .map((n) => n.id),
    })
    copySelection()
    const before = useDesignStore.getState().design.nodes.length
    const result = pasteClipboard()
    expect(result.pasted).toHaveLength(1)
    expect(result.skipped).toHaveLength(1)
    expect(useDesignStore.getState().design.nodes).toHaveLength(before + 1)
    const copy = useDesignStore.getState().design.nodes.find((n) => n.id === result.pasted[0])
    expect(copy?.parentId).toBe('sub-a')
    expect(useCanvasUi.getState().notice?.message).toMatch(/Skipped/)
    undo()
    expect(useDesignStore.getState().design.nodes).toHaveLength(before)
  })

  it('pastes a whole container with what it holds under new ids', () => {
    load(scene().design)
    placeComponent('ec2', { parentId: 'sub-a' })
    useSelectionStore.getState().select({ nodeIds: ['az-a'] })
    copySelection()
    const before = useDesignStore.getState().design.nodes.length
    const result = pasteClipboard()
    expect(result.pasted).toHaveLength(3) // az, subnet, ec2
    expect(useDesignStore.getState().design.nodes).toHaveLength(before + 3)
    const ids = new Set(useDesignStore.getState().design.nodes.map((n) => n.id))
    expect(ids.size).toBe(before + 3)
  })
})

describe('keyboard add falls back when the selection cannot hold the component', () => {
  it('an EC2 added with a VPC selected goes to a place the rules accept, or is refused', () => {
    load(scene().design)
    useSelectionStore.getState().select({ nodeIds: ['vpc'] })
    const r = addFromPalette('ec2')
    expect(r.ok).toBe(false)
    expect(useCanvasUi.getState().notice?.severity).toBe('block')
  })
})

describe('performance: only the changed node is rebuilt', () => {
  function bigDesign(): Design {
    const b = designBuilder('big')
    const region = b.node('region', { id: 'r' })
    const vpc = b.node('vpc', { id: 'v', parent: region })
    const az = b.node('az', { id: 'a', parent: vpc })
    const sub = b.node('subnet', { id: 's', parent: az })
    for (let i = 0; i < 146; i++) b.node('ec2', { id: `e${i}`, parent: sub })
    return b.build()
  }
  const inputs = (design: Design, selected: string[] = []): FlowInputs => ({
    design,
    selected: new Set(selected),
    validation: new Map(),
    overlay: {},
    publicSubnets: new Set(),
    placements: new Map(),
    drag: null,
    connect: null,
    livePositions: new Map(),
    liveSizes: new Map(),
    measured: new Map(),
    externals: [],
  })

  it('selecting one of 150 nodes re-creates exactly one node object', () => {
    const design = bigDesign()
    expect(design.nodes).toHaveLength(150)
    const cache: NodeCache = new Map()
    const first = buildFlowNodes(inputs(design), cache)
    const t0 = performance.now()
    const second = buildFlowNodes(inputs(design, ['e7']), cache, first)
    const ms = performance.now() - t0
    const changed = second.filter((n, i) => n !== first[i])
    expect(changed.map((n) => n.id)).toEqual(['e7'])
    // A rebuild of the whole mapping for 150 nodes is far under a 16 ms frame.
    expect(ms).toBeLessThan(16)
  })

  it('moving one node re-creates that node only', () => {
    const design = bigDesign()
    const cache: NodeCache = new Map()
    const first = buildFlowNodes(inputs(design), cache)
    const live = { ...inputs(design), livePositions: new Map([['e3', { x: 99, y: 99 }]]) }
    const second = buildFlowNodes(live, cache, first)
    expect(second.filter((n, i) => n !== first[i]).map((n) => n.id)).toEqual(['e3'])
  })

  it('a new placement line reaches the card and re-creates that node only', () => {
    const design = bigDesign()
    const cache: NodeCache = new Map()
    const first = buildFlowNodes(inputs(design), cache)
    const placed = { ...inputs(design), placements: new Map([['e5', 'in s']]) }
    const second = buildFlowNodes(placed, cache, first)
    expect(second.filter((n, i) => n !== first[i]).map((n) => n.id)).toEqual(['e5'])
    const card = second.find((n) => n.id === 'e5')
    expect(card?.type === 'resource' && card.data.placement).toBe('in s')
  })
})

describe('the rendered refusal', () => {
  it('names the rule and links the lesson (ExplanationBlock)', async () => {
    const { NoticeCard } = await import('./overlays')
    load(scene().design)
    placeComponent('ec2', { parentId: 'vpc' })
    render(<NoticeCard />)
    const notice = screen.getByTestId('canvas-notice')
    expect(within(notice).getByText(/must be launched in a subnet/)).toBeInTheDocument()
    await userEvent.click(within(notice).getByRole('button', { name: 'Open lesson' }))
    expect(useShellStore.getState().lesson?.lessonId).toBe('ec2')
  })
})
