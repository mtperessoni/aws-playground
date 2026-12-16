import type { Contributions } from '@/core/shell/contributions'
import { ReachabilityPanel } from './ReachabilityPanel'
import { SettingsAutoOpen } from './SettingsAutoOpen'
import { SettingsPanel } from './SettingsPanel'
import { ProblemsChip, ViolationsPanel } from './ViolationsPanel'

/**
 * The inspector: what the selected component is (settings), what is wrong with the design
 * (problems) and whether traffic can get from one component to another (reachability).
 */
export default {
  panels: [
    {
      id: 'settings',
      region: 'right',
      title: 'Settings',
      icon: 'settings',
      order: 10,
      defaultOpen: true,
      component: SettingsPanel,
    },
    {
      id: 'problems',
      region: 'bottom',
      title: 'Problems',
      icon: 'alert-triangle',
      order: 10,
      component: ViolationsPanel,
    },
    {
      id: 'reachability',
      region: 'bottom',
      title: 'Reachability',
      icon: 'search',
      order: 20,
      component: ReachabilityPanel,
    },
  ],
  toolbar: [{ id: 'problems-count', group: 'view', order: 50, component: ProblemsChip }],
  overlays: [{ id: 'inspector-settings-auto-open', component: SettingsAutoOpen }],
} satisfies Contributions
