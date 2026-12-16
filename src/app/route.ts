import { useSyncExternalStore } from 'react'

export type Route = 'app' | 'design-system'

/** `#/` (or nothing) is the app, `#/design-system` the living gallery. Unknown hashes open the app. */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').split(/[?#]/)[0] ?? ''
  return path === 'design-system' ? 'design-system' : 'app'
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange)
  return () => window.removeEventListener('hashchange', onChange)
}

export function useRoute(): Route {
  return useSyncExternalStore(
    subscribe,
    () => parseRoute(window.location.hash),
    () => 'app',
  )
}

export function navigate(route: Route): void {
  window.location.hash = route === 'app' ? '#/' : `#/${route}`
}
