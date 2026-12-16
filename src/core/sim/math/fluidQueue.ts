import type { Latency } from '../types'
import { expQuantile, mmcStats, responseQuantile } from './queue'

/**
 * Flow model of a pool of `c` servers fed by an arrival rate (TRD-004 section 3.2). Below capacity
 * the queue is in steady state and the M/M/c formulas apply; above capacity the surplus builds a
 * backlog that drains at the spare capacity, and requests that would wait longer than the timeout
 * budget are lost as timeouts. Cost per tick is O(c) for the Erlang recursion, independent of the
 * request rate.
 */
export interface FluidQueueState {
  /** Requests waiting beyond the steady-state queue. */
  backlog: number
}

export interface FluidQueueIn {
  /** Servers (vCPUs). */
  c: number
  /** Service rate of one server, requests per second. */
  mu: number
  /** Arrival rate, requests per second. */
  lambda: number
  dt: number
  /** Longest a request may wait before it times out, in seconds. */
  budgetS: number
  /** Latency added outside the queue, in seconds. */
  extraS: number
}

export interface FluidQueueOut {
  /** Requests per second that completed. */
  served: number
  /** Requests per second lost to the timeout. */
  timeouts: number
  /** Mean queue length (steady-state queue plus backlog). */
  queue: number
  /** Share of the capacity in use, 0..1. */
  utilisation: number
  /** Arrival rate over capacity (above 1 the pool cannot keep up). */
  load: number
  capacity: number
  latency: Latency
}

/** Above this utilisation the steady-state queue stops growing and the backlog takes over. */
export const RHO_CAP = 0.98

const ZERO_LATENCY: Latency = { mean: 0, p50: 0, p95: 0, p99: 0 }

/** `load` reported when there is traffic and no capacity at all (kept finite for charts and JSON). */
export const NO_CAPACITY_LOAD = 1000

export function fluidQueueStep(state: FluidQueueState, i: FluidQueueIn): FluidQueueOut {
  const { c, mu, lambda, dt, budgetS, extraS } = i
  const servers = Math.floor(c)
  const capacity = servers * mu
  if (servers <= 0 || mu <= 0) {
    // Nothing can serve: the waiting requests are lost with the new ones.
    const lost = lambda + state.backlog / dt
    state.backlog = 0
    return {
      served: 0,
      timeouts: lost,
      queue: 0,
      utilisation: 0,
      load: lambda > 0 ? NO_CAPACITY_LOAD : 0,
      capacity: 0,
      latency: ZERO_LATENCY,
    }
  }

  const backlogBefore = state.backlog
  const available = backlogBefore / dt + lambda
  const processed = Math.min(capacity, available)
  let backlog = Math.max(0, backlogBefore + (lambda - processed) * dt)
  const maxBacklog = capacity * budgetS
  let timeouts = 0
  if (backlog > maxBacklog) {
    timeouts = (backlog - maxBacklog) / dt
    backlog = maxBacklog
  }
  state.backlog = backlog

  const rho = lambda / capacity
  // Steady-state queue at the offered load, held at RHO_CAP once the load passes it so the queue
  // grows continuously into the backlog regime instead of jumping.
  const stats = lambda > 0 ? mmcStats(servers, Math.min(lambda, RHO_CAP * capacity), mu) : undefined
  let served = processed
  if (stats && rho < 1) {
    // Steady-state tail: requests whose wait exceeds the budget time out.
    const tail = Math.min(1, stats.pWait * Math.exp(-stats.theta * budgetS))
    timeouts += served * tail
    served -= served * tail
  }

  const shift = (backlogBefore + backlog) / 2 / capacity
  const wq = stats?.wq ?? 0
  const budgetMs = budgetS * 1000
  const clamp = (seconds: number) => Math.min(seconds * 1000, budgetMs)
  const q = (p: number) =>
    stats
      ? shift + extraS + responseQuantile(mu, stats.pWait, stats.theta, p)
      : shift + extraS + expQuantile(mu, p)
  const latency: Latency =
    served > 0
      ? {
          mean: clamp(shift + wq + 1 / mu + extraS),
          p50: clamp(q(0.5)),
          p95: clamp(q(0.95)),
          p99: clamp(q(0.99)),
        }
      : ZERO_LATENCY

  return {
    served,
    timeouts,
    queue: (stats?.lq ?? 0) + (backlogBefore + backlog) / 2,
    utilisation: Math.min(1, processed / capacity),
    load: rho,
    capacity,
    latency,
  }
}
