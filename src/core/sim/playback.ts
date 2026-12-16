import type { EdgeOverlay, NodeOverlay, OverlayStatus } from '../shell/overlayStore'
import type { NodeState, SimulationResult } from './types'
import { ERROR_CAUSES, type ErrorRates, zeroErrors } from './types'

export const MIN_SPEED = 1
export const MAX_SPEED = 60

export interface NodeFrame {
  arrival: number
  served: number
  errors: ErrorRates
  queue: number
  latencyMean: number
  latencyP50: number
  latencyP95: number
  latencyP99: number
  utilisation: number
  state: NodeState
  instances?: { desired: number; serving: number; pending: number; warming: number }
}

export interface EdgeFrame {
  rate: number
  blocked: number
}

export interface Frame {
  /** Ticks played so far; the frame shows the last one. */
  position: number
  /** Simulated seconds at the end of that tick. */
  clockS: number
  nodes: Record<string, NodeFrame>
  edges: Record<string, EdgeFrame>
  totals: { offered: number; served: number; errors: ErrorRates; latencyP99: number }
}

export interface PlaybackState {
  playing: boolean
  finished: boolean
  speed: number
  position: number
  clockS: number
  ticks: number
  durationS: number
}

type Listener = (state: PlaybackState) => void

function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return MIN_SPEED
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed))
}

/**
 * Plays a finished run back at 1x to 60x (REQ-004.10): pause, resume, step one tick, seek. A plain
 * class with no timers: the UI calls `advance(wallMs)` from its animation frame, so tests drive it
 * with exact numbers. The run is computed up front, so playback never changes the result.
 */
export class PlaybackController {
  private readonly result: SimulationResult
  private readonly dt: number
  private position = 0
  private carry = 0
  private playing = false
  private speed = MIN_SPEED
  private readonly listeners = new Set<Listener>()

  constructor(result: SimulationResult) {
    this.result = result
    this.dt = result.tickMs / 1000
  }

  get state(): PlaybackState {
    return {
      playing: this.playing,
      finished: this.position >= this.result.ticks,
      speed: this.speed,
      position: this.position,
      clockS: this.position * this.dt,
      ticks: this.result.ticks,
      durationS: this.result.durationS,
    }
  }

  get clockS(): number {
    return this.position * this.dt
  }

  /** Start from the beginning when finished, else continue. */
  play(): void {
    if (this.position >= this.result.ticks) this.position = 0
    this.playing = true
    this.emit()
  }

  /** Continue from where it paused (does nothing at the end). */
  resume(): void {
    if (this.position >= this.result.ticks) return
    this.playing = true
    this.emit()
  }

  pause(): void {
    this.playing = false
    this.emit()
  }

  /** Advance exactly `n` ticks (default 1) and stay paused, as "step" does. */
  step(n = 1): void {
    this.playing = false
    this.carry = 0
    this.position = Math.min(this.result.ticks, Math.max(0, this.position + Math.trunc(n)))
    this.emit()
  }

  setSpeed(speed: number): void {
    this.speed = clampSpeed(speed)
    this.emit()
  }

  /** Jump to a simulated time in seconds (rounded down to a tick). */
  seek(seconds: number): void {
    this.carry = 0
    this.position = Math.min(this.result.ticks, Math.max(0, Math.floor(seconds / this.dt + 1e-9)))
    this.emit()
  }

  reset(): void {
    this.playing = false
    this.carry = 0
    this.position = 0
    this.emit()
  }

  /** Drive the clock: `wallMs` of real time pass at the chosen speed. Returns true when the frame changed. */
  advance(wallMs: number): boolean {
    if (!this.playing || wallMs <= 0) return false
    this.carry += (wallMs / 1000) * this.speed
    const whole = Math.floor(this.carry / this.dt + 1e-9)
    if (whole <= 0) return false
    this.carry -= whole * this.dt
    this.position = Math.min(this.result.ticks, this.position + whole)
    if (this.position >= this.result.ticks) {
      this.playing = false
      this.carry = 0
    }
    this.emit()
    return true
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(): void {
    const s = this.state
    for (const l of this.listeners) l(s)
  }

  /** The data of the tick just played, or `undefined` before the first tick. */
  frame(): Frame | undefined {
    return frameAt(this.result, this.position - 1)
  }

  /** What the canvas paints for the current frame (REQ-004.11). */
  overlay(): { nodes: Record<string, NodeOverlay>; edges: Record<string, EdgeOverlay> } {
    return overlayAt(this.result, this.position - 1)
  }
}

/** The samples of tick `index` (0-based) for every node and edge. */
export function frameAt(result: SimulationResult, index: number): Frame | undefined {
  if (index < 0 || index >= result.ticks) return undefined
  const nodes: Record<string, NodeFrame> = {}
  for (const [id, s] of Object.entries(result.nodes)) {
    const errors = zeroErrors()
    for (const c of ERROR_CAUSES) errors[c] = s.errors[c][index] ?? 0
    nodes[id] = {
      arrival: s.arrival[index] ?? 0,
      served: s.served[index] ?? 0,
      errors,
      queue: s.queue[index] ?? 0,
      latencyMean: s.latencyMean[index] ?? 0,
      latencyP50: s.latencyP50[index] ?? 0,
      latencyP95: s.latencyP95[index] ?? 0,
      latencyP99: s.latencyP99[index] ?? 0,
      utilisation: s.utilisation[index] ?? 0,
      state: s.state[index] ?? 'healthy',
      instances: s.instances && {
        desired: s.instances.desired[index] ?? 0,
        serving: s.instances.serving[index] ?? 0,
        pending: s.instances.pending[index] ?? 0,
        warming: s.instances.warming[index] ?? 0,
      },
    }
  }
  const edges: Record<string, EdgeFrame> = {}
  for (const [id, e] of Object.entries(result.edges)) {
    edges[id] = { rate: e.rate[index] ?? 0, blocked: e.blocked[index] ?? 0 }
  }
  const errors = zeroErrors()
  for (const c of ERROR_CAUSES) errors[c] = result.totals.errors[c][index] ?? 0
  return {
    position: index + 1,
    clockS: result.time[index] ?? 0,
    nodes,
    edges,
    totals: {
      offered: result.totals.offered[index] ?? 0,
      served: result.totals.served[index] ?? 0,
      errors,
      latencyP99: result.totals.latencyP99[index] ?? 0,
    },
  }
}

const STATUS: Record<NodeState, OverlayStatus> = {
  healthy: 'ok',
  warm: 'warn',
  saturated: 'fail',
  down: 'fail',
}

/** Canvas overlay for tick `index`: node colour by state, edge thickness by throughput (REQ-004.11). */
export function overlayAt(
  result: SimulationResult,
  index: number,
): { nodes: Record<string, NodeOverlay>; edges: Record<string, EdgeOverlay> } {
  const frame = frameAt(result, index)
  const nodes: Record<string, NodeOverlay> = {}
  const edges: Record<string, EdgeOverlay> = {}
  if (!frame) return { nodes, edges }
  for (const [id, n] of Object.entries(frame.nodes)) {
    const label = result.nodes[id]?.metricLabel ?? ''
    nodes[id] = {
      status: STATUS[n.state],
      utilization: n.utilisation,
      badge:
        n.state === 'down'
          ? 'Down'
          : `${Math.round(Math.min(1, n.utilisation) * 100)} % ${label}`.trim(),
    }
  }
  for (const [id, e] of Object.entries(frame.edges)) {
    edges[id] = {
      status: e.blocked > 0 ? 'fail' : 'ok',
      rps: e.rate,
      animated: e.rate > 0 && e.blocked <= 0,
      label: `${Math.round(e.rate).toLocaleString('en-US')} req/s`,
    }
  }
  return { nodes, edges }
}
