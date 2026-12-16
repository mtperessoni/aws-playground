import { Copy } from 'lucide-react'
import { IconButton, toast } from '@/ui'
import { t } from './strings'

/**
 * The generated manifest beside a form (REQ-008.8): read-only text with a copy button. YAML for
 * Kubernetes objects, JSON for ECS. It is a focusable region so the keyboard can scroll it.
 */
export function ManifestPane({
  format,
  text,
  title,
}: {
  format: 'yaml' | 'json'
  text: string
  /** Names the pane ("Deployment manifest"); the format is added. */
  title?: string
}) {
  const label = `${title ?? t('manifest', 'Manifest')} (${format.toUpperCase()})`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t('copied', 'Copied the {{format}}', { format: format.toUpperCase() }))
    } catch {
      toast.error(t('copyFailed', 'The browser did not allow copying. Select the text instead.'))
    }
  }
  return (
    <section
      aria-label={label}
      data-testid="manifest-pane"
      data-format={format}
      className="flex min-w-0 flex-col gap-2"
    >
      <div className="flex items-center gap-2">
        <h4 className="min-w-0 flex-1 truncate text-sm font-medium leading-5 text-fg">
          {t('generated', 'Generated {{format}}', { format: format.toUpperCase() })}
          <span className="ml-2 text-xs font-normal text-fg-muted">
            {t('readOnly', 'read-only')}
          </span>
        </h4>
        <IconButton
          label={t('copy', 'Copy {{format}}', { format: format.toUpperCase() })}
          icon={<Copy />}
          size="sm"
          onClick={() => void copy()}
        />
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a <pre> keeps the whitespace of the manifest */}
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard
        tabIndex={0}
        role="region"
        aria-label={t('text', '{{label}} text', { label })}
        data-testid="manifest-text"
        className="focus-ring max-h-[60vh] min-h-24 overflow-auto rounded-md border border-border bg-surface-sunken p-3 font-mono text-xs leading-5 text-fg"
      >
        {text}
      </pre>
    </section>
  )
}
