import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyTheme,
  initTheme,
  readStoredPreference,
  resolveTheme,
  THEME_STORAGE_KEY,
  useThemeStore,
} from '../theme/themeStore'

function mockMatchMedia(dark: boolean) {
  const listeners = new Set<() => void>()
  const mq = {
    matches: dark,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  }
  vi.stubGlobal('matchMedia', () => mq)
  return {
    flip(next: boolean) {
      mq.matches = next
      for (const l of listeners) l()
    },
  }
}

beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-theme')
})
afterEach(() => vi.unstubAllGlobals())

describe('theme', () => {
  it('resolveTheme maps system to the OS preference', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })

  it('applyTheme writes data-theme on <html>', () => {
    applyTheme('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('setPreference persists, applies and updates the store', () => {
    mockMatchMedia(false)
    useThemeStore.getState().setPreference('dark')
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(useThemeStore.getState()).toMatchObject({ preference: 'dark', resolved: 'dark' })
  })

  it('ignores junk in storage and survives storage that throws', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'purple')
    expect(readStoredPreference()).toBe('system')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect(readStoredPreference()).toBe('system')
    mockMatchMedia(false)
    expect(() => useThemeStore.getState().setPreference('light')).not.toThrow()
    expect(document.documentElement.dataset.theme).toBe('light')
    vi.restoreAllMocks()
  })

  it('initTheme applies the stored preference and follows the OS while on system', () => {
    const media = mockMatchMedia(false)
    localStorage.setItem(THEME_STORAGE_KEY, 'system')
    const stop = initTheme()
    expect(document.documentElement.dataset.theme).toBe('light')
    media.flip(true)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(useThemeStore.getState().resolved).toBe('dark')
    stop()
    media.flip(false)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('an explicit preference ignores OS changes', () => {
    const media = mockMatchMedia(false)
    localStorage.setItem(THEME_STORAGE_KEY, 'light')
    const stop = initTheme()
    media.flip(true)
    expect(document.documentElement.dataset.theme).toBe('light')
    stop()
  })
})
