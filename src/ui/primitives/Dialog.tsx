import { cva, type VariantProps } from 'class-variance-authority'
import { X } from 'lucide-react'
import { AlertDialog as AlertDialogPrimitive, Dialog as DialogPrimitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../cn'
import { Button } from './Button'

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

const overlay = 'fixed inset-0 z-modal bg-scrim data-[state=open]:animate-fade-in'

const content = cva(
  [
    'fixed top-1/2 left-1/2 z-modal flex max-h-[85vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
    'rounded-xl border border-border bg-surface-raised text-fg shadow-overlay outline-none',
    'data-[state=open]:animate-pop-in',
  ],
  {
    variants: { size: { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-5xl' } },
    defaultVariants: { size: 'md' },
  },
)

export interface DialogContentProps
  extends Omit<ComponentProps<typeof DialogPrimitive.Content>, 'title'>,
    VariantProps<typeof content> {
  /** Required: every dialog is named. */
  title: ReactNode
  description?: ReactNode
  /** Keep the title for screen readers only. */
  hideTitle?: boolean
  /** Fixed footer (buttons). */
  footer?: ReactNode
  /** Hide the corner close button (the dialog must then offer its own way out). */
  hideClose?: boolean
}

/** Modal dialog. Focus is trapped, Esc and the close button dismiss it, focus returns to the trigger. */
export function DialogContent({
  title,
  description,
  hideTitle,
  footer,
  hideClose,
  size,
  className,
  children,
  ...props
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlay} />
      <DialogPrimitive.Content
        className={cn(content({ size }), className)}
        {...(description ? {} : { 'aria-describedby': undefined })}
        {...props}
      >
        <header className={cn('flex items-start gap-3 px-5 pt-4', hideTitle && 'sr-only')}>
          <div className="min-w-0 flex-1">
            <DialogPrimitive.Title className="text-lg font-semibold leading-6">
              {title}
            </DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="mt-1 text-sm text-fg-muted">
                {description}
              </DialogPrimitive.Description>
            ) : null}
          </div>
        </header>
        {hideClose ? null : (
          <DialogPrimitive.Close
            aria-label="Close"
            className="focus-ring absolute top-3 right-3 inline-flex size-7 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover hover:text-fg"
          >
            <X className="size-4" aria-hidden />
          </DialogPrimitive.Close>
        )}
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4">{children}</div>
        {footer ? (
          <footer className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
            {footer}
          </footer>
        ) : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  /** Extra detail, e.g. the list of things that will be removed. */
  children?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** `danger` styles the confirm button red; focus starts on Cancel in both cases. */
  tone?: 'default' | 'danger'
  onConfirm: () => void
  onCancel?: () => void
}

/** Ask before something that cannot be undone or that removes several things. Uses `alertdialog`. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className={overlay} />
        <AlertDialogPrimitive.Content
          className={cn(content({ size: 'sm' }), 'p-5')}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          <AlertDialogPrimitive.Title className="text-lg font-semibold leading-6">
            {title}
          </AlertDialogPrimitive.Title>
          {description ? (
            <AlertDialogPrimitive.Description className="mt-1 text-sm text-fg-muted">
              {description}
            </AlertDialogPrimitive.Description>
          ) : null}
          {children ? <div className="mt-3 min-h-0 overflow-auto text-sm">{children}</div> : null}
          <div className="mt-5 flex justify-end gap-2">
            <AlertDialogPrimitive.Cancel asChild>
              <Button variant="secondary" onClick={onCancel}>
                {cancelLabel}
              </Button>
            </AlertDialogPrimitive.Cancel>
            <AlertDialogPrimitive.Action asChild>
              <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </AlertDialogPrimitive.Action>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  )
}
