import { create } from 'zustand'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'aws-playground:theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function isPreference(v: unknown): v is ThemePreference {
  return v === 'system' || v === 'light' || v === 'dark'
}

/** Stored preference, `system` when absent or when storage is unavailable (private window, blocked). */
export function readStoredPreference(): ThemePreference {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY)
    return isPreference(v) ? v : 'system'
  } catch {
    return 'system'
  }
}

function writeStoredPreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref)
  } catch {
    // Storage can be blocked; the theme still applies for this session.
  }
}

export function systemPrefersDark(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia(DARK_QUERY).matches
  } catch {
    return false
  }
}

export function resolveTheme(pref: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (pref === 'system') return systemDark ? 'dark' : 'light'
  return pref
}

/** Writes the resolved theme to <html data-theme> (the tokens switch on that attribute). */
export function applyTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.theme = resolved
}

interface ThemeState {
  preference: ThemePreference
  resolved: ResolvedTheme
  setPreference: (pref: ThemePreference) => void
}

const initialPreference = readStoredPreference()

export const useThemeStore = create<ThemeState>()((set) => ({
  preference: initialPreference,
  resolved: resolveTheme(initialPreference, systemPrefersDark()),
  setPreference: (preference) => {
    writeStoredPreference(preference)
    const resolved = resolveTheme(preference, systemPrefersDark())
    applyTheme(resolved)
    set({ preference, resolved })
  },
}))

/**
 * Applies the stored theme and follows the OS while the preference is `system`.
 * Call once at start-up; returns the cleanup. The inline script in index.html already set
 * the attribute before first paint, so this never flashes.
 */
export function initTheme(): () => void {
  const pref = readStoredPreference()
  const resolved = resolveTheme(pref, systemPrefersDark())
  applyTheme(resolved)
  useThemeStore.setState({ preference: pref, resolved })
  if (typeof matchMedia !== 'function') return () => {}
  const mq = matchMedia(DARK_QUERY)
  const onChange = () => {
    if (useThemeStore.getState().preference !== 'system') return
    const next = resolveTheme('system', mq.matches)
    applyTheme(next)
    useThemeStore.setState({ resolved: next })
  }
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}
