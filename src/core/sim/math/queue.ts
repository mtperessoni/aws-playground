/**
 * Queueing formulas the models are built on (TRD-004 section 3). Pure functions, no state.
 * Rates are per second, times are seconds.
 */

/** Erlang B blocking probability for `c` servers and offered load `a = lambda / mu` (stable recursion). */
export function erlangB(c: number, a: number): number {
  let b = 1
  for (let k = 1; k <= c; k++) b = (a * b) / (k + a * b)
  return b
}

function normalCdf(x: number): number {
  // Abramowitz and Stegun 7.1.26
  const s = x < 0 ? -1 : 1
  const z = Math.abs(x) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * z)
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-z * z)
  return 0.5 * (1 + s * y)
}

/** Above this many servers the exact recursion is replaced by the Halfin-Whitt approximation. */
const EXACT_LIMIT = 6000

/**
 * Erlang C: probability that an arriving request has to wait in an M/M/c queue.
 * Requires `a < c`.
 */
export function erlangC(c: number, a: number): number {
  if (a <= 0) return 0
  if (a >= c) return 1
  if (c > EXACT_LIMIT) {
    const beta = (c - a) / Math.sqrt(a)
    const phi = Math.exp((-beta * beta) / 2) / Math.sqrt(2 * Math.PI)
    return 1 / (1 + (beta * normalCdf(beta)) / phi)
  }
  const b = erlangB(c, a)
  return b / (1 - (a / c) * (1 - b))
}

export interface MMcStats {
  /** Utilisation per server, lambda / (c mu). */
  rho: number
  /** Probability of waiting (Erlang C). */
  pWait: number
  /** Rate of the exponential wait of a request that waits: c mu - lambda. */
  theta: number
  /** Mean wait in the queue, Wq. */
  wq: number
  /** Mean time in the system, W = Wq + 1/mu. */
  w: number
  /** Mean queue length, Lq = lambda Wq (Little's law). */
  lq: number
  /** Mean number in the system, L = lambda W. */
  l: number
}

/** Steady state of an M/M/c queue; `undefined` when it is not stable (rho >= 1) or there is no load. */
export function mmcStats(c: number, lambda: number, mu: number): MMcStats | undefined {
  const servers = Math.max(1, Math.floor(c))
  if (lambda <= 0 || mu <= 0) return undefined
  const a = lambda / mu
  const rho = a / servers
  if (rho >= 1) return undefined
  const pWait = erlangC(servers, a)
  const theta = servers * mu - lambda
  const wq = pWait / theta
  const w = wq + 1 / mu
  return { rho, pWait, theta, wq, w, lq: lambda * wq, l: lambda * w }
}

/** CDF of Exp(mu) + Exp(theta) (hypoexponential). */
function hypoCdf(mu: number, theta: number, t: number): number {
  if (t <= 0) return 0
  if (Math.abs(theta - mu) < 1e-9 * Math.max(mu, theta)) {
    return 1 - Math.exp(-mu * t) * (1 + mu * t)
  }
  return 1 - (theta * Math.exp(-mu * t) - mu * Math.exp(-theta * t)) / (theta - mu)
}

/**
 * Quantile of a response time S + Wq where S ~ Exp(mu) and Wq is zero with probability 1 - pWait,
 * else Exp(theta). Exact for M/M/c (Wq has that shape); an approximation for other queues.
 */
export function responseQuantile(mu: number, pWait: number, theta: number, p: number): number {
  const cdf = (t: number) =>
    (1 - pWait) * (1 - Math.exp(-mu * t)) + (pWait > 0 ? pWait * hypoCdf(mu, theta, t) : 0)
  let hi = 1 / mu
  for (let i = 0; i < 80 && cdf(hi) < p; i++) hi *= 2
  let lo = 0
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (cdf(mid) < p) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** Quantile of an exponential with the given rate. */
export function expQuantile(rate: number, p: number): number {
  return -Math.log(1 - p) / rate
}

export interface MMcKStats {
  /** Probability that an arriving request finds the system full and is refused. */
  pBlock: number
  /** Admitted requests per second. */
  throughput: number
  /** Mean number in the system (connections in use). */
  l: number
  /** Mean number waiting. */
  lq: number
  /** Mean busy servers. */
  busy: number
  /** Probability that an admitted request waits. */
  pWait: number
  /** Mean time in the system of an admitted request. */
  w: number
  /** Mean wait of an admitted request. */
  wq: number
}

/**
 * Steady state of an M/M/c/K queue: `c` servers and room for `K` requests in the system
 * (a database with `c` vCPUs and `K` connections). Computed in log space, so K up to tens of
 * thousands is fine and any offered load is allowed.
 */
export function mmcK(c: number, K: number, lambda: number, mu: number): MMcKStats {
  const servers = Math.max(1, Math.floor(c))
  const cap = Math.max(servers, Math.floor(K))
  if (lambda <= 0 || mu <= 0) {
    return { pBlock: 0, throughput: 0, l: 0, lq: 0, busy: 0, pWait: 0, w: 1 / (mu || 1), wq: 0 }
  }
  const lna = Math.log(lambda / mu)
  const logw = new Float64Array(cap + 1)
  let max = 0
  for (let n = 1; n <= cap; n++) {
    logw[n] = (logw[n - 1] as number) + lna - Math.log(Math.min(n, servers))
    if ((logw[n] as number) > max) max = logw[n] as number
  }
  let z = 0
  let l = 0
  let lq = 0
  let busy = 0
  let waiting = 0
  for (let n = 0; n <= cap; n++) {
    const p = Math.exp((logw[n] as number) - max)
    z += p
    l += n * p
    busy += Math.min(n, servers) * p
    if (n > servers) lq += (n - servers) * p
    if (n >= servers && n < cap) waiting += p
  }
  const pBlock = Math.exp((logw[cap] as number) - max) / z
  l /= z
  lq /= z
  busy /= z
  const throughput = lambda * (1 - pBlock)
  const w = throughput > 0 ? l / throughput : 1 / mu
  const wq = throughput > 0 ? lq / throughput : 0
  const pWait = 1 - pBlock > 1e-12 ? waiting / z / (1 - pBlock) : 0
  return { pBlock, throughput, l, lq, busy, pWait, w, wq }
}
