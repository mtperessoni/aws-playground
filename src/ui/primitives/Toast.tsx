import { CircleCheck, Info, OctagonX, TriangleAlert, X } from 'lucide-react'
import { Toaster as Sonner, toast } from 'sonner'
import { useThemeStore } from '../theme/themeStore'

/**
 * Notify with `toast.success('Saved')`, `toast.error(...)`, `toast.warning(...)`, `toast.info(...)`.
 * Pass `{ description, action: { label, onClick } }` for detail and a follow-up. Toasts are
 * announced politely and dismiss themselves, so never use one for something the learner must act on.
 */
export { toast }

/** Themed sonner host. Mounted once by the app shell. */
export function Toaster() {
  const theme = useThemeStore((s) => s.resolved)
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      closeButton
      visibleToasts={4}
      icons={{
        success: <CircleCheck className="size-4 text-ok-indicator" aria-hidden />,
        error: <OctagonX className="size-4 text-fail-indicator" aria-hidden />,
        warning: <TriangleAlert className="size-4 text-warn-indicator" aria-hidden />,
        info: <Info className="size-4 text-info-indicator" aria-hidden />,
        close: <X className="size-3.5" aria-hidden />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-[356px] items-start gap-3 rounded-lg border border-border bg-surface-raised p-3 text-sm text-fg shadow-lg',
          title: 'font-medium leading-5',
          description: 'text-xs text-fg-muted',
          icon: 'mt-0.5 shrink-0',
          content: 'flex-1',
          actionButton:
            'focus-ring ml-auto inline-flex h-7 shrink-0 items-center rounded-md bg-primary px-2.5 text-xs font-medium text-on-primary hover:bg-primary-hover',
          cancelButton:
            'focus-ring inline-flex h-7 shrink-0 items-center rounded-md border border-border-strong px-2.5 text-xs font-medium text-fg hover:bg-surface-hover',
          closeButton:
            'focus-ring absolute -top-1.5 -left-1.5 inline-flex size-5 items-center justify-center rounded-full border border-border-strong bg-surface text-fg-muted hover:text-fg',
        },
      }}
      style={{ zIndex: 'var(--z-toast)' as unknown as number }}
    />
  )
}
