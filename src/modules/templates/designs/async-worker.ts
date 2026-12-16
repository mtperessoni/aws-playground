import { designBuilder } from '@/core/design/builder'
import { defineTemplate } from '../define'
import { region } from '../network'

/** Accept work fast and do it later: API Gateway puts jobs on an SQS queue, Lambda workers drain it. */
export default defineTemplate({
  id: 'async-worker',
  name: 'Async worker',
  level: 'intermediate',
  description:
    'API Gateway accepts a job and puts it on an SQS queue straight away, so the caller never waits for the slow part. Lambda workers read the queue in batches and store the results in DynamoDB, and a dead-letter queue keeps the jobs that keep failing. A burst of traffic makes the queue longer instead of making requests fail.',
  build() {
    const b = designBuilder('Async worker')
    const users = b.node('clients', { id: 'users', name: 'Users' })
    const reg = region(b)
    const api = b.node('api-gateway', {
      id: 'api',
      parent: reg,
      name: 'jobs-api',
      config: { apiType: 'rest', endpointType: 'regional' },
    })
    const queue = b.node('sqs', {
      id: 'jobs',
      parent: reg,
      name: 'jobs',
      config: { queueType: 'standard', visibilityTimeoutSeconds: 180 },
    })
    const dlq = b.node('sqs', {
      id: 'jobs-dlq',
      parent: reg,
      name: 'jobs-dlq',
      config: { queueType: 'standard', visibilityTimeoutSeconds: 180 },
    })
    const worker = b.node('lambda', {
      id: 'worker',
      parent: reg,
      name: 'job-worker',
      config: { runtime: 'nodejs22.x', architecture: 'arm64', memoryMb: 512, timeoutSeconds: 30 },
    })
    const results = b.node('dynamodb', {
      id: 'results',
      parent: reg,
      name: 'job-results',
      config: { billingMode: 'on-demand', pointInTimeRecovery: true },
    })
    b.edge(users, api, { id: 'e-users-api' })
    b.edge(api, queue, { id: 'e-api-jobs' })
    b.edge(queue, worker, { id: 'e-jobs-worker' })
    b.edge(worker, results, { id: 'e-worker-results' })
    b.edge(queue, dlq, { id: 'e-jobs-dlq', name: 'dead-letter queue' })
    return b.build()
  },
  tour: [
    {
      nodeId: 'api',
      why: 'API Gateway accepts the job and writes it to the queue without waiting for it to be processed, so callers get an answer in milliseconds.',
      lesson: { lessonId: 'api-gateway', section: 'how-it-works' },
    },
    {
      nodeId: 'jobs',
      why: 'The SQS queue is a buffer between the fast front door and the slower workers, so a burst becomes a backlog instead of errors.',
      lesson: { lessonId: 'sqs', section: 'how-it-works' },
    },
    {
      nodeId: 'worker',
      why: 'Lambda reads the queue in batches and runs one worker per batch, scaling out while there is a backlog.',
      lesson: { lessonId: 'lambda', section: 'how-it-works' },
    },
    {
      nodeId: 'results',
      why: 'DynamoDB stores the result of each job, so the answer outlives the function that produced it.',
      lesson: { lessonId: 'dynamodb', section: 'how-it-works' },
    },
    {
      nodeId: 'jobs-dlq',
      why: 'The dead-letter queue catches jobs that keep failing, so one bad message cannot block the queue or be lost.',
      lesson: { lessonId: 'sqs', section: 'common-mistakes' },
    },
  ],
  load: {
    targetRps: 5_000,
    shape: 'spike',
    durationSeconds: 60,
    entryNodeId: 'users',
    work: { readRatio: 0, payloadKb: 2, cpuMs: 500, dbQueries: 1, cacheHitRatio: 0 },
    rationale:
      'A spike of 5,000 jobs per second, each needing half a second of CPU, is far more than the workers can run: at 512 MB a job takes about 1.7 s of Lambda time, so the default 1,000 concurrent executions drain about 580 jobs per second.',
  },
  expected: {
    summary:
      'Nothing fails: the API keeps accepting jobs and the queue absorbs the spike. The backlog grows while the spike lasts because the workers run at their concurrency limit, then drains slowly, at the few jobs per second the workers have spare above the normal traffic.',
    firstFailure: null,
  },
})
