import { Command } from 'lucide-react'
import { Fragment, useContext } from 'react'
import type { ToolbarGroup } from '@/core/shell/contributions'
import { useShellStore } from '@/core/shell/shellStore'
import { IconButton, Separator, ThemeToggle } from '@/ui'
import { ContributionBoundary } from './ContributionBoundary'
import { ProjectName } from './ProjectName'
import { EmbeddedContext, useShellSource } from './shellSource'

export const COMMAND_PALETTE_DIALOG = 'command-palette'

const GROUPS: { id: ToolbarGroup; label: string }[] = [
  { id: 'file', label: 'File' },
  { id: 'edit', label: 'Edit' },
  { id: 'view', label: 'View' },
  { id: 'run', label: 'Run' },
  { id: 'help', label: 'Help' },
]

function Logo() {
  return (
    <svg
      viewBox="0 0 32 32"
      className="size-6 shrink-0"
      role="img"
      aria-label="AWS Playground logo"
    >
      <rect width="32" height="32" rx="8" fill="var(--primary)" />
      <path d="M8 21l8-12 8 12H8z" fill="var(--on-primary)" />
    </svg>
  )
}

/** Logo, project name, toolbar groups contributed by features, command palette and theme. */
export function TopBar() {
  const { getToolbar } = useShellSource()
  const Tag = useContext(EmbeddedContext) ? 'div' : 'header'
  const openDialog = useShellStore((s) => s.openDialog)
  const groups = GROUPS.map((g) => ({ ...g, items: getToolbar(g.id) })).filter(
    (g) => g.items.length > 0,
  )
  return (
    <Tag className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
      <div className="flex items-center gap-2">
        <Logo />
        <span className="text-base font-semibold tracking-tight">AWS Playground</span>
      </div>
      <Separator orientation="vertical" className="h-5" />
      <ProjectName />
      <nav aria-label="Toolbar" className="ml-2 flex items-center gap-1">
        {groups.map((g, i) => (
          <Fragment key={g.id}>
            {i > 0 ? <Separator orientation="vertical" className="mx-1 h-5" /> : null}
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings form semantics and borders we do not want in a toolbar */}
            <div
              role="group"
              aria-label={g.label}
              data-toolbar-group={g.id}
              className="flex items-center gap-1"
            >
              {g.items.map((t) => (
                <ContributionBoundary key={t.id} what={`${t.id} toolbar item`}>
                  <t.component />
                </ContributionBoundary>
              ))}
            </div>
          </Fragment>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <IconButton
          label="Command palette"
          shortcut="Ctrl+K"
          icon={<Command />}
          onClick={() => openDialog(COMMAND_PALETTE_DIALOG)}
        />
        <ThemeToggle />
      </div>
    </Tag>
  )
}
