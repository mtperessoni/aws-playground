import { ArrowLeftRight, CircleCheck, OctagonX, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { getComponent } from '@/core/catalog/registry'
import type { Design } from '@/core/design/schema'
import type { Hop, ReachResult } from '@/core/reachability'
import { type NodeOverlay, useOverlayStore } from '@/core/shell/overlayStore'
import { useSelectionStore } from '@/core/shell/selectionStore'
import { useDesignStore } from '@/core/store/designStore'
import { INTERNET_ID } from '@/modules/network/config'
import { canReach } from '@/modules/network/reachability'
import {
  Callout,
  Combobox,
  type ComboboxOption,
  EmptyState,
  Field,
  IconButton,
  NumberInput,
  ScrollArea,
} from '@/ui'
import { nodeName, parentPath } from './nodePaths'
import { say, t } from './strings'

/** Types that never send or receive traffic by themselves: containers and wiring components. */
const NOT_ENDPOINTS = new Set([
  'region',
  'az',
  'vpc',
  'subnet',
  'route-table',
  'internet-gateway',
  'nat-gateway',
  'security-group',
  'vpc-peering',
])

export function endpointOptions(design: Design): ComboboxOption[] {
  const internet: ComboboxOption = {
    value: INTERNET_ID,
    label: t('trace.internet', 'The internet'),
    description: t('trace.internet.help', 'Any address outside AWS'),
    keywords: ['public', 'outside', 'users'],
  }
  const nodes = design.nodes
    .filter((n) => !NOT_ENDPOINTS.has(n.type) && !getComponent(n.type)?.container)
    .map((n) => ({
      value: n.id,
      label: n.name || getComponent(n.type)?.label || n.type,
      description: [getComponent(n.type)?.label ?? n.type, parentPath(design, n)]
        .filter(Boolean)
        .join(' · '),
      keywords: [n.type, parentPath(design, n)],
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
  return [internet, ...nodes]
}

const VIA: Record<NonNullable<Hop['via']>['kind'], string> = {
  edge: 'Connection',
  route: 'Route table',
  'security-group': 'Security group',
  endpoint: 'VPC endpoint',
  peering: 'VPC peering',
  gateway: 'Gateway',
}

function label(design: Design, id: string): string {
  return id === INTERNET_ID ? t('trace.internet', 'The internet') : nodeName(design, id)
}

/** Paint the path on the canvas while the tool is open: ok on passed hops, fail on the blocking hop. */
function usePathOverlay(design: Design, result: ReachResult | null) {
  useEffect(() => {
    if (!result) return
    const known = new Set(design.nodes.map((n) => n.id))
    const mine: Record<string, NodeOverlay> = {}
    for (const hop of result.hops) {
      if (!known.has(hop.nodeId)) continue
      // The blocking hop wins over an earlier pass on the same node.
      if (!hop.ok || mine[hop.nodeId] === undefined)
        mine[hop.nodeId] = { status: hop.ok ? 'ok' : 'fail' }
    }
    const store = useOverlayStore.getState()
    const before: Record<string, NodeOverlay | undefined> = {}
    for (const id of Object.keys(mine)) before[id] = store.nodes[id]
    store.set({ nodes: { ...store.nodes, ...mine } })
    return () => {
      const live = { ...useOverlayStore.getState().nodes }
      for (const id of Object.keys(mine)) {
        // Only undo what is still ours; give another producer's status back.
        if (live[id] !== mine[id]) continue
        const prev = before[id]
        if (prev) live[id] = prev
        else delete live[id]
      }
      useOverlayStore.getState().set({ nodes: live })
    }
  }, [design, result])
}

function HopRow({ hop, index, design }: { hop: Hop; index: number; design: Design }) {
  const exists = design.nodes.some((n) => n.id === hop.nodeId)
  const name = label(design, hop.nodeId)
  const Icon = hop.ok ? CircleCheck : OctagonX
  const body = (
    <>
      <Icon
        className={
          hop.ok ? 'mt-0.5 size-4 shrink-0 text-ok-fg' : 'mt-0.5 size-4 shrink-0 text-fail-fg'
        }
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-sm font-medium text-fg">{name}</span>
          {hop.via ? <span className="text-xs text-fg-muted">{VIA[hop.via.kind]}</span> : null}
          <span
            className={
              hop.ok ? 'text-xs font-medium text-ok-fg' : 'text-xs font-medium text-fail-fg'
            }
          >
            {hop.ok ? t('trace.passed', 'Passes') : t('trace.blocked', 'Blocked here')}
          </span>
        </span>
        {hop.note ? (
          <span className="block text-sm leading-5 text-fg-muted">{say(hop.note)}</span>
        ) : null}
      </span>
    </>
  )
  return (
    <li
      data-ok={hop.ok}
      data-blocked={!hop.ok || undefined}
      aria-label={t('trace.hop', 'Step {{n}}: {{name}}', { n: index + 1, name })}
      className={
        hop.ok
          ? 'rounded-md border border-border bg-surface-raised'
          : 'rounded-md border border-fail-border bg-fail-subtle'
      }
    >
      {exists ? (
        <button
          type="button"
          onClick={() => useSelectionStore.getState().focus(hop.nodeId)}
          className="focus-ring flex w-full items-start gap-2 rounded-md p-2 text-left hover:bg-surface-hover"
        >
          {body}
        </button>
      ) : (
        <div className="flex items-start gap-2 p-2">{body}</div>
      )}
    </li>
  )
}

/** "Can A reach B?": the path hop by hop, with the hop that stops it highlighted (REQ-002.10). */
export function ReachabilityPanel() {
  const design = useDesignStore((s) => s.design)
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const [port, setPort] = useState<number | null>(null)
  const options = useMemo(() => endpointOptions(design), [design])

  const result = useMemo<ReachResult | null>(
    () => (from && to ? canReach(design, from, to, port === null ? {} : { port }) : null),
    [design, from, to, port],
  )
  usePathOverlay(design, result)

  const fromName = from ? label(design, from) : ''
  const toName = to ? label(design, to) : ''
  return (
    <ScrollArea className="size-full">
      <div className="flex flex-col gap-3 p-3">
        <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_auto_1fr_8rem]">
          <Field label={t('trace.from', 'From')}>
            <Combobox
              options={options}
              value={from}
              onValueChange={setFrom}
              placeholder={t('trace.pick', 'Pick a component')}
              searchPlaceholder={t('trace.search', 'Search components')}
            />
          </Field>
          <IconButton
            label={t('trace.swap', 'Swap from and to')}
            icon={<ArrowLeftRight />}
            onClick={() => {
              setFrom(to)
              setTo(from)
            }}
          />
          <Field label={t('trace.to', 'To')}>
            <Combobox
              options={options}
              value={to}
              onValueChange={setTo}
              placeholder={t('trace.pick', 'Pick a component')}
              searchPlaceholder={t('trace.search', 'Search components')}
            />
          </Field>
          <Field label={t('trace.port', 'Port (optional)')}>
            <NumberInput value={port} onValueChange={setPort} min={1} max={65535} hideSteppers />
          </Field>
        </div>
        {result ? (
          <div className="flex flex-col gap-3" data-testid="trace-result">
            <Callout
              tone={result.reachable ? 'success' : 'block'}
              title={
                result.reachable
                  ? t('trace.yes', '{{from}} can reach {{to}}', { from: fromName, to: toName })
                  : t('trace.no', '{{from}} cannot reach {{to}}', { from: fromName, to: toName })
              }
            >
              {result.reachable
                ? t('trace.yes.body', 'Every step below lets the traffic through.')
                : (say(result.blockedAt?.note) ??
                  t('trace.no.body', 'A step below stops the traffic.'))}
            </Callout>
            <ol aria-label={t('trace.path', 'Path')} className="flex flex-col gap-1.5">
              {result.hops.map((hop, i) => (
                <HopRow
                  // The same node can appear twice (its group, then its route): position is the identity.
                  // biome-ignore lint/suspicious/noArrayIndexKey: see above
                  key={i}
                  hop={hop}
                  index={i}
                  design={design}
                />
              ))}
            </ol>
          </div>
        ) : (
          <EmptyState
            icon={<Search />}
            title={t('trace.empty.title', 'Can A reach B?')}
            description={t(
              'trace.empty.body',
              'Pick two components. The path shows each security group, route table and gateway the traffic meets, and the one that stops it.',
            )}
          />
        )}
      </div>
    </ScrollArea>
  )
}
