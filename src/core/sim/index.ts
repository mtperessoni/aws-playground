/**
 * Load simulation engine (PRD-004, TRD-004). The UI imports from here; component modules import
 * their model kinds from `@/core/sim/kinds`.
 */
import { discoverSimModels } from './discover'

discoverSimModels()

export * from './analyze'
export { createSimClient, type SimClient } from './client'
export { describeNode, type NodeModelInfo } from './describe'
export { runSimulation, SimulationCancelled, SimulationRefused, Simulator } from './engine'
export {
  clearSimExtensions,
  hostOverheadOf,
  listSimExtensions,
  overheadConstants,
  overheadShare,
  registerSimExtension,
} from './extensions'
export { FaultSchema, getFaults, withFaults } from './faults'
export { blockedHopOf, blockedKindLabel, edgeReach, listenPortOf, requestEdges } from './paths'
export {
  type EdgeFrame,
  type Frame,
  frameAt,
  MAX_SPEED,
  MIN_SPEED,
  type NodeFrame,
  type Overlay,
  overlayAt,
  PlaybackController,
  type PlaybackState,
  telemetryEdgesAt,
} from './playback'
export {
  getLoadProfile,
  LOAD_SHAPES,
  type LoadProfile,
  type LoadProfileInput,
  LoadProfileSchema,
  type LoadShape,
  MAX_RPS,
  MIN_RPS,
  parseLoadProfile,
  rateAt,
  SIMULATION_EXTENSION,
  safeParseLoadProfile,
  type WorkProfile,
  WorkProfileSchema,
  withLoadProfile,
} from './profile'
export { clearSimModels, getSimModel, listSimModels, registerSimModel } from './registry'
export { type CheckOptions, checkRunnable } from './runnable'
export { bucketSize, downsample, downsampleResult, type Reduce } from './sample'
export * from './types'
