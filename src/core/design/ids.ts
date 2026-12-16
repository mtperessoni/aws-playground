/** Short, collision-resistant ids for nodes, edges and designs. */
export function newId(prefix = 'id'): string {
  const rand = globalThis.crypto?.randomUUID?.().replaceAll('-', '').slice(0, 10)
  return `${prefix}_${rand ?? Math.random().toString(36).slice(2, 12)}`
}
