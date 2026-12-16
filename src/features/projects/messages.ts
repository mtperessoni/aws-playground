import type { FileError, FileErrorCode } from '@/core/files/designFile'
import type { SaveResult } from '@/core/storage/projectStorage'

export interface FileErrorCopy {
  title: string
  /** What happened, in plain words. */
  what: string
  /** What the learner can do about it. */
  next: string
}

/** One friendly explanation per `FileError.code`; the raw core message is shown under it. */
export const FILE_ERROR_COPY: Record<FileErrorCode, FileErrorCopy> = {
  'not-json': {
    title: 'This file is not valid JSON',
    what: 'The file could not be read as text data. It may be cut short, edited by hand, or not a design file at all.',
    next: 'Open a file you saved from AWS Playground (it ends in .awsplayground.json), or save the design again from the original.',
  },
  'not-a-design-file': {
    title: 'This is not an AWS Playground design',
    what: 'The file is valid JSON, but it was not written by Save or Export in AWS Playground.',
    next: 'Pick a file saved from AWS Playground. Terraform files and images cannot be opened here.',
  },
  'newer-version': {
    title: 'This design was saved by a newer version',
    what: 'The file uses a format this version of AWS Playground does not know yet, so opening it could lose data.',
    next: 'Reload the page to get the latest version, then open the file again.',
  },
  'invalid-structure': {
    title: 'The design in this file is damaged',
    what: 'The file has the right header, but the design inside is missing parts or has values of the wrong kind.',
    next: 'Open an earlier copy of the file. The problems found are listed below.',
  },
  'broken-references': {
    title: 'The design in this file has broken references',
    what: 'Some components or connections point at things that are not in the file, so the design cannot be drawn.',
    next: 'Open an earlier copy of the file. The references that do not resolve are listed below.',
  },
}

export function describeFileError(error: FileError): FileErrorCopy {
  return FILE_ERROR_COPY[error.code]
}

export type StorageProblem = Extract<SaveResult, { ok: false }>['reason']

/** What to tell the learner when the browser refuses to store a design. Always points to a file. */
export function storageProblemMessage(reason: StorageProblem): string {
  return reason === 'quota'
    ? 'Browser storage is full, so this could not be kept in your project library. Download the design as a file instead (Export, then "Download design file"), or delete projects you no longer need.'
    : 'Browser storage is not available (a private window or blocked site data can cause this), so nothing could be kept in your project library. Download the design as a file instead (Export, then "Download design file").'
}

export function autosaveProblemMessage(reason: StorageProblem): string {
  return reason === 'quota'
    ? 'Autosave paused: browser storage is full. Download the design as a file to keep your work.'
    : 'Autosave is off: browser storage is not available. Download the design as a file to keep your work.'
}

export function pluralize(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}
