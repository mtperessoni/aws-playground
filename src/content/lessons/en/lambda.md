---
id: lambda
title: Lambda function
kind: component
scope: region
summary: A Lambda function runs your code on demand without servers to manage, scales with traffic inside Regional concurrency quotas, and can optionally be attached to a VPC.
related: [ec2, auto-scaling-group, sqs, api-gateway, vpc, subnet, security-group, nat-gateway, vpc-endpoint, compare-ec2-lambda]
---
## What it is

AWS Lambda is a serverless compute service: you upload code and Lambda runs it for you, so there are no servers to provision or patch ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)). A function is triggered by an event, such as an API request, a file landing in S3 or a message in an SQS queue, and each invocation runs on its own ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)). AWS has started to call this original function type an Event Function. The name is new but the API, ARNs and settings still say "function" ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).

A function lives in a {{Region}}, because Lambda concurrency and storage quotas apply per Region ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)). By default it runs inside a VPC that Lambda owns and you cannot see, and that VPC has internet access ([Lambda VPC internet access](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html)). That is why the playground places a Lambda function in the Region, outside your VPC, until you attach it to one.

## How it works

Each request needs an execution environment, which is an isolated runtime that Lambda creates for your code. If an idle one exists Lambda reuses it, otherwise Lambda creates a new one, and that first start is called a cold start ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)). The initialization is billed and adds latency, but cold starts typically affect under 1% of invocations ([execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html)).

**Concurrency.** Concurrency is the number of requests in flight at the same moment. You can estimate it as requests per second multiplied by the average duration in seconds ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)). Two limits then apply. The account-wide pool of concurrent executions is 1,000 per Region by default ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)). And Lambda caps requests per second at 10 times the concurrency quota, so 10,000 requests per second at the default ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)).

**Scaling speed.** For each function, Lambda can add at most 1,000 execution environments every 10 seconds ([function scaling behavior](https://docs.aws.amazon.com/lambda/latest/dg/scaling-behavior.html)). When requests arrive faster than that, or the quota is reached, the extra requests are throttled with a 429 status code ([function scaling behavior](https://docs.aws.amazon.com/lambda/latest/dg/scaling-behavior.html)).

**Worked example.** A function takes 50 ms on average and receives 20,000 requests per second ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)). Its concurrency is 20,000 multiplied by 0.05, which is 1,000, so the pool looks sufficient ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)). But the requests-per-second cap of 10,000 means half of the requests are throttled ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)). Raising the account quota to 2,000 would raise the cap to 20,000 ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)).

**Attaching to a VPC.** To reach private resources such as an RDS database, you attach the function to a VPC by choosing its subnets and security groups. Lambda then creates managed network interfaces called Hyperplane {{ENI}}s in those subnets ([giving functions access to a VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)). Once attached, the function can only reach resources available inside that VPC, unless the VPC itself provides a way out ([giving functions access to a VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)).

## When to use

- Short, event-driven work: an API handler, a file processor, a scheduled job ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).
- Spiky or unpredictable traffic, because Lambda creates and removes execution environments for you as traffic changes ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).
- Glue between services, for example consuming an SQS queue through an event source mapping, where Lambda polls the queue and calls your function with batches of messages ([Lambda with Amazon SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)).
- Teams that prefer to pay only when code runs, billed per request and per GB-second of execution time ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).

## When not to use

- Long jobs. A single invocation is limited to 30 minutes ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)).
- Very large payloads in a synchronous call, because the request and response limit is 6 MB each ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)).
- Steady, heavy load that keeps many environments busy all day. Compare the price of each request with a right-sized fleet before you choose.
- Software that needs a specific operating system, a daemon or a kernel setting. A function runs in an environment that Lambda manages ([execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html)).

## Compared with

- **EC2 and Auto Scaling groups.** An instance is billed for every second it runs until you stop it ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)). A function is billed by requests and execution time, and Lambda adds and removes its environments as traffic changes ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)). See the EC2 versus Lambda comparison lesson for a table.
- **Fargate and ECS.** Container services keep a long-running process and are covered by their own lessons.
- **API Gateway and SQS.** They are not alternatives but companions: API Gateway invokes a function for HTTP requests, and an SQS event source mapping feeds a function from a queue ([Lambda with Amazon SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)).

## Limits and quotas

| Item | Value | Source |
|---|---|---|
| Concurrent executions | 1,000 per Region by default, can be raised | [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| Requests per second | 10 times the concurrency quota, so 10,000 at the default | [concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html) |
| Reserved concurrency | up to 900 by default, because 100 stays unreserved | [concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html) |
| Scaling rate per function | 1,000 execution environments every 10 seconds | [function scaling behavior](https://docs.aws.amazon.com/lambda/latest/dg/scaling-behavior.html) |
| Memory | 128 MB to 10,240 MB, and 1,769 MB equals one vCPU | [configure memory](https://docs.aws.amazon.com/lambda/latest/dg/configuration-memory.html) |
| Timeout | 1,800 seconds (30 minutes) | [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| Payload, synchronous | 6 MB for the request and 6 MB for the response | [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| Payload, asynchronous | 1 MB | [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| Temporary disk `/tmp` | 512 MB to 10,240 MB | [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| Zip package | 50 MB zipped, 250 MB unzipped | [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| Network interfaces per VPC | 3,000 by default, shared with other services | [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) |
| SQS event source mapping | starts at 5 concurrent batches, adds up to 300 per minute, reaches at most 1,250 | [scaling SQS event source mappings](https://docs.aws.amazon.com/lambda/latest/dg/services-sqs-scaling.html) |

A Hyperplane ENI supports up to 65,000 connections, and Lambda adds more interfaces when traffic needs them ([giving functions access to a VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)). New accounts start with lower concurrency and memory quotas that AWS raises with usage ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)).

## Cost model

- Billing has two main dimensions: the number of requests and the GB-seconds of execution time, which depend on the memory you configure ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).
- Initialization time is charged as well, so cold starts are not free ([execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html)).
- Provisioned concurrency, which keeps environments initialized, adds its own charges, while reserved concurrency has no charge ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)).
- The arm64 architecture can give better price and performance than x86_64 ([instruction set architecture](https://docs.aws.amazon.com/lambda/latest/dg/foundation-arch.html)).
- A VPC-attached function that needs the internet depends on a NAT gateway, which is charged for each hour it is available and each gigabyte it processes ([NAT gateway pricing](https://docs.aws.amazon.com/vpc/latest/userguide/nat-gateway-pricing.html)).

## Common mistakes

- **Attaching a function to a VPC without subnets and a security group.** The VPC setting is a pair: you choose the subnets and the security groups that the network interface is created for ([giving functions access to a VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)). The canvas refuses a VPC-attached function that lacks either one, and the subnets and security group must belong to the same VPC.
- **Thinking a public subnet gives the function internet.** Connecting a function to a public subnet gives it neither internet access nor a public IP address. Use private subnets that route out through a NAT gateway ([internet access for VPC functions](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html)).
- **Forgetting the path to other services.** A VPC-attached function can only reach resources in that VPC ([giving functions access to a VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)). A call to S3, DynamoDB or the internet therefore needs a NAT gateway path, or for S3 a gateway endpoint that works without an internet gateway or NAT device ([gateway endpoints for S3](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-s3.html)). The canvas names the missing hop.
- **Adding a NAT gateway for queue polling.** With an SQS event source mapping, Lambda polls the queue and invokes the function with each batch ([Lambda with Amazon SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)). Event source mappings are Lambda resources managed inside the Lambda service ([event source mappings](https://docs.aws.amazon.com/lambda/latest/dg/invocation-eventsourcemapping.html)). The playground therefore accepts this connection without a NAT gateway or endpoint, as an assumption, because the docs do not state where the pollers run. Calls that your own code makes, such as deleting a message by API, still need a path.
- **Forgetting that dedicated-tenancy VPCs are not supported directly.** A function cannot connect to a VPC with dedicated instance tenancy, so you peer it to a default-tenancy VPC ([giving functions access to a VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)).
- **Planning only with concurrency.** Short functions hit the requests-per-second cap before the concurrency quota ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)).
- **Expecting instant scale.** One function can add 1,000 environments per 10 seconds, so a huge step in traffic is throttled while it scales ([function scaling behavior](https://docs.aws.amazon.com/lambda/latest/dg/scaling-behavior.html)).
- **Storing state in the environment.** Environments can be reused, but state might not persist between invocations ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).

## Sources

- [What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)
- [Understanding Lambda function scaling and concurrency](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)
- [Function scaling behavior](https://docs.aws.amazon.com/lambda/latest/dg/scaling-behavior.html)
- [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)
- [Giving Lambda functions access to resources in a VPC](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)
- [Enable internet access for VPC-connected functions](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-internet.html)
- [Using Lambda with Amazon SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)
- [How Lambda processes records from stream and queue-based event sources](https://docs.aws.amazon.com/lambda/latest/dg/invocation-eventsourcemapping.html)
- [Understanding the Lambda execution environment lifecycle](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtime-environment.html)
