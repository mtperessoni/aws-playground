import type { SimModel } from './types'

const models = new Map<string, SimModel>()

/** Registers the simulation model of one or more component types. A later registration replaces an earlier one. */
export function registerSimModel(model: SimModel | readonly SimModel[]): void {
  const list: readonly SimModel[] = Array.isArray(model) ? model : [model as SimModel]
  for (const m of list) models.set(m.type, m)
}

export function getSimModel(type: string): SimModel | undefined {
  return models.get(type)
}

export function listSimModels(): SimModel[] {
  return [...models.values()]
}

/** Test helper. */
export function clearSimModels(): void {
  models.clear()
}
