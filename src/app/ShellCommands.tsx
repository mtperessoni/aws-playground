import { LayoutDashboard, Monitor, Moon, Palette, PanelsTopLeft, Sun } from 'lucide-react'
import { useEffect } from 'react'
import { useShellStore } from '@/core/shell/shellStore'
import { type CommandItemDef, CommandPalette, useThemeStore } from '@/ui'
import { navigate } from './route'
import { useShellSource } from './shellSource'
import { COMMAND_PALETTE_DIALOG } from './TopBar'

/** Ctrl/Cmd+K command palette: open any panel, change theme, visit the design system. */
export function ShellCommands() {
  const { getPanels } = useShellSource()
  const open = useShellStore((s) => Boolean(s.dialogs[COMMAND_PALETTE_DIALOG]))
  const openDialog = useShellStore((s) => s.openDialog)
  const closeDialog = useShellStore((s) => s.closeDialog)
  const openPanel = useShellStore((s) => s.openPanel)
  const setTheme = useThemeStore((s) => s.setPreference)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (useShellStore.getState().dialogs[COMMAND_PALETTE_DIALOG])
          closeDialog(COMMAND_PALETTE_DIALOG)
        else openDialog(COMMAND_PALETTE_DIALOG)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openDialog, closeDialog])

  const items: CommandItemDef[] = [
    ...getPanels().map((p) => ({
      id: `panel:${p.id}`,
      label: `Open ${p.title}`,
      group: 'Panels',
      icon: <PanelsTopLeft />,
      onSelect: () => openPanel(p.id, p.region),
    })),
    {
      id: 'theme:system',
      label: 'Theme: follow system',
      group: 'Appearance',
      icon: <Monitor />,
      onSelect: () => setTheme('system'),
    },
    {
      id: 'theme:light',
      label: 'Theme: light',
      group: 'Appearance',
      icon: <Sun />,
      onSelect: () => setTheme('light'),
    },
    {
      id: 'theme:dark',
      label: 'Theme: dark',
      group: 'Appearance',
      icon: <Moon />,
      onSelect: () => setTheme('dark'),
    },
    {
      id: 'go:app',
      label: 'Go to the builder',
      group: 'Navigate',
      icon: <LayoutDashboard />,
      onSelect: () => navigate('app'),
    },
    {
      id: 'go:design-system',
      label: 'Open the design system',
      group: 'Navigate',
      icon: <Palette />,
      keywords: ['gallery', 'tokens', 'components'],
      onSelect: () => navigate('design-system'),
    },
  ]

  return (
    <CommandPalette
      open={open}
      onOpenChange={(o) =>
        o ? openDialog(COMMAND_PALETTE_DIALOG) : closeDialog(COMMAND_PALETTE_DIALOG)
      }
      items={items}
    />
  )
}
