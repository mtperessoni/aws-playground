import { z } from 'zod'
import type { ComponentDefinition } from '@/core/catalog/types'

/**
 * The learner's users on the internet: where load enters the design (PRD-004). It sits outside
 * every Region and is the source of the simulation's traffic.
 */
const clients: ComponentDefinition = {
  id: 'clients',
  category: 'external',
  label: 'Clients',
  aliases: ['users', 'internet', 'traffic', 'browsers', 'load', 'visitors'],
  summary: 'The users on the internet whose requests the simulation sends to your design.',
  icon: 'users',
  container: false,
  defaultSize: { width: 120, height: 80 },
  defaultConfig: { clientTimeoutS: 30, rttMs: 0 },
  configSchema: z
    .object({
      clientTimeoutS: z.number().min(1).max(3600).default(30),
      rttMs: z.number().min(0).max(5000).default(0),
    })
    .loose() as unknown as ComponentDefinition['configSchema'],
  settings: [
    {
      kind: 'number',
      key: 'clientTimeoutS',
      label: 'Client timeout',
      help: 'How long a client waits before giving up. Used when no load balancer or API Gateway sets a timeout.',
      min: 1,
      max: 3600,
      step: 1,
      unit: 's',
    },
    {
      kind: 'number',
      key: 'rttMs',
      label: 'Internet round trip',
      help: 'Latency added to every request before it reaches AWS.',
      min: 0,
      max: 5000,
      step: 1,
      unit: 'ms',
    },
  ],
  phase: 'skeleton',
}

export default [clients]
