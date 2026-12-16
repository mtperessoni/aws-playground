import { Monitor, Moon, Sun } from 'lucide-react'
import { SegmentedControl } from '../primitives/SegmentedControl'
import { type ThemePreference, useThemeStore } from './themeStore'

/** System / Light / Dark switch. Persists to localStorage and applies without a reload. */
export function ThemeToggle({ className }: { className?: string }) {
  const preference = useThemeStore((s) => s.preference)
  const setPreference = useThemeStore((s) => s.setPreference)
  return (
    <SegmentedControl<ThemePreference>
      aria-label="Theme"
      size="sm"
      className={className}
      value={preference}
      onValueChange={setPreference}
      options={[
        { value: 'system', icon: <Monitor />, ariaLabel: 'System theme' },
        { value: 'light', icon: <Sun />, ariaLabel: 'Light theme' },
        { value: 'dark', icon: <Moon />, ariaLabel: 'Dark theme' },
      ]}
    />
  )
}
