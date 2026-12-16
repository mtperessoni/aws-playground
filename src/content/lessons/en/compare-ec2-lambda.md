---
id: compare-ec2-lambda
title: EC2 or Lambda
kind: comparison
scope: global
summary: Compare running your own servers on EC2 with running functions on Lambda, by placement, scaling, run time, network access and billing.
related: [ec2, auto-scaling-group, lambda, vpc-endpoint, nat-gateway, sqs]
---
## Summary

EC2 gives you a virtual server that runs until you stop it, and you decide the image, the size and the number of copies ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)). Lambda gives you a function that runs when an event arrives, and AWS manages the servers and adds capacity for you ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)). Pick EC2 for long-running, steady or highly customised work ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)). Pick Lambda for short, event-driven and spiky work. Many designs use both: an Auto Scaling group for the steady core and functions for glue around queues and APIs.

## Decision table

| Criterion | [EC2 instance](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html) | [Lambda function](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html) |
|---|---|---|
| Where it sits | In a subnet, so in one Availability Zone ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)) | In the Region by default, and optionally attached to a VPC through subnets and security groups ([Lambda VPC access](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)) |
| Size | Pick an instance type, for example a `t3.micro` has 2 vCPUs and 1 GiB ([instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)) | Pick memory from 128 MB to 10,240 MB, and CPU grows with it ([Lambda memory](https://docs.aws.amazon.com/lambda/latest/dg/configuration-memory.html)) |
| Run time | Runs until you stop or terminate it ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)) | Each invocation is limited to 30 minutes ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)) |
| Scaling | You add instances, or an Auto Scaling group does it from a launch template ([Auto Scaling benefits](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)) | Lambda adds up to 1,000 execution environments every 10 seconds per function ([function scaling](https://docs.aws.amazon.com/lambda/latest/dg/scaling-behavior.html)) |
| Capacity ceiling | Set by your vCPU quota per Region ([EC2 quotas](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-resource-limits.html)) | 1,000 concurrent executions per Region by default ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)) |
| Billing | Per second while running, one-minute minimum ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)) | Per request and per GB-second of execution time ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)) |
| Idle cost | A running instance is billed even if it sits idle ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)) | Pay only for the resources used, with no upfront commitment ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)) |
| Outbound access from a private network | A private subnet needs a NAT device for the internet ([Subnets for your VPC](https://docs.aws.amazon.com/vpc/latest/userguide/configure-subnets.html)) | A VPC-attached function can only reach that VPC unless the VPC gives it a way out ([Lambda VPC access](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html)) |
| State | Instance store data is erased on stop, EBS volumes persist ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)) | Environments are reused but state might not persist ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)) |
| Operations | You choose the image and keep the operating system up to date ([AMIs](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/AMIs.html)) | Lambda handles server maintenance, capacity and patching ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)) |

## Choose X when

### EC2 instance

- A single job or process runs for more than 30 minutes, which is the Lambda limit per invocation ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)).
- The load is steady, so the instance stays busy and per-second billing is predictable ([instance lifecycle](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)).
- You need to pick the operating system image or run software that expects a normal server ([AMIs](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/AMIs.html)).
- You need more network bandwidth per worker than a Lambda environment gives, which is 625 Mbps ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)), while an `m5.large` bursts up to 10.0 Gbps ([instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)).
- You can commit to usage and want lower prices through Savings Plans or Reserved Instances ([billing and purchasing options](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instance-purchasing-options.html)).

### Lambda function

- The work is triggered by events, such as a queue message or an HTTP request, and each run is short ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).
- Traffic is spiky or unpredictable and you do not want to size a fleet, because Lambda creates and removes environments for you ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).
- You want to consume an SQS queue without running pollers, using an event source mapping where Lambda polls the queue for you ([Lambda with Amazon SQS](https://docs.aws.amazon.com/lambda/latest/dg/with-sqs.html)).
- You want the lowest operations effort, with no patching or capacity planning ([What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)).
- Mind the ceiling: at the default quota Lambda cannot exceed 10,000 requests per second ([concurrency and scaling](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)).

## Sources

- [What is AWS Lambda](https://docs.aws.amazon.com/lambda/latest/dg/welcome.html)
- [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)
- [Understanding Lambda function scaling and concurrency](https://docs.aws.amazon.com/lambda/latest/dg/lambda-concurrency.html)
- [Amazon EC2 instance state changes](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-instance-lifecycle.html)
- [General purpose instance types](https://docs.aws.amazon.com/ec2/latest/instancetypes/gp.html)
- [Amazon EC2 billing and purchasing options](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instance-purchasing-options.html)
- [Auto Scaling benefits for application architecture](https://docs.aws.amazon.com/autoscaling/ec2/userguide/auto-scaling-benefits.html)
