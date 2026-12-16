import { ArrowLeft } from 'lucide-react'
import { Button, ThemeToggle } from '@/ui'
import { CanvasSection } from './CanvasSection'
import { DisplaySection } from './DisplaySection'
import { DomainSection } from './DomainSection'
import { FormsSection } from './FormsSection'
import { OverlaysSection } from './OverlaysSection'
import { ShellSection } from './ShellSection'
import { TokensSection } from './TokensSection'

const SECTIONS = [
  { id: 'tokens', label: 'Tokens' },
  { id: 'forms', label: 'Buttons and forms' },
  { id: 'overlays', label: 'Overlays and menus' },
  { id: 'display', label: 'Navigation, feedback, data' },
  { id: 'domain', label: 'Domain visuals' },
  { id: 'canvas', label: 'Canvas composition' },
  { id: 'shell', label: 'App shell' },
] as const

function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  document.getElementById(`${id}-title`)?.focus({ preventScroll: true })
}

/** Living gallery at `#/design-system`: every token, primitive and domain visual in one page. */
export default function Gallery() {
  return (
    <div className="min-h-screen min-w-[1024px] bg-bg text-fg">
      <header className="sticky top-0 z-sticky flex h-14 items-center gap-4 border-b border-border bg-surface px-6">
        <Button asChild variant="ghost" size="sm" leadingIcon={<ArrowLeft />}>
          <a href="#/">Back to the app</a>
        </Button>
        <h1 className="text-xl font-semibold tracking-tight">AWS Playground design system</h1>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-fg-muted">Theme</span>
          <ThemeToggle />
        </div>
      </header>
      <div className="mx-auto flex max-w-[1500px] gap-8 px-6">
        <nav
          aria-label="Gallery sections"
          className="sticky top-14 hidden h-[calc(100vh-3.5rem)] w-52 shrink-0 py-6 lg:block"
        >
          <ul className="flex flex-col gap-0.5">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => goTo(s.id)}
                  className="focus-ring w-full rounded-md px-3 py-1.5 text-left text-sm text-fg-muted hover:bg-surface-hover hover:text-fg"
                >
                  {s.label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <main id="gallery-main" className="min-w-0 flex-1 pb-24">
          <TokensSection />
          <FormsSection />
          <OverlaysSection />
          <DisplaySection />
          <DomainSection />
          <CanvasSection />
          <ShellSection />
        </main>
      </div>
    </div>
  )
}
