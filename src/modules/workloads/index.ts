/**
 * Public API of the workloads module (PRD-008, TRD-008). The UI round (forms, cluster view, YAML
 * pane) and the simulation round import from here, never from the individual files.
 *
 * Not discovered by `core/bootstrap.ts` (only `rules.ts` is, and it registers the rules).
 */
export * from './edit'
export * from './ids'
export * from './manifests'
export * from './model'
export * from './topology'
export * from './validate'
