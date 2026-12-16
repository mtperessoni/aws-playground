import { cva, type VariantProps } from 'class-variance-authority'
import {
  Activity,
  Anchor,
  Archive,
  ArrowLeftRight,
  Boxes,
  Cable,
  Cloud,
  Container,
  Cpu,
  Database,
  DatabaseZap,
  Eye,
  Gauge,
  Globe,
  Layers,
  ListOrdered,
  type LucideIcon,
  MapPin,
  MemoryStick,
  Network,
  Plug,
  Radio,
  Rocket,
  Route,
  Satellite,
  Scale,
  ScrollText,
  Server,
  ShieldCheck,
  Ship,
  Shuffle,
  Split,
  Telescope,
  Users,
  Warehouse,
  Waypoints,
  Workflow,
  Zap,
} from 'lucide-react'
import { cn } from '../cn'
import { CATEGORY_STYLES, type CategoryId, categoryOf } from './categories'

/** Icon per component id (engineering guide section 7). Keys are the ids written in saved files. */
const ICONS: Record<string, LucideIcon> = {
  region: MapPin,
  az: Warehouse,
  vpc: Cloud,
  subnet: Network,
  'route-table': Route,
  'internet-gateway': Globe,
  'nat-gateway': ArrowLeftRight,
  'security-group': ShieldCheck,
  'vpc-endpoint': Plug,
  'vpc-peering': Cable,
  ec2: Server,
  'auto-scaling-group': Layers,
  alb: Scale,
  nlb: Shuffle,
  lambda: Zap,
  rds: Database,
  elasticache: MemoryStick,
  dynamodb: DatabaseZap,
  s3: Archive,
  sqs: ListOrdered,
  'api-gateway': Waypoints,
  cloudfront: Radio,
  route53: Split,
  clients: Users,
  'eks-cluster': Ship,
  'eks-node-group': Boxes,
  'fargate-profile': Cpu,
  'ecs-cluster': Container,
  'ecs-service': Workflow,
  'agent-newrelic': Activity,
  'agent-datadog': Eye,
  'agent-cloudwatch': Gauge,
  'agent-otel': Telescope,
  'agent-fluent-bit': ScrollText,
  backend: Satellite,
  // Generic words a module may use as its `icon` key.
  server: Server,
  database: Database,
  queue: ListOrdered,
  storage: Archive,
  network: Network,
  cloud: Cloud,
  container: Container,
  rocket: Rocket,
  anchor: Anchor,
}

/** Shown for an id nobody mapped: a box, so a new component still renders. */
const FALLBACK: LucideIcon = Boxes

export const COMPONENT_ICON_IDS = Object.keys(ICONS)

export function hasComponentIcon(key: string): boolean {
  return key in ICONS
}

const tile = cva('inline-flex shrink-0 items-center justify-center', {
  variants: {
    size: {
      sm: 'size-6 rounded-md [&_svg]:size-3.5',
      md: 'size-8 rounded-md [&_svg]:size-4',
      lg: 'size-10 rounded-lg [&_svg]:size-5',
    },
  },
  defaultVariants: { size: 'md' },
})

const bare = cva('shrink-0', {
  variants: { size: { sm: 'size-3.5', md: 'size-4', lg: 'size-5' } },
  defaultVariants: { size: 'md' },
})

export interface ComponentIconProps extends VariantProps<typeof tile> {
  /** Component id (`nat-gateway`). */
  id?: string
  /** `ComponentDefinition.icon` key; wins over `id` when both are given. */
  icon?: string
  /** `ComponentDefinition.category`; derived from `id` when omitted. */
  category?: CategoryId
  /** Draw a tinted square behind the icon. */
  tile?: boolean
  /** Accessible name. Leave out when the component name is written next to the icon. */
  label?: string
  className?: string
}

/** The icon of an AWS component, coloured by its category. Unknown ids fall back to a generic box. */
export function ComponentIcon({
  id,
  icon,
  category,
  size,
  tile: withTile,
  label,
  className,
}: ComponentIconProps) {
  const key = icon && icon in ICONS ? icon : id
  const Icon = (key && ICONS[key]) || FALLBACK
  const style = CATEGORY_STYLES[category ?? (id ? categoryOf(id) : 'external')]
  const a11y = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const }
  if (withTile) {
    return (
      <span className={cn(tile({ size }), style.tint, style.text, className)} {...a11y}>
        <Icon aria-hidden />
      </span>
    )
  }
  return (
    <span className={cn('inline-flex', style.text, className)} {...a11y}>
      <Icon className={bare({ size })} aria-hidden />
    </span>
  )
}
