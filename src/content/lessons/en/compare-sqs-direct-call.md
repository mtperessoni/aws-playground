---
id: compare-sqs-direct-call
title: SQS queue vs a direct call
kind: comparison
scope: global
summary: Decide whether one service should hand work to another through an SQS queue or call it directly and wait for the answer.
related: [sqs, lambda, api-gateway, ec2, s3]
---
## Summary

A direct call means the caller sends a request and waits for the reply. A queue means the caller drops a message and moves on, and a consumer picks it up later by polling. The direct call is simpler and gives an answer. The queue absorbs bursts, survives a slow or absent consumer and lets you scale workers separately, at the price of delay and extra moving parts ([SQS queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)).

A queue does not fix a consumer that is too slow for ever: if work arrives faster than workers drain it, the backlog keeps growing and messages are deleted once they pass the retention period ([SQS message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)).

## Decision table

| Criterion | SQS queue | Direct call |
|---|---|---|
| Caller gets the result | No reply comes back in the same request, so the caller learns the outcome some other way ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)) | Yes, a synchronous Lambda invoke waits and returns the response ([synchronous invocation](https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html)) |
| Consumer is slow or down | Messages wait in the queue, and the backlog can hold an unlimited number of messages ([standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html)) | The caller sees an error or a timeout and must retry itself ([synchronous invocation](https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html)) |
| How long a request can take | A message is kept for 4 days by default and up to 14 days ([message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)) | An API Gateway integration waits at most 29 seconds by default ([REST API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)) |
| Traffic bursts | The queue absorbs the burst and workers drain it at their own pace ([standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html)) | The consumer must handle the peak rate directly, or it throttles ([API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html)) |
| Delivery guarantee | A standard queue delivers at least once, possibly more than once; FIFO removes duplicates inside a 5-minute window ([exactly-once processing](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html)) | One attempt per call, and the caller decides whether to retry ([synchronous invocation](https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html)) |
| Ordering | Best effort on a standard queue, strict within a message group on FIFO ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)) | Follows the order the caller sends and waits |
| Payload size | Up to 1 MiB per message ([message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)) | Up to 10 MB through API Gateway ([REST API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)) |
| Moving parts | A queue, consumers, a visibility timeout and usually a dead-letter queue ([dead-letter queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html)) | Just the two services |
| Billing | Per request, so batching up to 10 messages lowers cost ([batching](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-throughput-horizontal-scaling-and-batching.html)) | No queue to pay for; the caller and callee keep running during the wait |

## Choose X when

### SQS queue

- The caller does not need the result right now, for example sending an email or resizing an image.
- Traffic is spiky and you want the consumers sized for the average, not the peak ([standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html)).
- The consumer may be slow or briefly down, and you cannot afford to lose the request ([message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)).
- Many workers should share one stream of tasks, with idempotent handling of duplicates ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)).
- A producer such as S3 or API Gateway should hand off work without waiting ([S3 destinations](https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-how-to-event-types-and-destinations.html)).

### Direct call

- The caller needs the answer to continue, such as a price lookup or a login check ([synchronous invocation](https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html)).
- The work is fast and fits inside the entry point's timeout ([REST API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)).
- You want the simplest design, with no queue, no polling and no duplicates to handle.
- You need an immediate error so the user can correct the request.

## Sources

- [Amazon SQS queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)
- [Amazon SQS message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)
- [Amazon SQS standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html)
- [Exactly-once processing in Amazon SQS](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html)
- [Invoke a Lambda function synchronously](https://docs.aws.amazon.com/lambda/latest/dg/invocation-sync.html)
- [Quotas for configuring and running a REST API in API Gateway](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-execution-service-limits-table.html)
- [Amazon API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html)
