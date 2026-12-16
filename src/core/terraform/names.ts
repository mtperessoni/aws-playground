/** Words Terraform reserves as argument names in some blocks: never used as a bare identifier. */
const RESERVED = new Set([
  'count',
  'depends_on',
  'for_each',
  'lifecycle',
  'locals',
  'provider',
  'providers',
  'source',
  'version',
  'var',
  'local',
  'data',
  'module',
  'path',
  'terraform',
  'each',
  'self',
])

/** Lowercase snake_case identifier valid in HCL (`[a-z_][a-z0-9_]*`), never empty. */
export function sanitizeIdentifier(text: string, fallback = 'resource'): string {
  const ascii = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  let id = ascii || fallback.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'resource'
  if (/^[0-9]/.test(id)) id = `r_${id}`
  if (RESERVED.has(id)) id = `${id}_1`
  return id
}

/**
 * Hands out unique identifiers. The same request always gets the same name, and a collision gets
 * a numeric suffix, so names are stable for a given design.
 */
export class NameAllocator {
  private readonly used = new Set<string>()
  private readonly byKey = new Map<string, string>()

  /** `key` identifies what is being named (a node id); asking again returns the same name. */
  allocate(key: string, wanted: string, fallback?: string): string {
    const known = this.byKey.get(key)
    if (known) return known
    const base = sanitizeIdentifier(wanted, fallback)
    let name = base
    for (let n = 2; this.used.has(name); n++) name = `${base}_${n}`
    this.used.add(name)
    this.byKey.set(key, name)
    return name
  }

  get(key: string): string | undefined {
    return this.byKey.get(key)
  }
}

/** Directory-safe slug for file names (`My VPC!` -> `my-vpc`). */
export function slugify(text: string, fallback = 'design'): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || fallback
}
