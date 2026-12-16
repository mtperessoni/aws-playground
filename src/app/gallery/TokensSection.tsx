import { useEffect, useState } from 'react'
import { CATEGORY_STYLES, type CategoryId, ComponentIcon, cn, useThemeStore } from '@/ui'
import { Demo, Section } from './parts'

/** Reads the resolved value of a CSS variable so the gallery shows what the theme really uses. */
function useVar(name: string): string {
  const theme = useThemeStore((s) => s.resolved)
  const [value, setValue] = useState('')
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-read when the theme changes
  useEffect(() => {
    setValue(getComputedStyle(document.documentElement).getPropertyValue(name).trim())
  }, [name, theme])
  return value
}

function Swatch({ token, className }: { token: string; className?: string }) {
  const value = useVar(`--${token}`)
  return (
    <li
      className="flex items-center gap-3 rounded-md border border-border bg-surface p-2"
      data-token={token}
    >
      <span
        aria-hidden
        className={cn('size-9 shrink-0 rounded-md border border-border-strong', className)}
        style={{ background: `var(--${token})` }}
      />
      <span className="min-w-0">
        <code className="block truncate text-xs text-fg">--{token}</code>
        <code className="block truncate text-xs text-fg-muted">{value}</code>
      </span>
    </li>
  )
}

function SwatchGrid({ label, tokens }: { label: string; tokens: string[] }) {
  return (
    <ul aria-label={label} className="grid w-full grid-cols-2 gap-2 lg:grid-cols-3 xl:grid-cols-4">
      {tokens.map((t) => (
        <Swatch key={t} token={t} />
      ))}
    </ul>
  )
}

const STATUSES = ['ok', 'warn', 'fail', 'info'] as const
const CATEGORIES: CategoryId[] = [
  'network',
  'compute',
  'data',
  'messaging',
  'edge',
  'containers',
  'observability',
  'external',
]

const TYPE_SCALE = [
  ['text-3xl', '3xl · 28/36', 'Page title'],
  ['text-2xl', '2xl · 22/30', 'Section title'],
  ['text-xl', 'xl · 18/28', 'Panel title'],
  ['text-lg', 'lg · 16/24', 'Dialog title, card title'],
  ['text-base', 'base · 14/22', 'Body text (default)'],
  ['text-sm', 'sm · 13/20', 'Dense controls, tables'],
  ['text-xs', 'xs · 12/16', 'Captions, badges, hints'],
] as const

const SPACING = [1, 2, 3, 4, 6, 8, 12, 16] as const
const SPACING_CLASS: Record<number, string> = {
  1: 'w-1',
  2: 'w-2',
  3: 'w-3',
  4: 'w-4',
  6: 'w-6',
  8: 'w-8',
  12: 'w-12',
  16: 'w-16',
}
const RADII = [
  'rounded-xs',
  'rounded-sm',
  'rounded-md',
  'rounded-lg',
  'rounded-xl',
  'rounded-2xl',
  'rounded-full',
]
const SHADOWS = ['shadow-xs', 'shadow-sm', 'shadow-md', 'shadow-lg', 'shadow-overlay']
const Z = [
  'base',
  'sticky',
  'panel',
  'canvas-overlay',
  'dropdown',
  'modal',
  'popover',
  'toast',
  'tooltip',
]
const DURATIONS = ['fast', 'base', 'slow'] as const
const DURATION_CLASS = {
  fast: 'duration-fast',
  base: 'duration-base',
  slow: 'duration-slow',
} as const

function MotionDemo() {
  const [on, setOn] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setOn((v) => !v)}
        className="focus-ring self-start rounded-md border border-border-strong px-3 py-1.5 text-sm font-medium hover:bg-surface-hover"
        aria-pressed={on}
      >
        Toggle motion demo
      </button>
      {DURATIONS.map((d) => (
        <div key={d} className="flex items-center gap-3">
          <code className="w-28 text-xs text-fg-muted">duration-{d}</code>
          <div className="relative h-3 w-64 rounded-full bg-surface-active">
            <div
              className={cn(
                'absolute top-0 h-3 w-8 rounded-full bg-primary transition-[left] ease-standard',
                DURATION_CLASS[d],
                on ? 'left-[calc(100%-2rem)]' : 'left-0',
              )}
            />
          </div>
        </div>
      ))}
      <p className="text-xs text-fg-muted">
        All transitions and animations shrink to near zero when the system asks for reduced motion.
      </p>
    </div>
  )
}

export function TokensSection() {
  return (
    <Section
      id="tokens"
      title="Tokens"
      description="Every colour, size and motion value lives in src/ui/tokens.css. Features use the semantic names below through Tailwind classes (bg-surface, text-fg-muted, border-border) and never a raw value. Switch the theme in the header to see them change."
    >
      <Demo
        title="Surfaces and lines"
        note="bg-bg is the app background; surfaces stack on it. border-strong is for control edges (3:1)."
      >
        <SwatchGrid
          label="Surface tokens"
          tokens={[
            'bg',
            'surface',
            'surface-raised',
            'surface-sunken',
            'surface-hover',
            'surface-active',
            'surface-inverse',
            'border',
            'border-strong',
          ]}
        />
      </Demo>

      <Demo
        title="Text"
        note="Every text token passes WCAG AA (4.5:1) on every surface in both themes."
      >
        <div className="grid w-full grid-cols-2 gap-3 lg:grid-cols-5">
          {(
            [
              ['fg', 'text-fg'],
              ['fg-muted', 'text-fg-muted'],
              ['fg-subtle', 'text-fg-subtle'],
              ['fg-link', 'text-fg-link'],
              ['primary-fg', 'text-primary-fg'],
            ] as const
          ).map(([token, cls]) => (
            <div key={token} className="rounded-md border border-border bg-surface p-3">
              <p className={cn('text-lg font-semibold', cls)}>Aa Bb 0123</p>
              <code className="text-xs text-fg-muted">{cls}</code>
            </div>
          ))}
          <div className="rounded-md bg-surface-inverse p-3">
            <p className="text-lg font-semibold text-fg-inverse">Aa Bb 0123</p>
            <code className="text-xs text-fg-inverse">text-fg-inverse</code>
          </div>
        </div>
      </Demo>

      <Demo
        title="Brand"
        note="Primary actions, selection and the focus ring. Never use brand colour for status."
      >
        <SwatchGrid
          label="Brand tokens"
          tokens={[
            'primary',
            'primary-hover',
            'primary-active',
            'primary-subtle',
            'primary-border',
            'focus',
          ]}
        />
      </Demo>

      <Demo
        title="Status"
        note="ok / warn / fail / info. Pair a colour with an icon or a word, never colour alone. -fg is text on -subtle; -solid takes white text; -indicator is for bars, dots and borders."
      >
        <div className="grid w-full grid-cols-2 gap-3 lg:grid-cols-4">
          {STATUSES.map((s) => (
            <div
              key={s}
              className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3"
              data-status-group={s}
            >
              <div
                className="rounded-md border p-2 text-sm font-medium"
                style={{
                  background: `var(--${s}-subtle)`,
                  borderColor: `var(--${s}-border)`,
                  color: `var(--${s}-fg)`,
                }}
              >
                {s}: subtle, border, fg
              </div>
              <div
                className="rounded-md p-2 text-sm font-medium"
                style={{ background: `var(--${s}-solid)`, color: 'var(--on-solid)' }}
              >
                {s}-solid with on-solid
              </div>
              <div className="flex items-center gap-2 text-xs text-fg-muted">
                <span
                  className="size-3 rounded-full"
                  style={{ background: `var(--${s}-indicator)` }}
                  aria-hidden
                />
                {s}-indicator
              </div>
            </div>
          ))}
        </div>
      </Demo>

      <Demo
        title="Component categories"
        note="Colour of each category's icon and tint. The icon shape differs too, so the category never depends on colour."
      >
        <ul aria-label="Category colours" className="grid w-full grid-cols-2 gap-2 lg:grid-cols-4">
          {CATEGORIES.map((c) => (
            <li
              key={c}
              className="flex items-center gap-3 rounded-md border border-border bg-surface p-2"
              data-category={c}
            >
              <ComponentIcon
                tile
                size="lg"
                category={c}
                id={
                  {
                    network: 'vpc',
                    compute: 'ec2',
                    data: 'rds',
                    messaging: 'sqs',
                    edge: 'cloudfront',
                    containers: 'eks-cluster',
                    observability: 'agent-datadog',
                    external: 'clients',
                  }[c]
                }
              />
              <span>
                <span className="block text-sm font-medium text-fg">
                  {CATEGORY_STYLES[c].label}
                </span>
                <code className="text-xs text-fg-muted">cat-{c}</code>
              </span>
            </li>
          ))}
        </ul>
      </Demo>

      <Demo
        title="Typography"
        note="Inter Variable for the interface, JetBrains Mono Variable for code, CIDRs, ids and numbers that must align."
      >
        <div className="flex w-full flex-col gap-2 rounded-md border border-border bg-surface p-4">
          {TYPE_SCALE.map(([cls, size, use]) => (
            <div key={cls} className="flex items-baseline gap-4">
              <code className="w-28 shrink-0 text-xs text-fg-muted">{size}</code>
              <span className={cn(cls, 'truncate text-fg')}>
                The quick brown fox jumps over the lazy dog
              </span>
              <span className="ml-auto shrink-0 text-xs text-fg-muted">{use}</span>
            </div>
          ))}
          <div className="mt-2 flex items-baseline gap-4 border-t border-border pt-3">
            <code className="w-28 shrink-0 text-xs text-fg-muted">font-mono</code>
            <span className="font-mono text-sm text-fg">
              10.0.0.0/16 · 192.168.1.0/24 · sg-0a1b2c3d · 1,234.56 req/s
            </span>
          </div>
        </div>
      </Demo>

      <Demo
        title="Spacing, radius and elevation"
        note="Spacing is a 4 px scale (Tailwind's p-1 = 4 px). Use scale steps only; no arbitrary pixel values."
      >
        <div className="flex w-full flex-wrap gap-8">
          <div className="flex flex-col gap-1.5">
            {SPACING.map((n) => (
              <div key={n} className="flex items-center gap-2">
                <code className="w-10 text-xs text-fg-muted">{n * 4}px</code>
                <div className={cn('h-3 rounded-xs bg-primary', SPACING_CLASS[n])} />
              </div>
            ))}
          </div>
          <ul aria-label="Radius scale" className="flex flex-wrap items-start gap-3">
            {RADII.map((r) => (
              <li key={r} className="flex flex-col items-center gap-1">
                <div className={cn('size-14 border-2 border-primary bg-primary-subtle', r)} />
                <code className="text-xs text-fg-muted">{r.replace('rounded-', '')}</code>
              </li>
            ))}
          </ul>
          <ul aria-label="Shadow scale" className="flex flex-wrap items-start gap-4">
            {SHADOWS.map((s) => (
              <li key={s} className="flex flex-col items-center gap-2">
                <div className={cn('size-14 rounded-lg bg-surface-raised', s)} />
                <code className="text-xs text-fg-muted">{s.replace('shadow-', '')}</code>
              </li>
            ))}
          </ul>
        </div>
      </Demo>

      <Demo
        title="Layers and motion"
        note="z-index only through these names (z-modal, z-tooltip, ...). Durations and easing are tokens too."
      >
        <div className="flex w-full flex-wrap gap-10">
          <ol aria-label="Layer order" className="flex flex-col gap-1">
            {Z.map((z, i) => (
              <li key={z} className="flex items-center gap-2 text-xs">
                <span className="w-5 text-right font-mono text-fg-muted">{i}</span>
                <code className="text-fg">z-{z}</code>
              </li>
            ))}
          </ol>
          <MotionDemo />
        </div>
      </Demo>
    </Section>
  )
}
