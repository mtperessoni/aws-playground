/**
 * Test support for the templates module and feature (not discovered: the file name is not a
 * convention). Loads the real catalog and rule set the way the app does, and stands in for the
 * `clients` component until its module is merged.
 */
import '@/core/bootstrap'
import { z } from 'zod'
import { getComponent, registerComponents } from '@/core/catalog/registry'
import type { ComponentDefinition } from '@/core/catalog/types'
import type { Design } from '@/core/design/schema'
import { evaluateDesign } from '@/core/rules/engine'
import templates from './templates'
import type { Template } from './types'

/** Register a minimal `clients` component when the clients module is not part of the tree. */
export function ensureClients(): void {
  if (getComponent('clients')) return
  const def: ComponentDefinition = {
    id: 'clients',
    category: 'external',
    label: 'Clients',
    aliases: ['users', 'internet'],
    summary: 'The learner’s users on the internet: where load enters.',
    icon: 'clients',
    container: false,
    defaultSize: { width: 160, height: 72 },
    defaultConfig: {},
    configSchema: z.looseObject({}) as unknown as ComponentDefinition['configSchema'],
    settings: [],
  }
  registerComponents([def])
}

ensureClients()

export const allTemplates: Template[] = templates

export function findingsOf(design: Design) {
  return evaluateDesign(design)
}
