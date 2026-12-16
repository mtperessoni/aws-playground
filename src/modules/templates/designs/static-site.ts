import { designBuilder } from '@/core/design/builder'
import { defineTemplate } from '../define'
import { region } from '../network'

/** A static website: files in S3, served worldwide through CloudFront, named by Route 53. */
export default defineTemplate({
  id: 'static-site',
  name: 'Static website',
  level: 'beginner',
  description:
    'The site is a set of files in an S3 bucket. CloudFront caches them at edge locations close to your visitors, and Route 53 points your domain name at the CloudFront distribution. There is no server at all, it handles huge traffic cheaply, and it only works for content that does not change per user.',
  nextTemplateId: 'async-worker',
  build() {
    const b = designBuilder('Static website')
    const users = b.node('clients', { id: 'users', name: 'Users' })
    const dns = b.node('route53', {
      id: 'dns',
      name: 'example.com',
      config: { zoneName: 'example.com', zoneType: 'public' },
    })
    const cdn = b.node('cloudfront', {
      id: 'cdn',
      name: 'site-cdn',
      config: { viewerProtocolPolicy: 'redirect-to-https', defaultTtlSeconds: 86400 },
    })
    const reg = region(b)
    const bucket = b.node('s3', {
      id: 'site-bucket',
      parent: reg,
      name: 'site-assets',
      config: {
        storageClass: 'STANDARD',
        versioning: true,
        staticWebsite: false,
        accessLogsBucketId: 'site-logs',
      },
    })
    b.node('s3', {
      id: 'site-logs',
      parent: reg,
      name: 'site-logs',
      config: { storageClass: 'STANDARD', versioning: true, staticWebsite: false },
    })
    b.edge(users, dns, { id: 'e-users-dns' })
    b.edge(dns, cdn, { id: 'e-dns-cdn' })
    b.edge(cdn, bucket, { id: 'e-cdn-bucket' })
    return b.build()
  },
  tour: [
    {
      nodeId: 'dns',
      why: 'Route 53 maps your domain name to the CloudFront distribution, so visitors never need to know its generated address.',
      lesson: { lessonId: 'route53', section: 'how-it-works' },
    },
    {
      nodeId: 'cdn',
      why: 'CloudFront keeps copies of your files at edge locations near each visitor, so most requests are answered without touching the bucket.',
      lesson: { lessonId: 'cloudfront', section: 'how-it-works' },
    },
    {
      nodeId: 'site-bucket',
      why: 'S3 is the origin that stores the files durably, and only cache misses ever reach it.',
      lesson: { lessonId: 's3', section: 'how-it-works' },
    },
  ],
  load: {
    targetRps: 100_000,
    shape: 'constant',
    durationSeconds: 120,
    entryNodeId: 'users',
    work: { readRatio: 1, payloadKb: 200, cpuMs: 0, dbQueries: 0, cacheHitRatio: 0.97 },
    rationale:
      'One hundred thousand page views per second of 200 KB files, with 97 percent served from the CloudFront cache, is a normal busy day for a CDN.',
  },
  expected: {
    summary:
      'The site holds: CloudFront answers almost every request from its cache, so the bucket sees only a few thousand requests per second and nothing fails.',
    firstFailure: null,
  },
})
