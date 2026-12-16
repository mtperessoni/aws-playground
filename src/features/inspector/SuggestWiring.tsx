import { Wand2 } from 'lucide-react'
import { useState } from 'react'
import type { Design } from '@/core/design/schema'
import { evaluateChange } from '@/core/rules/engine'
import { useDesignStore } from '@/core/store/designStore'
import {
  applySuggestion,
  suggestWiring,
  type WiringGoal,
  type WiringSuggestion,
} from '@/modules/network/suggest'
import { Button, Callout, SegmentedControl } from '@/ui'
import { FindingBlock } from './Outcome'
import { say, t } from './strings'

const GOALS: { value: WiringGoal; label: string }[] = [
  { value: 'public', label: 'Public' },
  { value: 'private-egress', label: 'Private + NAT' },
  { value: 'isolated', label: 'Isolated' },
]

const GOAL_HELP: Record<WiringGoal, string> = {
  public: 'A route to the internet gateway and public addresses: reachable from the internet.',
  'private-egress': 'A route to a NAT gateway: can reach out, nothing can reach in.',
  isolated: 'The local route only: no way in or out of the VPC.',
}

const isEmpty = (s: WiringSuggestion) =>
  s.nodes.length === 0 &&
  s.edges.length === 0 &&
  s.patches.length === 0 &&
  s.removeEdgeIds.length === 0

/** The design a suggestion produces, as the recipe `commit` takes (one undo step). */
function commitSuggestion(suggestion: WiringSuggestion): void {
  useDesignStore.getState().commit((d: Design) => {
    const next = applySuggestion(d, suggestion)
    d.nodes = next.nodes
    d.edges = next.edges
  })
}

/** "Suggest wiring" for a VPC or a subnet: preview what it would add, then apply it as one undo step. */
export function SuggestWiring({ nodeId, design }: { nodeId: string; design: Design }) {
  const [goal, setGoal] = useState<WiringGoal>('public')
  const [suggestion, setSuggestion] = useState<WiringSuggestion | null>(null)
  const [refused, setRefused] = useState<ReturnType<typeof evaluateChange>['blocking']>([])

  const preview = () => {
    setRefused([])
    setSuggestion(suggestWiring(design, nodeId, { goal }))
  }
  const apply = () => {
    if (!suggestion) return
    const live = useDesignStore.getState().design
    const verdict = evaluateChange(live, applySuggestion(live, suggestion))
    if (!verdict.allowed) {
      setRefused(verdict.blocking)
      return
    }
    commitSuggestion(suggestion)
    setSuggestion(null)
  }

  return (
    <section aria-label={t('suggest.title', 'Suggest wiring')} className="flex flex-col gap-2">
      <h4 className="text-sm font-medium leading-5 text-fg">
        {t('suggest.title', 'Suggest wiring')}
      </h4>
      <p className="text-xs text-fg-muted">
        {t(
          'suggest.help',
          'Adds the route table, routes and security group that give this network the access you pick.',
        )}
      </p>
      <SegmentedControl
        aria-label={t('suggest.goal', 'Wiring goal')}
        size="sm"
        value={goal}
        onValueChange={(g) => {
          setGoal(g)
          setSuggestion(null)
        }}
        options={GOALS.map((g) => ({ value: g.value, label: g.label }))}
      />
      <p className="text-xs text-fg-muted">{GOAL_HELP[goal]}</p>
      <div>
        <Button size="sm" leadingIcon={<Wand2 />} onClick={preview}>
          {t('suggest.preview', 'Suggest wiring')}
        </Button>
      </div>
      {suggestion ? (
        <div className="flex flex-col gap-2" data-testid="wiring-preview">
          <ul className="list-disc pl-5 text-sm text-fg">
            {suggestion.summary.map((s) => (
              <li key={s.key + JSON.stringify(s.params ?? {})}>{say(s)}</li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button variant="primary" size="sm" disabled={isEmpty(suggestion)} onClick={apply}>
              {t('suggest.apply', 'Apply')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setSuggestion(null)}>
              {t('suggest.dismiss', 'Dismiss')}
            </Button>
          </div>
        </div>
      ) : null}
      {refused.length ? (
        <Callout tone="block" title={t('suggest.refused', 'The suggestion was not applied')}>
          <div className="mt-2 flex flex-col gap-2">
            {refused.map((f) => (
              <FindingBlock key={f.key} finding={f} />
            ))}
          </div>
        </Callout>
      ) : null}
    </section>
  )
}
