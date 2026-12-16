/**
 * Task sizes Fargate accepts (REQ-007.5): task-level CPU units and the memory (MiB) allowed with
 * each. Read on 2026-12-16 from
 * https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html
 * (the 32 vCPU row of one table is left out because the two tables of that page disagree on it).
 */

function range(from: number, to: number, step: number): number[] {
  const out: number[] = []
  for (let m = from; m <= to; m += step) out.push(m)
  return out
}

export const FARGATE_TASK_SIZES: Readonly<Record<number, readonly number[]>> = {
  256: [512, 1024, 2048],
  512: range(1024, 4096, 1024),
  1024: range(2048, 8192, 1024),
  2048: range(4096, 16384, 1024),
  4096: range(8192, 30720, 1024),
  8192: range(16384, 61440, 4096),
  16384: range(32768, 122880, 8192),
}

export function isValidFargateSize(cpu: number, memoryMiB: number): boolean {
  return FARGATE_TASK_SIZES[cpu]?.includes(memoryMiB) ?? false
}

/** A one-line description of the memory allowed with a CPU value, for messages. */
export function fargateMemoryHint(cpu: number): string {
  const mem = FARGATE_TASK_SIZES[cpu]
  if (!mem) return `CPU must be one of ${Object.keys(FARGATE_TASK_SIZES).join(', ')}`
  const first = mem[0] as number
  const last = mem[mem.length - 1] as number
  return `${cpu} CPU units take ${first} to ${last} MiB of memory`
}
