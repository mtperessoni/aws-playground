/**
 * Where a vendor offers AWS PrivateLink (REQ-009.3). The data comes from the vendors' own pages,
 * read on 2026-12-16, and is the only place to edit when a vendor adds a site or a Region.
 *
 *  - Datadog: PrivateLink exists for some sites only, each with its endpoint service in one Region.
 *    https://docs.datadoghq.com/agent/guide/private-link/
 *  - New Relic: every data center has endpoint services in some Regions; other Regions reach them
 *    through VPC peering or cross-Region PrivateLink. PrivateLink needs the Data Plus option.
 *    https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/
 */

export type Vendor = 'datadog' | 'newrelic'

export interface VendorSite {
  id: string
  label: string
  /** Does the vendor offer PrivateLink for this site at all? */
  privateLink: boolean
  /** AWS Regions where the vendor's endpoint services exist. */
  regions: string[]
}

export const DATADOG_PRIVATELINK_DOC = 'https://docs.datadoghq.com/agent/guide/private-link/'
export const NEWRELIC_PRIVATELINK_DOC =
  'https://docs.newrelic.com/docs/data-apis/custom-data/aws-privatelink/'

export const DATADOG_SITES: readonly VendorSite[] = [
  { id: 'us1', label: 'US1', privateLink: true, regions: ['us-east-1'] },
  { id: 'us3', label: 'US3', privateLink: false, regions: [] },
  { id: 'us5', label: 'US5', privateLink: false, regions: [] },
  { id: 'eu1', label: 'EU1', privateLink: false, regions: [] },
  { id: 'us1-fed', label: 'US1-FED', privateLink: false, regions: [] },
  { id: 'us2-fed', label: 'US2-FED', privateLink: false, regions: [] },
  { id: 'ap1', label: 'AP1', privateLink: true, regions: ['ap-northeast-1'] },
  { id: 'ap2', label: 'AP2', privateLink: true, regions: ['ap-southeast-2'] },
  { id: 'uk1', label: 'UK1', privateLink: true, regions: ['eu-west-2'] },
]

export const NEWRELIC_SITES: readonly VendorSite[] = [
  { id: 'us', label: 'US', privateLink: true, regions: ['us-east-1', 'us-east-2', 'us-west-2'] },
  { id: 'eu', label: 'EU', privateLink: true, regions: ['eu-central-1'] },
  { id: 'jp', label: 'JP', privateLink: true, regions: ['ap-northeast-1'] },
]

export function vendorSites(vendor: Vendor): readonly VendorSite[] {
  return vendor === 'datadog' ? DATADOG_SITES : NEWRELIC_SITES
}

export const DEFAULT_SITE: Record<Vendor, string> = { datadog: 'us1', newrelic: 'us' }

export function privateLinkDoc(vendor: Vendor): string {
  return vendor === 'datadog' ? DATADOG_PRIVATELINK_DOC : NEWRELIC_PRIVATELINK_DOC
}

export interface PrivateLinkAvailability {
  /** The site is known and the vendor offers PrivateLink for it. */
  siteSupported: boolean
  /** The VPC's Region is one where the endpoint service exists. */
  regionSupported: boolean
  /** Where the endpoint service exists (empty when the site has none). */
  serviceRegions: string[]
  siteLabel: string
  docUrl: string
}

/** Can a VPC in `region` use the vendor's PrivateLink for `site`? An unknown site counts as unsupported. */
export function privateLinkAvailability(
  vendor: Vendor,
  site: string,
  region: string | undefined,
): PrivateLinkAvailability {
  const found = vendorSites(vendor).find((s) => s.id === site.toLowerCase())
  return {
    siteSupported: found?.privateLink ?? false,
    regionSupported: !!found && !!region && found.regions.includes(region),
    serviceRegions: found?.regions ?? [],
    siteLabel: found?.label ?? site,
    docUrl: privateLinkDoc(vendor),
  }
}

/**
 * The interface endpoints the CloudWatch family needs for private egress, by `vpc-endpoint`
 * `service` value. CloudWatch metrics use `monitoring`, CloudWatch Logs uses `logs`, X-Ray traces
 * use `xray`: each signal has its own endpoint (REQ-009.3).
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html
 */
export const CLOUDWATCH_ENDPOINT_DOC =
  'https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/cloudwatch-and-interface-VPC.html'
export const ENDPOINT_FOR_SIGNAL = {
  metrics: 'monitoring',
  logs: 'logs',
  traces: 'xray',
} as const
