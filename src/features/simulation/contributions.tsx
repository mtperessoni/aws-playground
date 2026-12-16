import type { Contributions } from '@/core/shell/contributions'
import { t } from './i18n'
import { LoadPanel } from './LoadPanel'
import { ResultsPanel } from './ResultsPanel'
import { RunControls } from './RunControls'
import { SimulationDriver } from './SimulationDriver'
import { SuggestedLoadButton } from './SuggestedLoadButton'
import { LOAD_PANEL, RESULTS_PANEL } from './store'

/** PRD-004 UI: the load panel, the run controls, the results panel and the overlay driver. */
export default {
  panels: [
    {
      id: LOAD_PANEL,
      region: 'right',
      title: t('sim.panel.load'),
      icon: 'gauge',
      order: 40,
      component: LoadPanel,
    },
    {
      id: RESULTS_PANEL,
      region: 'bottom',
      title: t('sim.panel.results'),
      icon: 'chart-line',
      order: 40,
      component: ResultsPanel,
    },
  ],
  toolbar: [
    { id: 'sim-run', group: 'run', order: 10, component: RunControls },
    { id: 'sim-suggested-load', group: 'run', order: 20, component: SuggestedLoadButton },
  ],
  overlays: [{ id: 'sim-driver', component: SimulationDriver }],
} satisfies Contributions
