import { num } from '@/core/sim/kinds/common'
import { DEFAULT_CLIENT_TIMEOUT_S, sourceModel } from '@/core/sim/kinds/source'
import type { SimModel } from '@/core/sim/types'

/** `clients` is where load enters: it emits the load profile and carries the client timeout. */
const models: SimModel[] = [
  sourceModel({
    type: 'clients',
    params: (ctx) => ({
      timeoutMs: num(ctx.config, 'clientTimeoutS', DEFAULT_CLIENT_TIMEOUT_S) * 1000,
      rttMs: num(ctx.config, 'rttMs', 0),
    }),
  }),
]

export default models
