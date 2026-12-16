import { lazy, Suspense } from 'react'
import { Spinner, Toaster, TooltipProvider } from '@/ui'
import './discover'
import { useRoute } from './route'
import { Shell } from './Shell'

// The gallery is only needed at #/design-system, so it stays out of the main bundle.
const Gallery = lazy(() => import('./gallery/Gallery'))

/** Root: hash routing (`#/` the app, `#/design-system` the gallery) plus the global toaster. */
export function App() {
  const route = useRoute()
  return (
    <TooltipProvider delayDuration={400}>
      {route === 'design-system' ? (
        <Suspense
          fallback={
            <div className="flex h-screen items-center justify-center">
              <Spinner size="lg" />
            </div>
          }
        >
          <Gallery />
        </Suspense>
      ) : (
        <Shell />
      )}
      <Toaster />
    </TooltipProvider>
  )
}
