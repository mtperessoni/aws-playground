import { ExternalLink } from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui'
import { InLinkContext } from './context'
import { useLessonData } from './data'

const CLOSE_DELAY_MS = 120

/**
 * A glossary term in a lesson (REQ-005.8): dotted underline, the definition and the AWS page in a
 * popover. Hover or Enter/Space opens it, Esc or a click outside closes it. Unknown terms render as
 * plain text (the content suite guarantees every term resolves).
 */
export function Term({ term, text }: { term: string; text: string }) {
  const { t, i18n } = useTranslation()
  const { glossary } = useLessonData()
  const entry = glossary.getGlossary(i18n.language).lookup(term)
  const [open, setOpen] = useState(false)
  const pinned = useRef(false)
  const viaKeyboard = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const content = useRef<HTMLDivElement>(null)
  const inLink = useContext(InLinkContext)

  useEffect(() => () => clearTimeout(timer.current), [])
  // A term inside a link stays text: a button cannot be nested in a link.
  if (!entry || inLink) return <>{text}</>

  const cancelClose = () => clearTimeout(timer.current)
  const hoverOpen = () => {
    cancelClose()
    viaKeyboard.current = false
    setOpen(true)
  }
  const hoverClose = () => {
    cancelClose()
    if (pinned.current) return
    timer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) pinned.current = false
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          data-term={entry.term}
          className="focus-ring cursor-help rounded-xs underline decoration-dotted decoration-fg-muted underline-offset-4 hover:bg-surface-hover"
          onPointerEnter={hoverOpen}
          onPointerLeave={hoverClose}
          onClick={(e) => {
            // Keep a popover that hover just opened: a click pins it instead of toggling it shut.
            e.preventDefault()
            viaKeyboard.current = e.detail === 0
            pinned.current = true
            // Already open (hover): Radix will not autofocus again, so move into it by hand.
            if (open && viaKeyboard.current) content.current?.querySelector('a')?.focus()
            setOpen(true)
          }}
        >
          {text}
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={content}
        aria-label={t('lessons.ui.glossaryOf', { term: entry.term })}
        className="flex w-72 flex-col gap-1.5"
        onPointerEnter={cancelClose}
        onPointerLeave={hoverClose}
        onOpenAutoFocus={(e) => {
          // A hover must not steal focus; Enter or Space moves it into the popover.
          if (!viaKeyboard.current) e.preventDefault()
        }}
      >
        <p className="text-sm font-semibold text-fg">{entry.term}</p>
        <p className="text-sm leading-5 text-fg-muted">{entry.definition}</p>
        <a
          href={entry.url}
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ring inline-flex items-center gap-1 self-start rounded-sm text-sm font-medium text-fg-link underline underline-offset-2 hover:no-underline"
        >
          {t('lessons.ui.awsDocs')}
          <ExternalLink className="size-3.5" aria-hidden />
          <span className="sr-only">{t('lessons.ui.opensInNewTab')}</span>
        </a>
      </PopoverContent>
    </Popover>
  )
}
