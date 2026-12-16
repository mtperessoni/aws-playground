import {
  AlertTriangle,
  BookOpen,
  Boxes,
  ChartLine,
  Code,
  FileText,
  Gauge,
  Info,
  Layers,
  LayoutGrid,
  ListChecks,
  type LucideIcon,
  PanelsTopLeft,
  Play,
  Search,
  Settings,
  SlidersHorizontal,
  Terminal,
  Wrench,
} from 'lucide-react'

/**
 * Icons a `PanelContribution.icon` can name (kebab-case, PascalCase or lower case all work).
 * Unknown names fall back to a generic panel icon; add the icon here if a feature needs one.
 */
const ICONS: Record<string, LucideIcon> = {
  'alert-triangle': AlertTriangle,
  'triangle-alert': AlertTriangle,
  'book-open': BookOpen,
  boxes: Boxes,
  'chart-line': ChartLine,
  code: Code,
  'file-text': FileText,
  gauge: Gauge,
  info: Info,
  'layout-grid': LayoutGrid,
  layers: Layers,
  'list-checks': ListChecks,
  play: Play,
  search: Search,
  settings: Settings,
  'sliders-horizontal': SlidersHorizontal,
  terminal: Terminal,
  wrench: Wrench,
}

function normalise(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase()
}

export function PanelIcon({ name, className }: { name?: string; className?: string }) {
  const Icon = (name && ICONS[normalise(name)]) || PanelsTopLeft
  return <Icon className={className} aria-hidden />
}
