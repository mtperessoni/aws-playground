/**
 * EC2 instance type specifications used by the playground (palette form, simulation, EKS pod cap).
 *
 * Every number below was read from the live AWS EC2 Instance Types guide on 2026-12-16
 * ("Performance specifications" for vCPU and memory, "Network specifications" for bandwidth,
 * maximum network interfaces and IPv4 addresses per interface). Only a representative subset of
 * the families is listed: burstable (t3, t4g), general purpose (m5, m6i, m7g, m7i), compute
 * optimised (c5, c6i, c7g, c7i) and memory optimised (r5, r6i, r7g, r7i), in the sizes a learner
 * is likely to pick. Add rows by copying them from the same pages; never invent one.
 */

export interface InstanceTypeSpec {
  /** Full type name, e.g. `t3.micro`. */
  type: string
  /** Family, e.g. `t3`. */
  family: string
  /** Size, e.g. `micro`. */
  size: string
  vcpu: number
  memoryGiB: number
  /** Baseline network bandwidth in Gbps (the guaranteed share). */
  baselineGbps: number
  /** Burst (peak) network bandwidth in Gbps; equals the baseline when the type does not burst. */
  burstGbps: number
  /** Maximum number of network interfaces (ENIs) the instance supports. */
  maxEnis: number
  /** Maximum private IPv4 addresses per network interface. */
  ipv4PerEni: number
  arch: 'x86_64' | 'arm64'
  /** The AWS doc page the row was copied from. */
  docUrl: string
}

const DOCS = 'https://docs.aws.amazon.com/ec2/latest/instancetypes'

/** Doc pages the table comes from, by family group. */
export const INSTANCE_TYPE_DOC_URLS = {
  generalPurpose: `${DOCS}/gp.html`,
  computeOptimized: `${DOCS}/co.html`,
  memoryOptimized: `${DOCS}/mo.html`,
  /** Maximum IP addresses per network interface (how to read the limits). */
  eniLimits: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/AvailableIpPerENI.html',
} as const

function docFor(family: string): string {
  if (family.startsWith('c')) return INSTANCE_TYPE_DOC_URLS.computeOptimized
  if (family.startsWith('r')) return INSTANCE_TYPE_DOC_URLS.memoryOptimized
  return INSTANCE_TYPE_DOC_URLS.generalPurpose
}

function row(
  type: string,
  vcpu: number,
  memoryGiB: number,
  baselineGbps: number,
  burstGbps: number,
  maxEnis: number,
  ipv4PerEni: number,
): InstanceTypeSpec {
  const [family = '', size = ''] = type.split('.')
  return {
    type,
    family,
    size,
    vcpu,
    memoryGiB,
    baselineGbps,
    burstGbps,
    maxEnis,
    ipv4PerEni,
    arch: family.endsWith('g') ? 'arm64' : 'x86_64',
    docUrl: docFor(family),
  }
}

export const INSTANCE_TYPES: readonly InstanceTypeSpec[] = [
  row('t3.nano', 2, 0.5, 0.032, 5, 2, 2),
  row('t3.micro', 2, 1, 0.064, 5, 2, 2),
  row('t3.small', 2, 2, 0.128, 5, 3, 4),
  row('t3.medium', 2, 4, 0.256, 5, 3, 6),
  row('t3.large', 2, 8, 0.512, 5, 3, 12),
  row('t3.xlarge', 4, 16, 1.024, 5, 4, 15),
  row('t3.2xlarge', 8, 32, 2.048, 5, 4, 15),
  row('t4g.nano', 2, 0.5, 0.032, 5, 2, 2),
  row('t4g.micro', 2, 1, 0.064, 5, 2, 2),
  row('t4g.small', 2, 2, 0.128, 5, 3, 4),
  row('t4g.medium', 2, 4, 0.256, 5, 3, 6),
  row('t4g.large', 2, 8, 0.512, 5, 3, 12),
  row('t4g.xlarge', 4, 16, 1.024, 5, 4, 15),
  row('t4g.2xlarge', 8, 32, 2.048, 5, 4, 15),
  row('m5.large', 2, 8, 0.75, 10, 3, 10),
  row('m5.xlarge', 4, 16, 1.25, 10, 4, 15),
  row('m5.2xlarge', 8, 32, 2.5, 10, 4, 15),
  row('m5.4xlarge', 16, 64, 5, 10, 8, 30),
  row('m6i.large', 2, 8, 0.781, 12.5, 3, 10),
  row('m6i.xlarge', 4, 16, 1.562, 12.5, 4, 15),
  row('m6i.2xlarge', 8, 32, 3.125, 12.5, 4, 15),
  row('m6i.4xlarge', 16, 64, 6.25, 12.5, 8, 30),
  row('m7g.medium', 1, 4, 0.52, 12.5, 2, 4),
  row('m7g.large', 2, 8, 0.937, 12.5, 3, 10),
  row('m7g.xlarge', 4, 16, 1.876, 12.5, 4, 15),
  row('m7g.2xlarge', 8, 32, 3.75, 15, 4, 15),
  row('m7g.4xlarge', 16, 64, 7.5, 15, 8, 30),
  row('m7i.large', 2, 8, 0.781, 12.5, 3, 10),
  row('m7i.xlarge', 4, 16, 1.562, 12.5, 4, 15),
  row('m7i.2xlarge', 8, 32, 3.125, 12.5, 4, 15),
  row('m7i.4xlarge', 16, 64, 6.25, 12.5, 8, 30),
  row('c5.large', 2, 4, 0.75, 10, 3, 10),
  row('c5.xlarge', 4, 8, 1.25, 10, 4, 15),
  row('c5.2xlarge', 8, 16, 2.5, 10, 4, 15),
  row('c5.4xlarge', 16, 32, 5, 10, 8, 30),
  row('c6i.large', 2, 4, 0.781, 12.5, 3, 10),
  row('c6i.xlarge', 4, 8, 1.562, 12.5, 4, 15),
  row('c6i.2xlarge', 8, 16, 3.125, 12.5, 4, 15),
  row('c6i.4xlarge', 16, 32, 6.25, 12.5, 8, 30),
  row('c7g.medium', 1, 2, 0.52, 12.5, 2, 4),
  row('c7g.large', 2, 4, 0.937, 12.5, 3, 10),
  row('c7g.xlarge', 4, 8, 1.876, 12.5, 4, 15),
  row('c7g.2xlarge', 8, 16, 3.75, 15, 4, 15),
  row('c7g.4xlarge', 16, 32, 7.5, 15, 8, 30),
  row('c7i.large', 2, 4, 0.781, 12.5, 3, 10),
  row('c7i.xlarge', 4, 8, 1.562, 12.5, 4, 15),
  row('c7i.2xlarge', 8, 16, 3.125, 12.5, 4, 15),
  row('c7i.4xlarge', 16, 32, 6.25, 12.5, 8, 30),
  row('r5.large', 2, 16, 0.75, 10, 3, 10),
  row('r5.xlarge', 4, 32, 1.25, 10, 4, 15),
  row('r5.2xlarge', 8, 64, 2.5, 10, 4, 15),
  row('r5.4xlarge', 16, 128, 5, 10, 8, 30),
  row('r6i.large', 2, 16, 0.781, 12.5, 3, 10),
  row('r6i.xlarge', 4, 32, 1.562, 12.5, 4, 15),
  row('r6i.2xlarge', 8, 64, 3.125, 12.5, 4, 15),
  row('r6i.4xlarge', 16, 128, 6.25, 12.5, 8, 30),
  row('r7g.medium', 1, 8, 0.52, 12.5, 2, 4),
  row('r7g.large', 2, 16, 0.937, 12.5, 3, 10),
  row('r7g.xlarge', 4, 32, 1.876, 12.5, 4, 15),
  row('r7g.2xlarge', 8, 64, 3.75, 15, 4, 15),
  row('r7g.4xlarge', 16, 128, 7.5, 15, 8, 30),
  row('r7i.large', 2, 16, 0.781, 12.5, 3, 10),
  row('r7i.xlarge', 4, 32, 1.562, 12.5, 4, 15),
  row('r7i.2xlarge', 8, 64, 3.125, 12.5, 4, 15),
  row('r7i.4xlarge', 16, 128, 6.25, 12.5, 8, 30),
]

const byType = new Map(INSTANCE_TYPES.map((t) => [t.type, t]))

export function getInstanceType(type: string): InstanceTypeSpec | undefined {
  return byType.get(type)
}

/** Options for a settings `select`. */
export const INSTANCE_TYPE_OPTIONS = INSTANCE_TYPES.map((t) => ({
  value: t.type,
  label: `${t.type} (${t.vcpu} vCPU, ${t.memoryGiB} GiB)`,
}))

/** Private IPv4 addresses one instance can hold across all of its ENIs. */
export function maxPrivateIpv4(spec: InstanceTypeSpec): number {
  return spec.maxEnis * spec.ipv4PerEni
}
