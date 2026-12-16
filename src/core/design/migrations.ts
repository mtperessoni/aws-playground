import type { JsonValue } from '../json'

/** Version of the saved file envelope. Bump when the persisted shape changes, and add a migration. */
export const FILE_FORMAT = 'aws-playground'
export const CURRENT_FILE_VERSION = 1

/**
 * `MIGRATIONS[n]` upgrades a raw envelope from version n to n+1.
 * Keep old migrations forever: learners keep old files.
 */
export const MIGRATIONS: Record<
  number,
  (raw: Record<string, JsonValue>) => Record<string, JsonValue>
> = {}
