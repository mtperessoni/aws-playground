import type { JsonObject } from '../../json'
import { assume, cite, citeSetting, DOCS } from '../constants'
import type {
  ConstantUse,
  EntryVerdict,
  ModelContext,
  ModelInstance,
  SimEventDraft,
  SimModel,
  StepInput,
  StepOutput,
} from '../types'
import { ex, num } from './common'
import { instanceParams, ServerPool, type ServerPoolParams } from './serverPool'

export interface ScalingPolicy {
  /** `cpu`: average CPU, `target` a fraction (0.5 = 50 %). `requestsPerTarget`: req/s per instance. */
  metric: 'cpu' | 'requestsPerTarget'
  target: number
}

export interface AsgParams {
  /** The instance type and per-request settings; `instances` is ignored (the group decides). */
  pool: ServerPoolParams
  min: number
  max: number
  desired: number
  policy?: ScalingPolicy
  /** Seconds from the scale-out decision until the instance is running. */
  launchS: number
  /** Seconds the operating system and application take to start. */
  bootS: number
  /** True when a load balancer fronts the group: a new instance then serves only after its first passed health check. */
  behindLoadBalancer: boolean
  /** Seconds from registration to the first health check result. */
  healthCheckIntervalS: number
  /** Seconds a new instance is kept out of the scaling metrics. */
  warmupS: number
  /** Seconds between the metric data points the alarm reads. */
  metricPeriodS: number
  /** Consecutive data points above the target before scaling out. */
  scaleOutPeriods: number
  /** Consecutive data points below the target before scaling in. */
  scaleInPeriods: number
}

export const ASG_DEFAULTS = {
  launchS: 20,
  bootS: 30,
  healthCheckIntervalS: 30,
  warmupS: 300,
  metricPeriodS: 60,
  scaleOutPeriods: 3,
  scaleInPeriods: 15,
} as const

/** Reads an auto scaling group's settings from a node's config (keys in TRD-004 section 6). */
export function asgParams(config: JsonObject, ctx: ModelContext): AsgParams {
  const pool = instanceParams(config, { idPrefix: 'asg', overhead: ctx.overhead })
  const min = Math.max(0, Math.floor(num(config, 'minSize', 1)))
  const max = Math.max(min, Math.floor(num(config, 'maxSize', Math.max(min, 3))))
  const desired = Math.min(max, Math.max(min, Math.floor(num(config, 'desiredCapacity', min))))
  const lbRef = ctx.upstream.find((u) => u.role === 'loadBalancer')
  const lbConfig = lbRef ? ctx.index.node(lbRef.nodeId)?.config : undefined
  // Real keys: `scalingMetric` (none | cpu | requests-per-target) with `targetValue` (percent or
  // requests per instance); the short `targetCpu` / `targetRequestsPerInstance` also work.
  const metric = config.scalingMetric
  const value = num(config, 'targetValue', 0)
  const targetCpu =
    metric === 'cpu' ? value : metric === undefined ? num(config, 'targetCpu', 0) : 0
  const targetRps =
    metric === 'requests-per-target'
      ? value
      : metric === undefined
        ? num(config, 'targetRequestsPerInstance', 0)
        : 0
  const policy: ScalingPolicy | undefined =
    targetCpu > 0
      ? { metric: 'cpu', target: targetCpu / 100 }
      : targetRps > 0
        ? { metric: 'requestsPerTarget', target: targetRps }
        : undefined
  return {
    pool,
    min,
    max,
    desired,
    policy,
    launchS: num(config, 'launchSeconds', ASG_DEFAULTS.launchS),
    bootS: num(config, 'bootSeconds', ASG_DEFAULTS.bootS),
    behindLoadBalancer: ctx.upstream.some((u) => u.role === 'loadBalancer'),
    // The first check comes from the load balancer in front, so its interval counts.
    healthCheckIntervalS: num(
      config,
      'healthCheckIntervalSeconds',
      num(lbConfig ?? {}, 'healthCheckIntervalSeconds', ASG_DEFAULTS.healthCheckIntervalS),
    ),
    warmupS: num(config, 'warmupSeconds', ASG_DEFAULTS.warmupS),
    metricPeriodS: num(config, 'metricPeriodSeconds', ASG_DEFAULTS.metricPeriodS),
    scaleOutPeriods: Math.max(
      1,
      Math.floor(num(config, 'scaleOutPeriods', ASG_DEFAULTS.scaleOutPeriods)),
    ),
    scaleInPeriods: Math.max(
      1,
      Math.floor(num(config, 'scaleInPeriods', ASG_DEFAULTS.scaleInPeriods)),
    ),
  }
}

interface AsgInstance {
  /** Simulated second it starts serving (launch + boot + first passed health check). */
  readyAt: number
  /** Second its metrics start to count. */
  warmUntil: number
  announced: boolean
}

/**
 * An auto scaling group: a server pool whose instance count follows a target-tracking policy
 * (REQ-004.7). A decision is taken when the alarm's data points all breach the target (the alarm
 * evaluation delay); the new instance serves only after launch, boot and its first passed load
 * balancer health check; the warm-up only keeps it out of the scaling metrics.
 */
export class AutoScalingGroup {
  readonly params: AsgParams
  private readonly pool: ServerPool
  private instances: AsgInstance[] = []
  private desired: number
  private acc = 0
  private accDt = 0
  /** Instance-seconds in service over the current metric period. */
  private servingSeconds = 0
  private nextMetricAt: number
  private periodStart = 0
  private window: number[] = []

  constructor(params: AsgParams) {
    this.params = params
    this.pool = new ServerPool(params.pool)
    this.desired = params.desired
    this.nextMetricAt = params.metricPeriodS
    for (let i = 0; i < params.desired; i++) {
      this.instances.push({ readyAt: 0, warmUntil: 0, announced: true })
    }
  }

  /** Seconds between a scale-out decision and the new instance serving. */
  get timeToServe(): number {
    const p = this.params
    return p.launchS + p.bootS + (p.behindLoadBalancer ? p.healthCheckIntervalS : 0)
  }

  constants(): ConstantUse[] {
    const p = this.params
    const out: ConstantUse[] = [
      ...this.pool.constants(),
      assume(
        'asg.launch',
        'Time to launch an instance',
        p.launchS,
        'EC2 launch time varies; AWS publishes no figure.',
        { unit: 's' },
      ),
      assume(
        'asg.boot',
        'Time for the instance to boot and start the app',
        p.bootS,
        'Depends on the AMI and application; AWS publishes no figure.',
        { unit: 's' },
      ),
      citeSetting('asg.warmup', 'Instance warm-up (default)', p.warmupS, 300, DOCS.asgWarmup, {
        unit: 's',
        note: 'Falls back to the default cooldown of 300 s when not set. Warm-up only keeps new instances out of scaling metrics.',
      }),
      citeSetting(
        'asg.metric-period',
        'Metric data point period',
        p.metricPeriodS,
        60,
        DOCS.asgTargetTracking,
        {
          unit: 's',
          note: 'Detailed monitoring publishes EC2 metrics every minute; basic monitoring every five.',
        },
      ),
      assume(
        'asg.alarm-periods',
        'Data points the alarm needs to scale out / in',
        `${p.scaleOutPeriods} / ${p.scaleInPeriods}`,
        'Target tracking manages its own CloudWatch alarms: 3 one-minute points to scale out, 15 to scale in. The alarm evaluation delay is modelled from these.',
        { docUrl: DOCS.asgTargetTracking },
      ),
      cite(
        'asg.scale-in-block',
        'Scale-in blocked while instances warm up',
        'yes',
        DOCS.asgCooldowns,
      ),
    ]
    if (p.behindLoadBalancer) {
      out.push(
        citeSetting(
          'asg.health-check-interval',
          'Health check interval',
          p.healthCheckIntervalS,
          30,
          DOCS.albHealthChecks,
          {
            unit: 's',
            note: 'A new target serves only after it passes one health check; the first result is modelled one interval after registration.',
          },
        ),
      )
    }
    return out
  }

  limits() {
    return this.pool.limits()
  }

  step(i: StepInput): StepOutput {
    const p = this.params
    const t = i.t
    const events: SimEventDraft[] = []
    const serving = this.instances.filter((x) => x.readyAt <= t)
    for (const x of this.instances) {
      if (!x.announced && x.readyAt <= t) {
        x.announced = true
        events.push({
          kind: 'instance-in-service',
          message: ex('sim.event.instance-in-service', 'A new instance started serving traffic.'),
        })
      }
    }
    const warming = serving.filter((x) => x.warmUntil > t).length
    const out = this.pool.step(i, serving.length)

    // Metric from instances that are not warming up (identical instances share the load equally).
    if (serving.length - warming > 0) {
      const value =
        p.policy?.metric === 'requestsPerTarget'
          ? i.arrival / Math.max(1, serving.length)
          : out.utilisation
      this.acc += value * i.dt
      this.accDt += i.dt
    }
    this.servingSeconds += serving.length * i.dt
    const te = t + i.dt
    // A tick longer than the period still yields every data point that fell inside it.
    while (te >= this.nextMetricAt - 1e-9) {
      const point = this.accDt > 0 ? this.acc / this.accDt : undefined
      // Capacity the point was measured on: the period's average, not the instance count now.
      const averageServing =
        this.servingSeconds / Math.max(this.nextMetricAt - this.periodStart, i.dt)
      this.acc = 0
      this.accDt = 0
      this.servingSeconds = 0
      this.periodStart = this.nextMetricAt
      this.nextMetricAt += p.metricPeriodS
      if (point !== undefined) this.decide(point, averageServing, te, events)
    }

    const pending = this.instances.length - serving.length
    return {
      ...out,
      instances: { desired: this.desired, serving: serving.length, pending, warming },
      events: [...(out.events ?? []), ...events],
    }
  }

  private decide(
    point: number,
    servingAtSample: number,
    te: number,
    events: SimEventDraft[],
  ): void {
    const p = this.params
    const policy = p.policy
    if (!policy) return
    this.window.push(point)
    const keep = Math.max(p.scaleOutPeriods, p.scaleInPeriods)
    if (this.window.length > keep) this.window.shift()
    const last = (n: number) => (this.window.length >= n ? this.window.slice(-n) : undefined)
    const out = last(p.scaleOutPeriods)
    const inn = last(p.scaleInPeriods)
    if (out?.every((v) => v > policy.target)) {
      const needed = Math.min(
        p.max,
        Math.max(p.min, Math.ceil((servingAtSample * point) / policy.target - 1e-9)),
      )
      if (needed > this.desired) {
        for (let k = this.desired; k < needed; k++) {
          const readyAt = te + this.timeToServe
          this.instances.push({ readyAt, warmUntil: readyAt + p.warmupS, announced: false })
        }
        events.push({
          kind: 'scale-out',
          message: ex(
            'sim.event.scale-out',
            'Scaling out from {{from}} to {{to}} instances: the metric stayed above its target.',
            { from: this.desired, to: needed },
          ),
        })
        this.desired = needed
      }
    } else if (inn?.every((v) => v < policy.target) && this.desired > p.min) {
      const busy = this.instances.some((x) => x.readyAt > te || x.warmUntil > te)
      if (!busy) {
        const needed = Math.max(p.min, Math.ceil((servingAtSample * point) / policy.target - 1e-9))
        if (needed < this.desired) {
          this.instances.length = needed
          events.push({
            kind: 'scale-in',
            message: ex(
              'sim.event.scale-in',
              'Scaling in from {{from}} to {{to}} instances: the metric stayed below its target.',
              { from: this.desired, to: needed },
            ),
          })
          this.desired = needed
        }
      }
    }
  }
}

export interface AsgModelOptions {
  type: string
  params: (ctx: ModelContext) => AsgParams
  internetEntry?: (ctx: ModelContext) => EntryVerdict
}

export function autoScalingGroupModel(opts: AsgModelOptions): SimModel {
  return {
    type: opts.type,
    role: 'compute',
    internetEntry: opts.internetEntry,
    create(ctx): ModelInstance {
      const asg = new AutoScalingGroup(opts.params(ctx))
      return {
        metricLabel: 'CPU',
        timeoutMs: asg.params.pool.timeoutMs,
        constants: () => asg.constants(),
        limits: () => asg.limits(),
        step: (i) => asg.step(i),
      }
    },
  }
}
