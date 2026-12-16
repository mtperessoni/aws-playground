---
id: sqs
title: Amazon SQS
kind: component
scope: region
summary: Amazon SQS is a regional managed message queue that lets a producer hand work to consumers that poll for it, so the two sides can run at different speeds.
related: [region, lambda, s3, api-gateway, vpc-endpoint, ec2, compare-sqs-direct-call]
---
## What it is

Amazon SQS is a managed queue. A producer sends messages to it, SQS stores them, and a consumer asks for them later. The producer does not wait for the consumer, and the two do not need to be online at the same moment ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)).

There are two kinds of queue. A standard queue gives very high throughput, delivers each message at least once and orders messages on a best-effort basis ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)). A FIFO queue keeps order within a message group and removes duplicates ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)).

A queue belongs to a {{Region}} and is not placed in a {{VPC}} or a subnet. Your code reaches it through the public SQS endpoint or through an interface VPC endpoint ([SQS and VPC endpoints](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-internetwork-traffic-privacy.html)). On the canvas it is drawn at Region scope.

## How it works

1. A producer calls SendMessage, or SendMessageBatch to send up to 10 messages in one request ([batching](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-throughput-horizontal-scaling-and-batching.html)).
2. A consumer calls ReceiveMessage. The message stays in the queue but becomes invisible to other consumers for the {{visibility timeout}} ([visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html)).
3. When processing succeeds, the consumer calls DeleteMessage. If it does not delete the message before the timeout ends, the message becomes visible again and another consumer can take it ([visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html)).
4. A message that keeps failing can be moved to a {{dead-letter queue}} once it has been received more than the configured maxReceiveCount ([dead-letter queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html)).

The queue does not push messages out: the consumer polls it with ReceiveMessage. {{Short polling}} returns at once even when the queue looks empty, while {{long polling}} waits for a message and cuts down empty responses ([short and long polling](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html)).

Who can talk to a queue:

- **Producers:** any compute that can call the SQS API, an API Gateway AWS service integration ([integration types](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-api-integration-types.html)), or an S3 {{event notification}} ([S3 destinations](https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-how-to-event-types-and-destinations.html)).
- **Consumers:** a Lambda {{event source mapping}}, where Lambda polls the queue and invokes your function with a batch ([Lambda with SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)), or your own code on EC2 or an Auto Scaling group that calls ReceiveMessage in a loop.

The event source mapping is a Lambda resource managed within the Lambda service, so Lambda does the polling instead of your function's network interface ([event source mappings](https://docs.aws.amazon.com/lambda/latest/dg/invocation-eventsourcemapping.html)). That the pollers sit outside your VPC is not spelled out on the pages we read (unverified), so the playground follows its rule that a VPC function consuming SQS through a mapping needs no extra network hop.

**Worked example.** An order API accepts a request and sends a message to a queue, then answers the customer straight away. A Lambda function processes the orders. The function timeout is 20 seconds, and AWS recommends a queue visibility timeout of at least six times the function timeout, so you set 120 seconds or more ([Lambda queue setup](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html)). During a sale, orders arrive faster than the function drains them. The backlog grows, because the number of stored messages is unlimited ([standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html)), but a message is deleted once it passes the retention period ([message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)).

## When to use

- To decouple a fast front end from slow or unreliable work, such as resizing images or sending email ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)).
- To smooth a traffic spike: the queue absorbs the burst and workers drain it at their own pace ([standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html)).
- To spread tasks across many workers, with idempotent processing to cope with duplicates ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)).
- To keep an event from S3 until a worker is ready, using an S3 event notification ([event notifications](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html)).

## When not to use

- When the caller needs the answer in the same request: a queue gives no reply, so a direct call fits better (see the comparison lesson).
- When you need to push to many subscribers at once: SQS delivers each message to one consumer, so a topic or event bus fits better.
- When you want a queue to write into a database for you: SQS cannot push to a target, so a consumer must poll and write. For a managed path to other targets, AWS points to EventBridge Pipes ([Lambda with SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)).

## Compared with

- **SQS vs a direct call:** a direct call is simpler and returns an answer, while SQS survives a slow or absent consumer. See the comparison lesson linked in related.
- **Standard vs FIFO:** standard has nearly unlimited throughput and may deliver a message more than once, and FIFO preserves order per group and deduplicates inside a 5-minute window ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html), [exactly-once processing](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/FIFO-queues-exactly-once-processing.html)).
- **SQS vs S3:** SQS holds short-lived messages for at most 14 days, while S3 holds objects until you delete them ([message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Message size | 1 byte up to 1,048,576 bytes (1 MiB); larger payloads can go through S3 with the Extended Client Library, up to 2 GB | [message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) |
| Message retention | Default 4 days, minimum 60 seconds, maximum 14 days | [message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) |
| Visibility timeout | Default 30 seconds, minimum 0 seconds, maximum 12 hours | [message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) |
| Delivery delay | Default 0 seconds, maximum 15 minutes | [delay queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-delay-queues.html) |
| Long polling wait | At most 20 seconds | [standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html) |
| Batch | Up to 10 messages per batch request | [message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) |
| Message attributes | Up to 10 per message | [message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) |
| Backlog | Unlimited number of stored messages | [standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html) |
| In-flight messages, standard | Approximately 120,000 for most queues; past that, short polling gets an OverLimit error | [standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html) |
| In-flight messages, FIFO | Up to 120,000 | [FIFO queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-fifo.html) |
| Standard throughput | Very high, nearly unlimited API calls per second for each action | [message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) |
| FIFO throughput | 300 API calls per second per action, or 3,000 messages per second with batching of 10; high throughput mode raises it by Region | [queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html), [message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html) |
| FIFO queue name | Ends in .fifo, within the 80-character name limit | [FIFO queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-fifo.html) |
| Lambda consumer scaling | Starts with five concurrent invocations, adds up to 300 a minute, up to 1,250 concurrent invocations | [Lambda scaling for SQS](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-scaling.html) |
| Lambda batch size | Up to 10,000 records for a standard queue; for FIFO, 10 unless provisioned mode is on | [Lambda queue setup](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html) |

A visibility timeout cannot be extended past 12 hours from the first receive, even with repeated extensions ([visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html)).

## Cost model

SQS charges by the request, so batching up to 10 messages per request can substantially cut the bill ([batching](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-throughput-horizontal-scaling-and-batching.html)). Rates and the free allowance are on the [SQS pricing page](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-pricing.html).

- **Requests:** each send, receive, delete and visibility change is a request, priced per million requests ([batching](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-throughput-horizontal-scaling-and-batching.html)).
- **Empty receives:** long polling reduces empty responses and so lowers cost ([short and long polling](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html)).
- **Message size:** larger payloads are billed in more request units than small ones (unverified, see the pricing page above).
- **Data transfer:** priced by the GB for data that leaves the Region or goes to the internet (unverified, see the pricing page above).
- **Lambda provisioned mode:** extra event pollers add their own charge ([Lambda with SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)).

## Common mistakes

- **Dropping a queue into a VPC or subnet.** The playground refuses this, because a queue is a regional service reached through an endpoint, not an address in your subnet ([SQS and VPC endpoints](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-internetwork-traffic-privacy.html)).
- **Private-subnet EC2 reaching SQS with no NAT gateway and no endpoint.** A private subnet has no path to the SQS endpoint, so the playground names both fixes: a NAT gateway, or an interface VPC endpoint for SQS, which works without an internet gateway or NAT ([SQS and VPC endpoints](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-internetwork-traffic-privacy.html)). The SQS guide calls for an interface VPC endpoint here, which is a different endpoint type from the gateway endpoint used for S3 ([SQS and VPC endpoints](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-internetwork-traffic-privacy.html)).
- **Connecting a queue to RDS as if the queue pushes into the database.** SQS does not deliver anywhere on its own. A consumer, which is a Lambda event source mapping or code that polls on EC2, reads each message and then writes to the database ([Lambda with SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html), [short and long polling](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html)). Put a consumer between the queue and the database.
- **Wiring S3 events to a FIFO queue.** S3 event notifications can target standard queues in the bucket's Region, and a FIFO queue is not supported as a destination ([S3 destinations](https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-how-to-event-types-and-destinations.html)). The queue also needs a policy that lets S3 send messages ([queue permissions](https://docs.aws.amazon.com/AmazonS3/latest/userguide/grant-destinations-permissions-to-s3.html)).
- **A visibility timeout shorter than the processing time.** The message reappears while a worker is still busy and gets processed twice ([visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html)). For Lambda, set it to at least six times the function timeout ([Lambda queue setup](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html)).
- **Assuming exactly one delivery on a standard queue.** Standard queues can deliver a message more than once, so make the consumer idempotent ([queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)).
- **No dead-letter queue.** A poison message returns again and again, so set a redrive policy, and for Lambda set maxReceiveCount to at least 5 ([dead-letter queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html), [Lambda queue setup](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-configure.html)).

## Sources

- [Amazon SQS queue types](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-queue-types.html)
- [Amazon SQS message quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-messages.html)
- [Amazon SQS standard queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-queues.html)
- [Amazon SQS FIFO queue quotas](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/quotas-fifo.html)
- [Amazon SQS visibility timeout](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html)
- [Short and long polling](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-short-and-long-polling.html)
- [Dead-letter queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html)
- [Internetwork traffic privacy and VPC endpoints](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-internetwork-traffic-privacy.html)
- [Using Lambda with Amazon SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)
- [S3 event notification destinations](https://docs.aws.amazon.com/AmazonS3/latest/userguide/notification-how-to-event-types-and-destinations.html)
