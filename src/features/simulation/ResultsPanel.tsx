import { BarChart3 } from 'lucide-react'
import { Badge, EmptyState, Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui'
import { AssumptionsPanel } from './AssumptionsPanel'
import { ChartsView } from './ChartsView'
import { ComparePanel } from './ComparePanel'
import { FailureReport } from './FailureReport'
import { t } from './i18n'
import { type ResultsTab, useIsStale, useSimStore } from './store'

/** The bottom panel: charts, first-failure report, comparison and assumptions of the last run. */
export function ResultsPanel() {
  const result = useSimStore((s) => s.result)
  const report = useSimStore((s) => s.report)
  const tab = useSimStore((s) => s.resultsTab)
  const setTab = useSimStore((s) => s.setResultsTab)
  const baseline = useSimStore((s) => s.baseline)
  const stale = useIsStale()

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as ResultsTab)} className="size-full min-h-0">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2">
        <TabsList aria-label={t('sim.results.tabs')} className="border-b-0">
          <TabsTrigger value="charts">{t('sim.results.charts')}</TabsTrigger>
          <TabsTrigger value="report">{t('sim.results.report')}</TabsTrigger>
          <TabsTrigger value="compare">
            {t('sim.results.compare')}
            {baseline ? (
              <Badge tone="brand" size="sm">
                {t('sim.results.pinnedMark')}
              </Badge>
            ) : null}
          </TabsTrigger>
          <TabsTrigger value="assumptions">{t('sim.results.assumptions')}</TabsTrigger>
        </TabsList>
        {stale ? (
          <Badge tone="warn" title={t('sim.stale.hint')}>
            {t('sim.stale.badge')}
          </Badge>
        ) : null}
      </div>
      <TabsContent value="charts" className="overflow-auto">
        {result ? (
          <ChartsView />
        ) : (
          <EmptyState
            icon={<BarChart3 />}
            title={t('sim.results.empty.title')}
            description={t('sim.results.empty.body')}
          />
        )}
      </TabsContent>
      <TabsContent value="report" className="overflow-auto p-3">
        {result && report ? (
          <FailureReport report={report} result={result} />
        ) : (
          <EmptyState
            icon={<BarChart3 />}
            title={t('sim.results.empty.title')}
            description={t('sim.results.empty.body')}
          />
        )}
      </TabsContent>
      <TabsContent value="compare" className="overflow-auto">
        <ComparePanel />
      </TabsContent>
      <TabsContent value="assumptions" className="overflow-auto">
        <AssumptionsPanel />
      </TabsContent>
    </Tabs>
  )
}
