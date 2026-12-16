import { FastForward, Pause, Play, RotateCcw, SkipForward, Square } from 'lucide-react'
import { Button, IconButton, Select } from '@/ui'
import { MAX_SPEED, MIN_SPEED } from './engine'
import { formatClock } from './format'
import { t } from './i18n'
import { useIsStale, useSimStore } from './store'

export const SPEEDS = [1, 2, 5, 10, 30, 60].filter((s) => s >= MIN_SPEED && s <= MAX_SPEED)

/** The toolbar `run` group (REQ-004.10): Run, Pause / Resume, Step, Stop, speed 1x to 60x and the clock. */
export function RunControls() {
  const phase = useSimStore((s) => s.phase)
  const playback = useSimStore((s) => s.playback)
  const speed = useSimStore((s) => s.speed)
  const run = useSimStore((s) => s.run)
  const play = useSimStore((s) => s.play)
  const pause = useSimStore((s) => s.pause)
  const resume = useSimStore((s) => s.resume)
  const step = useSimStore((s) => s.step)
  const stop = useSimStore((s) => s.stop)
  const setSpeed = useSimStore((s) => s.setSpeed)
  const walking = useSimStore((s) => s.walk !== null)
  const skipWalk = useSimStore((s) => s.skipWalk)
  const stale = useIsStale()

  const busy = phase !== 'idle'
  const hasRun = playback !== null && !stale
  const playing = hasRun && playback.playing
  const atStart = hasRun && playback.position === 0
  const finished = hasRun && playback.finished
  const toggle = walking
    ? { label: t('sim.controls.skipIntro'), icon: <FastForward />, onClick: skipWalk }
    : playing
      ? { label: t('sim.controls.pause'), icon: <Pause />, onClick: pause }
      : finished || atStart
        ? { label: t('sim.controls.replay'), icon: <RotateCcw />, onClick: play }
        : { label: t('sim.controls.resume'), icon: <Play />, onClick: resume }

  return (
    <>
      <Button
        size="sm"
        variant="primary"
        leadingIcon={<Play aria-hidden />}
        loading={busy}
        onClick={() => void run()}
      >
        {t('sim.controls.run')}
      </Button>
      <IconButton
        label={toggle.label}
        icon={toggle.icon}
        size="sm"
        disabled={!hasRun || busy}
        onClick={toggle.onClick}
      />
      <IconButton
        label={t('sim.controls.step')}
        icon={<SkipForward />}
        size="sm"
        disabled={!hasRun || busy || finished}
        onClick={step}
      />
      <IconButton
        label={t('sim.controls.stop')}
        icon={<Square />}
        size="sm"
        disabled={!busy && !walking && !(hasRun && playback.position > 0)}
        onClick={stop}
      />
      <Select
        size="sm"
        className="w-[4.5rem]"
        aria-label={t('sim.controls.speed')}
        value={String(speed)}
        onValueChange={(v) => setSpeed(Number(v))}
        options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×`, textValue: `${s}x` }))}
      />
      {/* Always mounted, so screen readers announce the text when it appears. */}
      <span aria-live="polite" className="sr-only">
        {walking ? t('sim.controls.walking') : ''}
      </span>
      <span
        role="timer"
        aria-label={t('sim.controls.clock')}
        className="min-w-20 text-center font-mono text-xs tabular-nums text-fg-muted"
      >
        {formatClock(playback?.clockS ?? 0)} / {formatClock(playback?.durationS ?? 0)}
      </span>
    </>
  )
}
