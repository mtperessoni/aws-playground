import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Design } from '@/core/design/schema'
import type { JsonValue } from '@/core/json'
import { useOverlayStore } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useDesignStore } from '@/core/store/designStore'
import { addEdge, addNode, baseNetwork, edit, node, setConfig } from '@/modules/network/testkit'
import { ReachabilityPanel } from '../ReachabilityPanel'
import { load } from './support'

type User = ReturnType<typeof userEvent.setup>

/** Pick a component in one of the two pickers. */
async function choose(user: User, picker: 'From' | 'To', option: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name: picker }))
  await user.click(await screen.findByRole('option', { name: option }))
}

const result = () => screen.getByTestId('trace-result')
const blockedHop = () => result().querySelector('li[data-blocked]') as HTMLElement

async function ask(user: User, from: string | RegExp, to: string | RegExp, port?: string) {
  await choose(user, 'From', from)
  await choose(user, 'To', to)
  if (port) {
    const box = screen.getByRole('spinbutton', { name: 'Port (optional)' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: port } })
    fireEvent.blur(box)
  }
}

describe('REQ-002.10 reachability trace', () => {
  it('REQ-002.10 asks for two components before it answers', () => {
    load(baseNetwork())
    render(<ReachabilityPanel />)
    expect(screen.getByText('Can A reach B?')).toBeInTheDocument()
    expect(screen.queryByTestId('trace-result')).toBeNull()
  })

  it('REQ-002.10 a private instance without NAT is blocked at its route table, and that hop is highlighted', async () => {
    load(
      edit(baseNetwork(), (x) =>
        setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
      ),
    )
    render(<ReachabilityPanel />)
    await ask(userEvent.setup(), /^web/, /^The internet/)
    expect(result()).toHaveTextContent('web cannot reach The internet')
    expect(result()).toHaveTextContent('route table: no route to a NAT or internet gateway')
    const blocked = blockedHop()
    expect(blocked).toHaveAttribute('aria-label', expect.stringContaining('private-routes'))
    expect(blocked).toHaveTextContent('Blocked here')
    expect(blocked).toHaveTextContent('Route table')
    expect(result().querySelectorAll('li[data-blocked]')).toHaveLength(1)
    // The blocked hop is the last one, and the hops before it pass.
    const hops = within(result()).getAllByRole('listitem')
    expect(hops.at(-1)).toBe(blocked)
    for (const li of hops.slice(0, -1)) expect(li).toHaveAttribute('data-ok', 'true')
  })

  it('REQ-002.10 the same instance reaches the internet through the NAT gateway, hop by hop', async () => {
    load(baseNetwork())
    render(<ReachabilityPanel />)
    await ask(userEvent.setup(), /^web/, /^The internet/)
    expect(result()).toHaveTextContent('web can reach The internet')
    expect(result().querySelector('li[data-blocked]')).toBeNull()
    const names = within(result())
      .getAllByRole('listitem')
      .map((li) => li.getAttribute('aria-label') ?? '')
    expect(names.join(' | ')).toMatch(/private-routes.*nat-a.*public-routes.*igw/)
  })

  it('REQ-002.10 a security group that does not allow 443 blocks at the destination group', async () => {
    load(edit(baseNetwork(), (x) => setConfig(x, 'sg-app', { inbound: [] })))
    render(<ReachabilityPanel />)
    await ask(userEvent.setup(), /^alb/, /^web/, '443')
    expect(result()).toHaveTextContent('alb cannot reach web')
    const blocked = blockedHop()
    expect(blocked).toHaveAttribute('aria-label', expect.stringContaining('app-sg'))
    expect(blocked).toHaveTextContent('Security group')
  })

  it('REQ-002.10 the port matters: the ALB group is allowed on 443 and not on 8080', async () => {
    load(baseNetwork())
    render(<ReachabilityPanel />)
    const user = userEvent.setup()
    await ask(user, /^alb/, /^web/, '443')
    expect(result()).toHaveTextContent('alb can reach web')
    const box = screen.getByRole('spinbutton', { name: 'Port (optional)' })
    fireEvent.focus(box)
    fireEvent.change(box, { target: { value: '8080' } })
    fireEvent.blur(box)
    expect(result()).toHaveTextContent('alb cannot reach web')
    expect(blockedHop()).toHaveTextContent('Security group')
  })

  describe('REQ-002.9 peering is not transitive', () => {
    const route = (d: Design, table: string, destination: string, target: string) =>
      setConfig(d, table, {
        routes: [...(node(d, table).config.routes as JsonValue[]), { destination, target }],
      })
    function threeVpcs(): Design {
      return edit(baseNetwork(), (x) => {
        for (const [id, cidr] of [
          ['b', '10.1.0.0/16'],
          ['c', '10.2.0.0/16'],
        ] as const) {
          addNode(x, `vpc-${id}`, 'vpc', 'region', { cidr }, `vpc-${id}`)
          addNode(x, `az-${id}`, 'az', `vpc-${id}`, { zone: 'a' })
          addNode(x, `sub-${id}`, 'subnet', `az-${id}`, {
            cidr: cidr.replace('.0.0/16', '.1.0/24'),
          })
          addNode(x, `rt-${id}`, 'route-table', `vpc-${id}`, {
            main: false,
            routes: [{ destination: 'local', target: 'local' }],
          })
          addNode(x, `sg-${id}`, 'security-group', `vpc-${id}`, {
            inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '10.0.0.0/8' }],
            outbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '0.0.0.0/0' }],
          })
          addNode(x, `vm-${id}`, 'ec2', `sub-${id}`)
          addEdge(x, `a-${id}`, `sub-${id}`, `rt-${id}`)
          addEdge(x, `s-${id}`, `vm-${id}`, `sg-${id}`, 'security-group')
        }
        addEdge(x, 'e-web-sg-all', 'web', 'sg-b', 'security-group')
        setConfig(x, 'sg-app', {
          inbound: [{ protocol: 'all', fromPort: 0, toPort: 65535, cidr: '10.0.0.0/8' }],
        })
        for (const [p, v1, v2] of [
          ['pcx-ab', 'vpc', 'vpc-b'],
          ['pcx-bc', 'vpc-b', 'vpc-c'],
        ] as const) {
          addNode(x, p, 'vpc-peering', 'region')
          addEdge(x, `${p}-1`, p, v1, 'peering')
          addEdge(x, `${p}-2`, p, v2, 'peering')
        }
        route(x, 'rt-private', '10.1.0.0/16', 'pcx-ab')
        route(x, 'rt-private', '10.2.0.0/16', 'pcx-ab')
        route(x, 'rt-b', '10.0.0.0/16', 'pcx-ab')
        route(x, 'rt-b', '10.2.0.0/16', 'pcx-bc')
        route(x, 'rt-c', '10.1.0.0/16', 'pcx-bc')
      })
    }

    it('REQ-002.9 A reaches B and B reaches C, but A cannot reach C through B', async () => {
      load(threeVpcs())
      render(<ReachabilityPanel />)
      const user = userEvent.setup()
      await ask(user, /^vm-b/, /^vm-c/)
      expect(result()).toHaveTextContent('vm-b can reach vm-c')

      await user.click(screen.getByRole('button', { name: 'Swap from and to' }))
      await choose(user, 'From', /^web/)
      await choose(user, 'To', /^vm-c/)
      expect(result()).toHaveTextContent('web cannot reach vm-c')
      expect(result()).toHaveTextContent('not transitive')
      expect(blockedHop()).toHaveTextContent('VPC peering')
    })
  })

  it('REQ-002.10 clicking a hop selects its node on the canvas', async () => {
    load(baseNetwork())
    render(<ReachabilityPanel />)
    const user = userEvent.setup()
    await ask(user, /^web/, /^The internet/)
    await user.click(
      within(screen.getByRole('listitem', { name: /private-routes/ })).getByRole('button'),
    )
    expect(useSelectionStore.getState().focusNodeId).toBe('rt-private')
  })
})

describe('REQ-002.10 reachability overlay', () => {
  it('REQ-002.10 paints ok on the passed hops and fail on the blocking hop while open, and clears when closed', async () => {
    load(
      edit(baseNetwork(), (x) =>
        setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
      ),
    )
    useOverlayStore.getState().set({ nodes: { alb: { status: 'warn' }, web: { status: 'warn' } } })
    const { unmount } = render(<ReachabilityPanel />)
    await ask(userEvent.setup(), /^web/, /^The internet/)
    const nodes = useOverlayStore.getState().nodes
    expect(nodes['rt-private']).toEqual({ status: 'fail' })
    expect(nodes.web).toEqual({ status: 'ok' })
    // Somebody else's status survives.
    expect(nodes.alb).toEqual({ status: 'warn' })

    unmount()
    // ...including on a node of the path that the trace had painted over.
    expect(useOverlayStore.getState().nodes).toEqual({
      alb: { status: 'warn' },
      web: { status: 'warn' },
    })
  })

  it('REQ-002.10 follows the design: fixing the route turns the failing hop green', async () => {
    load(
      edit(baseNetwork(), (x) =>
        setConfig(x, 'rt-private', { routes: [{ destination: 'local', target: 'local' }] }),
      ),
    )
    render(<ReachabilityPanel />)
    await ask(userEvent.setup(), /^web/, /^The internet/)
    expect(useOverlayStore.getState().nodes['rt-private']?.status).toBe('fail')
    act(() =>
      useDesignStore.getState().commit((d) => {
        const rt = d.nodes.find((n) => n.id === 'rt-private')
        if (rt)
          rt.config = {
            ...rt.config,
            routes: [
              { destination: 'local', target: 'local' },
              { destination: '0.0.0.0/0', target: 'nat-a' },
            ],
          }
      }),
    )
    expect(result()).toHaveTextContent('web can reach The internet')
    expect(useOverlayStore.getState().nodes['rt-private']?.status).toBe('ok')
  })
})
