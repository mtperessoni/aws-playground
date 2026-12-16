import { z } from 'zod'
import type { ComponentDefinition, SettingField } from '@/core/catalog/types'
import type { JsonObject } from '@/core/json'
import { INSTANCE_TYPE_OPTIONS } from './instanceTypes'

/**
 * The 13 services of PRD-003. Config keys are a contract with the simulation, Terraform export,
 * templates and lessons: document every change in docs/trds/TRD-002-rules-engine/services.md.
 *
 * Components that span several subnets (ALB, NLB, Auto Scaling group, Lambda in a VPC, DB and
 * cache subnet groups) list them in `subnetIds` (array of subnet node ids). Empty means "chosen
 * automatically". The settings form has no node picker yet, so it edits the list as plain text
 * (comma separated); readers accept both shapes (`idList` in topology.ts).
 */

type ConfigSchema = ComponentDefinition['configSchema']

function schema(shape: z.ZodRawShape): ConfigSchema {
  return z.looseObject(shape) as unknown as ConfigSchema
}

const idListSchema = z.union([z.array(z.string()), z.string()])

const SIZE = { width: 160, height: 72 }

const subnetIdsField = (help: string): SettingField => ({
  kind: 'node-refs',
  key: 'subnetIds',
  label: 'Subnets',
  help,
  nodeTypes: ['subnet'],
  multiple: true,
})

const instanceTypeField: SettingField = {
  kind: 'select',
  key: 'instanceType',
  label: 'Instance type',
  options: INSTANCE_TYPE_OPTIONS,
}

const ebsEncryptedField: SettingField = {
  kind: 'switch',
  key: 'ebsEncrypted',
  label: 'Encrypt EBS volumes',
  help: 'Encrypts the root volume with an AWS KMS key. Off unless the account turns on encryption by default.',
}

const accessLogsField = (help: string): SettingField => ({
  kind: 'node-refs',
  key: 'accessLogsBucketId',
  label: 'Access logs bucket',
  help,
  nodeTypes: ['s3'],
})

function service(
  def: Omit<ComponentDefinition, 'container' | 'defaultSize' | 'phase' | 'icon'> & {
    icon?: string
  },
): ComponentDefinition {
  return { icon: def.id, container: false, defaultSize: SIZE, phase: 'skeleton', ...def }
}

const SCHEMES = [
  { value: 'internet-facing', label: 'Internet-facing' },
  { value: 'internal', label: 'Internal' },
]

const ec2 = service({
  id: 'ec2',
  category: 'compute',
  label: 'EC2 instance',
  aliases: ['server', 'virtual machine', 'vm', 'instance'],
  summary: 'A virtual server launched into one subnet of a VPC.',
  defaultConfig: { instanceType: 't3.micro', associatePublicIp: false, ebsEncrypted: true },
  configSchema: schema({
    instanceType: z.string().min(1),
    associatePublicIp: z.boolean(),
    ebsEncrypted: z.boolean().optional(),
  }),
  settings: [
    instanceTypeField,
    {
      kind: 'switch',
      key: 'associatePublicIp',
      label: 'Public IPv4 address',
      help: 'Gives the instance a public address; it still needs a route to an internet gateway.',
    },
    ebsEncryptedField,
  ],
})

const autoScalingGroup = service({
  id: 'auto-scaling-group',
  category: 'compute',
  label: 'Auto Scaling group',
  aliases: ['asg', 'autoscaling', 'scaling group', 'fleet'],
  summary: 'Keeps a fleet of EC2 instances sized to demand, spread over the AZs of its subnets.',
  defaultConfig: {
    subnetIds: [],
    instanceType: 't3.micro',
    minSize: 1,
    maxSize: 4,
    desiredCapacity: 2,
    associatePublicIp: false,
    healthCheckType: 'elb',
    scalingMetric: 'cpu',
    targetValue: 60,
    ebsEncrypted: true,
  },
  configSchema: z
    .looseObject({
      subnetIds: idListSchema,
      instanceType: z.string().min(1),
      minSize: z.number().int().min(0),
      maxSize: z.number().int().min(0),
      desiredCapacity: z.number().int().min(0),
      associatePublicIp: z.boolean(),
      healthCheckType: z.enum(['ec2', 'elb']),
      scalingMetric: z.enum(['none', 'cpu', 'requests-per-target']),
      targetValue: z.number().positive(),
      ebsEncrypted: z.boolean().optional(),
    })
    .refine((c) => c.minSize <= c.desiredCapacity && c.desiredCapacity <= c.maxSize, {
      message: 'Desired capacity must be between the minimum and maximum size',
    }) as unknown as ConfigSchema,
  settings: [
    subnetIdsField('Subnets the group spreads its instances over (one VPC). Empty: every subnet.'),
    instanceTypeField,
    { kind: 'number', key: 'minSize', label: 'Minimum size', min: 0, step: 1 },
    { kind: 'number', key: 'maxSize', label: 'Maximum size', min: 0, step: 1 },
    { kind: 'number', key: 'desiredCapacity', label: 'Desired capacity', min: 0, step: 1 },
    {
      kind: 'switch',
      key: 'associatePublicIp',
      label: 'Public IPv4 address',
      help: 'Gives each instance a public address; it still needs public subnets.',
    },
    {
      kind: 'select',
      key: 'healthCheckType',
      label: 'Health check',
      options: [
        { value: 'elb', label: 'Load balancer' },
        { value: 'ec2', label: 'EC2 status' },
      ],
    },
    {
      kind: 'select',
      key: 'scalingMetric',
      label: 'Scaling policy',
      options: [
        { value: 'none', label: 'None (fixed size)' },
        { value: 'cpu', label: 'Target CPU utilisation' },
        { value: 'requests-per-target', label: 'Requests per target' },
      ],
    },
    {
      kind: 'number',
      key: 'targetValue',
      label: 'Scaling target',
      help: 'Percent CPU, or requests per target per minute.',
      min: 1,
      visibleWhen: (c) => c.scalingMetric !== 'none',
    },
    ebsEncryptedField,
  ],
})

const alb = service({
  id: 'alb',
  category: 'edge',
  label: 'Application Load Balancer',
  aliases: ['load balancer', 'elb', 'layer 7', 'http load balancer'],
  summary: 'Routes HTTP and HTTPS requests to targets across the AZs of at least two subnets.',
  defaultConfig: {
    scheme: 'internet-facing',
    subnetIds: [],
    listenerProtocol: 'HTTPS',
    listenerPort: 443,
    idleTimeoutSeconds: 60,
    deletionProtection: false,
    dropInvalidHeaders: false,
    accessLogsBucketId: '',
  },
  configSchema: schema({
    scheme: z.enum(['internet-facing', 'internal']),
    subnetIds: idListSchema,
    listenerProtocol: z.enum(['HTTP', 'HTTPS']),
    listenerPort: z.number().int().min(1).max(65535),
    idleTimeoutSeconds: z.number().int().min(1).max(4000),
    deletionProtection: z.boolean().optional(),
    dropInvalidHeaders: z.boolean().optional(),
    accessLogsBucketId: z.string().optional(),
  }),
  settings: [
    { kind: 'select', key: 'scheme', label: 'Scheme', options: SCHEMES },
    subnetIdsField('One subnet per AZ, at least two AZs. Empty: chosen automatically.'),
    {
      kind: 'select',
      key: 'listenerProtocol',
      label: 'Listener protocol',
      options: [
        { value: 'HTTPS', label: 'HTTPS' },
        { value: 'HTTP', label: 'HTTP' },
      ],
    },
    { kind: 'number', key: 'listenerPort', label: 'Listener port', min: 1, max: 65535 },
    {
      kind: 'number',
      key: 'idleTimeoutSeconds',
      label: 'Idle timeout',
      unit: 's',
      min: 1,
      max: 4000,
    },
    {
      kind: 'switch',
      key: 'deletionProtection',
      label: 'Deletion protection',
      help: 'The load balancer cannot be deleted until you turn this off.',
    },
    {
      kind: 'switch',
      key: 'dropInvalidHeaders',
      label: 'Drop invalid header fields',
      help: 'Removes HTTP headers with invalid names before the request reaches the targets.',
    },
    accessLogsField('An S3 bucket of the design that receives one log line per request.'),
  ],
})

const nlb = service({
  id: 'nlb',
  category: 'edge',
  label: 'Network Load Balancer',
  aliases: ['load balancer', 'elb', 'layer 4', 'tcp load balancer'],
  summary: 'Routes TCP, UDP and TLS traffic to targets across one or more AZs.',
  defaultConfig: {
    scheme: 'internet-facing',
    subnetIds: [],
    listenerProtocol: 'TCP',
    listenerPort: 443,
    crossZone: false,
  },
  configSchema: schema({
    scheme: z.enum(['internet-facing', 'internal']),
    subnetIds: idListSchema,
    listenerProtocol: z.enum(['TCP', 'UDP', 'TLS']),
    listenerPort: z.number().int().min(1).max(65535),
    crossZone: z.boolean(),
  }),
  settings: [
    { kind: 'select', key: 'scheme', label: 'Scheme', options: SCHEMES },
    subnetIdsField('One subnet per AZ, at least one. Empty: chosen automatically.'),
    {
      kind: 'select',
      key: 'listenerProtocol',
      label: 'Listener protocol',
      options: [
        { value: 'TCP', label: 'TCP' },
        { value: 'UDP', label: 'UDP' },
        { value: 'TLS', label: 'TLS' },
      ],
    },
    { kind: 'number', key: 'listenerPort', label: 'Listener port', min: 1, max: 65535 },
    {
      kind: 'switch',
      key: 'crossZone',
      label: 'Cross-zone load balancing',
      help: 'Off by default on a Network Load Balancer.',
    },
  ],
})

const lambda = service({
  id: 'lambda',
  category: 'compute',
  label: 'Lambda function',
  aliases: ['function', 'serverless', 'faas'],
  summary: 'Runs code on demand. In a Region by default; drop it into a VPC to attach it.',
  defaultConfig: {
    runtime: 'nodejs22.x',
    architecture: 'x86_64',
    memoryMb: 128,
    timeoutSeconds: 3,
    provisionedConcurrency: 0,
    subnetIds: [],
    securityGroupIds: [],
  },
  configSchema: schema({
    runtime: z.string().min(1),
    architecture: z.enum(['x86_64', 'arm64']),
    memoryMb: z.number().int().min(128).max(10240),
    timeoutSeconds: z.number().int().min(1).max(900),
    provisionedConcurrency: z.number().int().min(0),
    subnetIds: idListSchema,
    securityGroupIds: idListSchema,
  }),
  settings: [
    {
      kind: 'select',
      key: 'runtime',
      label: 'Runtime',
      options: [
        { value: 'nodejs22.x', label: 'Node.js 22' },
        { value: 'python3.13', label: 'Python 3.13' },
        { value: 'java21', label: 'Java 21' },
        { value: 'dotnet8', label: '.NET 8' },
      ],
    },
    {
      kind: 'select',
      key: 'architecture',
      label: 'Architecture',
      options: [
        { value: 'x86_64', label: 'x86_64' },
        { value: 'arm64', label: 'arm64 (Graviton)' },
      ],
    },
    { kind: 'number', key: 'memoryMb', label: 'Memory', unit: 'MB', min: 128, max: 10240 },
    { kind: 'number', key: 'timeoutSeconds', label: 'Timeout', unit: 's', min: 1, max: 900 },
    {
      kind: 'number',
      key: 'provisionedConcurrency',
      label: 'Provisioned concurrency',
      min: 0,
      step: 1,
    },
    subnetIdsField('Used when the function sits inside a VPC. Empty: every subnet of the VPC.'),
    {
      kind: 'node-refs',
      key: 'securityGroupIds',
      label: 'Security groups',
      help: 'Security groups of the same VPC (VPC-attached functions only). None: the VPC default group.',
      nodeTypes: ['security-group'],
      multiple: true,
    },
  ],
})

const RDS_ENGINES = [
  { value: 'postgres', label: 'PostgreSQL' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'mariadb', label: 'MariaDB' },
]

const rds = service({
  id: 'rds',
  category: 'data',
  label: 'RDS database',
  aliases: ['database', 'sql', 'postgres', 'mysql', 'relational'],
  summary: 'A managed relational database in one subnet, with a DB subnet group over two AZs.',
  defaultConfig: {
    engine: 'postgres',
    instanceClass: 'db.t3.micro',
    storageGb: 20,
    multiAz: false,
    publiclyAccessible: false,
    subnetIds: [],
    standbySubnetId: '',
    backupRetentionDays: 7,
    deletionProtection: false,
  },
  configSchema: schema({
    engine: z.enum(['postgres', 'mysql', 'mariadb']),
    instanceClass: z.string().min(1),
    storageGb: z.number().int().min(20).max(65536),
    multiAz: z.boolean(),
    publiclyAccessible: z.boolean(),
    subnetIds: idListSchema,
    standbySubnetId: z.string(),
    backupRetentionDays: z.number().int().min(0).max(35).optional(),
    deletionProtection: z.boolean().optional(),
  }),
  settings: [
    { kind: 'select', key: 'engine', label: 'Engine', options: RDS_ENGINES },
    {
      kind: 'select',
      key: 'instanceClass',
      label: 'Instance class',
      options: [
        { value: 'db.t3.micro', label: 'db.t3.micro (2 vCPU, 1 GiB)' },
        { value: 'db.t3.small', label: 'db.t3.small (2 vCPU, 2 GiB)' },
        { value: 'db.t3.medium', label: 'db.t3.medium (2 vCPU, 4 GiB)' },
        { value: 'db.m5.large', label: 'db.m5.large (2 vCPU, 8 GiB)' },
        { value: 'db.r5.large', label: 'db.r5.large (2 vCPU, 16 GiB)' },
      ],
    },
    { kind: 'number', key: 'storageGb', label: 'Storage', unit: 'GiB', min: 20 },
    {
      kind: 'switch',
      key: 'multiAz',
      label: 'Multi-AZ',
      help: 'Keeps a synchronous standby in another AZ.',
    },
    {
      kind: 'node-refs',
      key: 'standbySubnetId',
      nodeTypes: ['subnet'],
      label: 'Standby subnet',
      help: 'Optional. Must be in a different AZ from the primary. Empty: RDS chooses.',
      visibleWhen: (c) => c.multiAz === true,
    },
    {
      kind: 'switch',
      key: 'publiclyAccessible',
      label: 'Public access',
      help: 'Every subnet of the DB subnet group must then be public.',
    },
    subnetIdsField('DB subnet group: subnets over at least two AZs. Empty: every subnet.'),
    {
      kind: 'number',
      key: 'backupRetentionDays',
      label: 'Backup retention',
      unit: 'days',
      help: 'Automated backups and point-in-time restore. 0 turns them off.',
      min: 0,
      max: 35,
      step: 1,
    },
    {
      kind: 'switch',
      key: 'deletionProtection',
      label: 'Deletion protection',
      help: 'The database cannot be deleted until you turn this off.',
    },
  ],
})

const elasticache = service({
  id: 'elasticache',
  category: 'data',
  label: 'ElastiCache cluster',
  aliases: ['cache', 'redis', 'valkey', 'memcached', 'in-memory'],
  summary: 'A managed in-memory cache launched through a subnet group of one VPC.',
  defaultConfig: { engine: 'valkey', nodeType: 'cache.t3.micro', nodeCount: 1, subnetIds: [] },
  configSchema: schema({
    engine: z.enum(['valkey', 'redis', 'memcached']),
    nodeType: z.string().min(1),
    nodeCount: z.number().int().min(1).max(500),
    subnetIds: idListSchema,
  }),
  settings: [
    {
      kind: 'select',
      key: 'engine',
      label: 'Engine',
      options: [
        { value: 'valkey', label: 'Valkey' },
        { value: 'redis', label: 'Redis OSS' },
        { value: 'memcached', label: 'Memcached' },
      ],
    },
    {
      kind: 'select',
      key: 'nodeType',
      label: 'Node type',
      options: [
        { value: 'cache.t3.micro', label: 'cache.t3.micro' },
        { value: 'cache.t3.small', label: 'cache.t3.small' },
        { value: 'cache.m5.large', label: 'cache.m5.large' },
        { value: 'cache.r5.large', label: 'cache.r5.large' },
      ],
    },
    { kind: 'number', key: 'nodeCount', label: 'Nodes', min: 1, max: 500, step: 1 },
    subnetIdsField('Subnet group (one VPC). Empty: every subnet of the VPC.'),
  ],
})

const dynamodb = service({
  id: 'dynamodb',
  category: 'data',
  label: 'DynamoDB table',
  aliases: ['nosql', 'key-value', 'table', 'database'],
  summary: 'A regional, fully managed key-value and document table.',
  defaultConfig: {
    billingMode: 'on-demand',
    readCapacityUnits: 5,
    writeCapacityUnits: 5,
    streamEnabled: false,
    pointInTimeRecovery: false,
  },
  configSchema: schema({
    billingMode: z.enum(['on-demand', 'provisioned']),
    readCapacityUnits: z.number().int().min(1),
    writeCapacityUnits: z.number().int().min(1),
    streamEnabled: z.boolean(),
    pointInTimeRecovery: z.boolean().optional(),
  }),
  settings: [
    {
      kind: 'select',
      key: 'billingMode',
      label: 'Capacity mode',
      options: [
        { value: 'on-demand', label: 'On-demand' },
        { value: 'provisioned', label: 'Provisioned' },
      ],
    },
    {
      kind: 'number',
      key: 'readCapacityUnits',
      label: 'Read capacity',
      unit: 'RCU',
      min: 1,
      visibleWhen: (c) => c.billingMode === 'provisioned',
    },
    {
      kind: 'number',
      key: 'writeCapacityUnits',
      label: 'Write capacity',
      unit: 'WCU',
      min: 1,
      visibleWhen: (c) => c.billingMode === 'provisioned',
    },
    {
      kind: 'switch',
      key: 'streamEnabled',
      label: 'DynamoDB Streams',
      help: 'Lets a Lambda function react to item changes.',
    },
    {
      kind: 'switch',
      key: 'pointInTimeRecovery',
      label: 'Point-in-time recovery',
      help: 'Continuous backups: restore the table to any second of the last 35 days.',
    },
  ],
})

const s3 = service({
  id: 's3',
  category: 'data',
  label: 'S3 bucket',
  aliases: ['bucket', 'object storage', 'storage', 'static website'],
  summary: 'Regional object storage. A bucket lives in a Region, never in a VPC.',
  defaultConfig: {
    storageClass: 'STANDARD',
    versioning: false,
    staticWebsite: false,
    accessLogsBucketId: '',
  },
  configSchema: schema({
    storageClass: z.enum(['STANDARD', 'STANDARD_IA', 'INTELLIGENT_TIERING', 'GLACIER_IR']),
    versioning: z.boolean(),
    staticWebsite: z.boolean(),
    accessLogsBucketId: z.string().optional(),
  }),
  settings: [
    {
      kind: 'select',
      key: 'storageClass',
      label: 'Storage class',
      options: [
        { value: 'STANDARD', label: 'Standard' },
        { value: 'STANDARD_IA', label: 'Standard-IA' },
        { value: 'INTELLIGENT_TIERING', label: 'Intelligent-Tiering' },
        { value: 'GLACIER_IR', label: 'Glacier Instant Retrieval' },
      ],
    },
    { kind: 'switch', key: 'versioning', label: 'Versioning' },
    {
      kind: 'switch',
      key: 'staticWebsite',
      label: 'Static website hosting',
      help: 'Needed for a Route 53 alias to the bucket.',
    },
    accessLogsField(
      'Another S3 bucket of the design that receives the server access logs of this one.',
    ),
  ],
})

const sqs = service({
  id: 'sqs',
  category: 'messaging',
  label: 'SQS queue',
  aliases: ['queue', 'message queue', 'fifo', 'buffer'],
  summary: 'A regional message queue that decouples producers from consumers.',
  defaultConfig: {
    queueType: 'standard',
    visibilityTimeoutSeconds: 30,
    messageRetentionSeconds: 345600,
    delaySeconds: 0,
  },
  configSchema: schema({
    queueType: z.enum(['standard', 'fifo']),
    visibilityTimeoutSeconds: z.number().int().min(0).max(43200),
    messageRetentionSeconds: z.number().int().min(60).max(1209600),
    delaySeconds: z.number().int().min(0).max(900),
  }),
  settings: [
    {
      kind: 'select',
      key: 'queueType',
      label: 'Queue type',
      options: [
        { value: 'standard', label: 'Standard' },
        { value: 'fifo', label: 'FIFO' },
      ],
    },
    {
      kind: 'number',
      key: 'visibilityTimeoutSeconds',
      label: 'Visibility timeout',
      unit: 's',
      min: 0,
      max: 43200,
    },
    {
      kind: 'number',
      key: 'messageRetentionSeconds',
      label: 'Message retention',
      unit: 's',
      min: 60,
      max: 1209600,
    },
    { kind: 'number', key: 'delaySeconds', label: 'Delivery delay', unit: 's', min: 0, max: 900 },
  ],
})

const apiGateway = service({
  id: 'api-gateway',
  category: 'edge',
  label: 'API Gateway',
  aliases: ['api', 'rest api', 'http api', 'gateway'],
  summary:
    'A regional API front door that routes requests to Lambda, HTTP backends or AWS services.',
  defaultConfig: {
    apiType: 'rest',
    endpointType: 'regional',
    customDomain: '',
    vpcLink: false,
    throttleRateLimit: 10000,
    throttleBurstLimit: 5000,
  },
  configSchema: schema({
    apiType: z.enum(['rest', 'http']),
    endpointType: z.enum(['regional', 'edge-optimized']),
    customDomain: z.string(),
    vpcLink: z.boolean(),
    throttleRateLimit: z.number().min(1),
    throttleBurstLimit: z.number().min(1),
  }),
  settings: [
    {
      kind: 'select',
      key: 'apiType',
      label: 'API type',
      options: [
        { value: 'rest', label: 'REST API' },
        { value: 'http', label: 'HTTP API' },
      ],
    },
    {
      kind: 'select',
      key: 'endpointType',
      label: 'Endpoint type',
      options: [
        { value: 'regional', label: 'Regional' },
        { value: 'edge-optimized', label: 'Edge-optimized' },
      ],
    },
    {
      kind: 'text',
      key: 'customDomain',
      label: 'Custom domain name',
      help: 'Needed for a Route 53 alias to the API.',
      placeholder: 'api.example.com',
    },
    {
      kind: 'switch',
      key: 'vpcLink',
      label: 'VPC link',
      help: 'Lets the API reach an internal load balancer (private integration).',
    },
    {
      kind: 'number',
      key: 'throttleRateLimit',
      label: 'Throttle rate',
      unit: 'req/s',
      min: 1,
    },
    {
      kind: 'number',
      key: 'throttleBurstLimit',
      label: 'Throttle burst',
      unit: 'req',
      min: 1,
    },
  ],
})

const cloudfront = service({
  id: 'cloudfront',
  category: 'edge',
  label: 'CloudFront distribution',
  aliases: ['cdn', 'content delivery', 'edge cache', 'distribution'],
  summary: 'A global CDN that caches content at edge locations in front of its origins.',
  defaultConfig: {
    vpcOrigin: false,
    priceClass: 'PriceClass_All',
    defaultTtlSeconds: 86400,
    viewerProtocolPolicy: 'redirect-to-https',
    alternateDomain: '',
  },
  configSchema: schema({
    vpcOrigin: z.boolean(),
    priceClass: z.enum(['PriceClass_All', 'PriceClass_200', 'PriceClass_100']),
    defaultTtlSeconds: z.number().int().min(0),
    viewerProtocolPolicy: z.enum(['allow-all', 'redirect-to-https', 'https-only']),
    alternateDomain: z.string(),
  }),
  settings: [
    {
      kind: 'switch',
      key: 'vpcOrigin',
      label: 'VPC origins',
      help: 'Reach private load balancers and instances in a VPC that has an internet gateway.',
    },
    {
      kind: 'select',
      key: 'priceClass',
      label: 'Price class',
      options: [
        { value: 'PriceClass_All', label: 'All edge locations' },
        { value: 'PriceClass_200', label: 'North America, Europe, Asia, Africa' },
        { value: 'PriceClass_100', label: 'North America and Europe' },
      ],
    },
    {
      kind: 'number',
      key: 'defaultTtlSeconds',
      label: 'Default TTL',
      unit: 's',
      min: 0,
    },
    {
      kind: 'select',
      key: 'viewerProtocolPolicy',
      label: 'Viewer protocol',
      options: [
        { value: 'allow-all', label: 'HTTP and HTTPS' },
        { value: 'redirect-to-https', label: 'Redirect HTTP to HTTPS' },
        { value: 'https-only', label: 'HTTPS only' },
      ],
    },
    {
      kind: 'text',
      key: 'alternateDomain',
      label: 'Alternate domain name',
      placeholder: 'www.example.com',
    },
  ],
})

const route53 = service({
  id: 'route53',
  category: 'edge',
  label: 'Route 53 hosted zone',
  aliases: ['dns', 'domain', 'hosted zone', 'name server'],
  summary: 'A global DNS hosted zone whose alias records point at AWS resources.',
  defaultConfig: {
    zoneName: 'example.com',
    zoneType: 'public',
    routingPolicy: 'simple',
    ttlSeconds: 60,
  },
  configSchema: schema({
    zoneName: z.string().min(1),
    zoneType: z.enum(['public', 'private']),
    routingPolicy: z.enum(['simple', 'weighted', 'latency', 'failover', 'geolocation']),
    ttlSeconds: z.number().int().min(0),
  }),
  settings: [
    { kind: 'text', key: 'zoneName', label: 'Domain name', placeholder: 'example.com' },
    {
      kind: 'select',
      key: 'zoneType',
      label: 'Zone type',
      options: [
        { value: 'public', label: 'Public hosted zone' },
        { value: 'private', label: 'Private hosted zone' },
      ],
    },
    {
      kind: 'select',
      key: 'routingPolicy',
      label: 'Routing policy',
      options: [
        { value: 'simple', label: 'Simple' },
        { value: 'weighted', label: 'Weighted' },
        { value: 'latency', label: 'Latency' },
        { value: 'failover', label: 'Failover' },
        { value: 'geolocation', label: 'Geolocation' },
      ],
    },
    { kind: 'number', key: 'ttlSeconds', label: 'TTL', unit: 's', min: 0 },
  ],
})

const components: ComponentDefinition[] = [
  ec2,
  autoScalingGroup,
  alb,
  nlb,
  lambda,
  rds,
  elasticache,
  dynamodb,
  s3,
  sqs,
  apiGateway,
  cloudfront,
  route53,
]

/** Default config of a service as a plain object (handy for tests and templates). */
export function defaultConfigOf(id: string): JsonObject {
  return components.find((c) => c.id === id)?.defaultConfig ?? {}
}

export default components
