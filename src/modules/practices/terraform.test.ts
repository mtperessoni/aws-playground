import '@/core/bootstrap'
import { describe, expect, it } from 'vitest'
import type { Design, DesignNode } from '@/core/design/schema'
import type { JsonObject } from '@/core/json'
import { exportDesign } from '@/core/terraform/export'
import containerExamples from '@/modules/containers/examples'
import templates from '@/modules/templates/templates'

/**
 * The settings added for the best practices reach the Terraform export: encryption, backups,
 * deletion protection, access logs (with the bucket policy that lets them in), point-in-time
 * recovery and the EKS endpoint.
 */

const template = (id: string): Design => {
  const t = templates.find((x) => x.id === id)
  if (!t) throw new Error(`no template ${id}`)
  return t.build()
}

const node = (d: Design, idOrType: string): DesignNode => {
  const n = d.nodes.find((x) => x.id === idOrType) ?? d.nodes.find((x) => x.type === idOrType)
  if (!n) throw new Error(`no node ${idOrType}`)
  return n
}

function patch(d: Design, idOrType: string, config: JsonObject): Design {
  const n = node(d, idOrType)
  n.config = { ...n.config, ...config }
  return d
}

function without(d: Design, idOrType: string, key: string): Design {
  const n = node(d, idOrType)
  const { [key]: _drop, ...rest } = n.config
  n.config = rest
  return d
}

function hcl(d: Design): string {
  const result = exportDesign(d)
  expect(result.diagnostics.filter((x) => x.severity === 'error')).toEqual([])
  expect(result.ok).toBe(true)
  return result.files.map((f) => f.content).join('\n')
}

/** The body of one resource block, from its header to the next top-level block. */
function block(text: string, type: string, name: string): string {
  const start = text.indexOf(`resource "${type}" "${name}"`)
  expect(start, `${type}.${name}`).toBeGreaterThanOrEqual(0)
  const next = text.indexOf('\n}\n', start)
  return text.slice(start, next + 2)
}

describe('best-practice settings in the Terraform export', () => {
  it('the highly available web app: protected, logged, encrypted and backed up', () => {
    const text = hcl(template('ha-web'))
    const lb = block(text, 'aws_lb', 'web_alb')
    expect(lb).toMatch(/enable_deletion_protection\s*=\s*true/)
    expect(lb).toMatch(/drop_invalid_header_fields\s*=\s*true/)
    expect(lb).toMatch(
      /access_logs \{\s*bucket\s*=\s*aws_s3_bucket\.access_logs\.id\s*enabled\s*=\s*true/,
    )
    expect(lb).toMatch(/depends_on\s*=\s*\[aws_s3_bucket_policy\.access_logs_policy\]/)

    const policy = block(text, 'aws_s3_bucket_policy', 'access_logs_policy')
    expect(policy).toContain('logdelivery.elasticloadbalancing.amazonaws.com')
    expect(policy).toContain(
      `/AWSLogs/\${data.aws_caller_identity.access_logs_caller.account_id}/*`,
    )
    expect(text).toContain('data "aws_caller_identity" "access_logs_caller"')

    const template_ = block(text, 'aws_launch_template', 'web_fleet_template')
    expect(template_).toMatch(
      /block_device_mappings \{\s*device_name\s*=\s*"\/dev\/xvda"\s*ebs \{\s*encrypted\s*=\s*true/,
    )

    const db = block(text, 'aws_db_instance', 'orders_db')
    expect(db).toMatch(/backup_retention_period\s*=\s*7/)
    expect(db).toMatch(/deletion_protection\s*=\s*true/)
  })

  it('the README says how to tear down resources with deletion protection', () => {
    const readme = (d: Design) =>
      exportDesign(d).files.find((f) => f.path === 'README.md')?.content ?? ''
    const d = template('ha-web')
    expect(readme(d)).toMatch(/## Tear it down/)
    expect(readme(d)).toContain('`orders-db`')
    patch(d, 'alb', { deletionProtection: false })
    patch(d, 'db', { deletionProtection: false })
    expect(readme(d)).not.toContain('Tear it down')
  })

  it('leaves the protections out when they are off, and reads a file without the keys as AWS does', () => {
    const d = template('ha-web')
    patch(d, 'alb', {
      deletionProtection: false,
      dropInvalidHeaders: false,
      accessLogsBucketId: '',
    })
    patch(d, 'db', { deletionProtection: false })
    without(d, 'db', 'backupRetentionDays')
    without(d, 'web-fleet', 'ebsEncrypted')
    const text = hcl(d)
    const lb = block(text, 'aws_lb', 'web_alb')
    expect(lb).not.toContain('enable_deletion_protection')
    expect(lb).not.toContain('drop_invalid_header_fields')
    expect(lb).not.toContain('access_logs')
    expect(text).not.toContain('aws_s3_bucket_policy" "access_logs_policy')
    expect(block(text, 'aws_launch_template', 'web_fleet_template')).not.toContain(
      'block_device_mappings',
    )
    const db = block(text, 'aws_db_instance', 'orders_db')
    expect(db).toMatch(/backup_retention_period\s*=\s*1/)
    expect(db).not.toContain('deletion_protection')
  })

  it('a single instance gets an encrypted root volume', () => {
    const d = template('single-ec2')
    expect(block(hcl(d), 'aws_instance', 'web_server')).toMatch(
      /root_block_device \{\s*encrypted\s*=\s*true/,
    )
    patch(d, 'web', { ebsEncrypted: false })
    expect(block(hcl(d), 'aws_instance', 'web_server')).not.toContain('root_block_device')
  })

  it('the static site logs its bucket into a second bucket that allows S3 log delivery', () => {
    const text = hcl(template('static-site'))
    const logging = block(text, 'aws_s3_bucket_logging', 'site_assets_logging')
    expect(logging).toMatch(/target_bucket\s*=\s*aws_s3_bucket\.site_logs\.id/)
    const policy = block(text, 'aws_s3_bucket_policy', 'site_logs_policy')
    expect(policy).toContain('logging.s3.amazonaws.com')
    expect(policy).toContain('aws_s3_bucket.site_assets.arn')
    expect(policy).toMatch(
      /"aws:SourceAccount"\s*=\s*data\.aws_caller_identity\.site_logs_caller\.account_id/,
    )
  })

  it('one bucket can be a CloudFront origin and receive both kinds of access logs', () => {
    // The HA web log bucket also gets the logs of a second bucket and sits behind CloudFront:
    // its one bucket policy merges the three statements.
    const d = template('ha-web')
    const site = template('static-site')
    const logs = node(d, 'access-logs')
    d.nodes.push(
      { ...node(site, 'cdn') },
      {
        ...node(site, 'site-bucket'),
        parentId: logs.parentId,
        config: { accessLogsBucketId: logs.id },
      },
    )
    d.edges.push({ id: 'e-cdn-logs', source: 'cdn', target: logs.id, type: 'traffic', config: {} })
    const policy = block(hcl(d), 'aws_s3_bucket_policy', 'access_logs_policy')
    expect(policy).toContain('logdelivery.elasticloadbalancing.amazonaws.com')
    expect(policy).toContain('logging.s3.amazonaws.com')
    expect(policy).toContain('aws_s3_bucket.site_assets.arn')
    expect(policy).toContain('cloudfront.amazonaws.com')
  })

  it('DynamoDB tables get point-in-time recovery when it is on', () => {
    const d = template('serverless-api')
    expect(block(hcl(d), 'aws_dynamodb_table', 'orders')).toMatch(
      /point_in_time_recovery \{\s*enabled\s*=\s*true/,
    )
    patch(d, 'orders', { pointInTimeRecovery: false })
    expect(block(hcl(d), 'aws_dynamodb_table', 'orders')).not.toContain('point_in_time_recovery')
  })

  it('an EKS cluster keeps a private endpoint and drops the public one on request', () => {
    const e = containerExamples.find((x) => x.componentId === 'eks-cluster')
    if (!e) throw new Error('no eks example')
    const d = e.build()
    const name = node(d, 'eks-cluster')
      .name.replace(/[^a-z0-9]+/gi, '_')
      .toLowerCase()
    const pub = block(hcl(d), 'aws_eks_cluster', name)
    expect(pub).toMatch(/endpoint_private_access\s*=\s*true/)
    expect(pub).toMatch(/endpoint_public_access\s*=\s*true/)
    patch(d, 'eks-cluster', { privateEndpointOnly: true })
    expect(block(hcl(d), 'aws_eks_cluster', name)).toMatch(/endpoint_public_access\s*=\s*false/)
  })
})
