# TRD-005 · Service lessons: sources and discrepancies

> Load this when you check or update the 14 component lessons and 5 comparison lessons for the service and clients modules.

status: draft · reviewed: 2026-12-16 · files: `src/content/lessons/en/` (ec2, auto-scaling-group, alb, nlb, lambda, rds, elasticache, dynamodb, s3, sqs, api-gateway, cloudfront, route53, clients, compare-alb-nlb-api-gateway, compare-rds-dynamodb, compare-ec2-lambda, compare-sqs-direct-call, compare-cloudfront-origin)

## Sources

Every number and behavioural claim links to a `docs.aws.amazon.com` page that was fetched on 2026-12-16; pricing dimensions may also link an `aws.amazon.com/.../pricing` page. No dollar amounts appear. Component lessons use the nine headings of the engineering guide section 6; comparison lessons use Summary, Decision table, Choose X when, Sources. `scope` is `subnet` (ec2), `vpc` (auto-scaling-group, alb, nlb, rds, elasticache), `region` (lambda, dynamodb, s3, sqs, api-gateway) and `global` (cloudfront, route53, clients and every comparison).

## Discrepancies between the PRDs and the live docs (lessons follow the docs)

| PRD row | PRD says | Docs say | Page |
|---|---|---|---|
| REQ-004.19 | MySQL `max_connections` capped at 12,000 | MySQL cap is 16,000 (`DBInstanceClassMemory/12582880`); 12,000 belongs to MariaDB 10.5+ (`/25165760`); PostgreSQL `LEAST(/9531392, 5000)` matches. A db.t3.micro MySQL gets about 60 because RDS reserves memory: use the reduced `DBInstanceClassMemory`, not 1 GiB | AmazonRDS/latest/UserGuide/CHAP_Limits.html |
| REQ-003.7 | ElastiCache only through a subnet group | True for node-based clusters; serverless caches take a subnet list, and serverless on Valkey 9.0+ can have a public endpoint | AmazonElastiCache/latest/dg/SubnetGroups.html |
| REQ-003.6 | DB subnet group covers two AZs | A subnet group in a Local Zone can have one subnet; the rule holds for Regional AZs | AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html |
| REQ-003.17 | Every load balancer subnet needs 8 free IPs | ALB: at least /27 and 8 free. NLB: 8 free only for internet-facing; internal NLB only when AWS picks the address | elasticloadbalancing/latest/network/availability-zones.html |
| REQ-004.5 | 29 s API Gateway timeout, cited at `limits.html` | 29 s is on `api-gateway-execution-service-limits-table.html`, for REST APIs, and can be raised for Regional and private APIs; HTTP APIs max 30 s, not adjustable. ALB idle timeout (60 s) is an inactivity timer, not a request deadline | apigateway/.../api-gateway-execution-service-limits-table.html, http-api-quotas.html |
| REQ-004.17 | 10,000 req/s, burst 5,000 | Correct for most Regions; about 13 newer Regions have 2,500 and 1,250 | apigateway/latest/developerguide/limits.html |
| REQ-003.20 | API Gateway to SQS, DynamoDB PutItem, S3 PutObject | SQS SendMessage is an HTTP API subtype; DynamoDB and S3 are documented only for REST APIs (S3 PutObject only partly confirmed) | apigateway/.../http-api-develop-integrations-aws-services-reference.html |
| REQ-003.11 | NLB target may be an ALB | Same VPC and account, one ALB per target group, TCP listener, each ALB lowers the per-zone target quota by 50 | elasticloadbalancing/latest/network/application-load-balancer-target.html |
| REQ-003.16 | S3 to SQS accepted | Queue must be in the bucket's Region; FIFO queues are not supported (refuse S3 to FIFO) | AmazonS3/.../notification-how-to-event-types-and-destinations.html |
| REQ-003.15 | Alias target list | The docs list more targets (Classic Load Balancers, Global Accelerator, App Runner, Elastic Beanstalk, OpenSearch, AppSync); the alias must match the target's record type; alias to CloudFront needs the name as an alternate domain name | Route53/.../resource-record-sets-choosing-alias-non-alias.html |
| REQ-003.14 | VPC origins need an internet gateway | Matches, plus: private subnet with a free IPv4 address, NLB needs a security group, Gateway Load Balancers not allowed, only some Regions | AmazonCloudFront/.../private-content-vpc-origins.html |
| (brief) | Lambda timeout 15 min | 1,800 s (30 min); any simulation constant of 900 s is stale | lambda/latest/dg/gettingstarted-limits.html |
| REQ-004.6 | 1,000 environments per 10 s per function | Stated twice that way; a later example on the same page says 500 per 10 s or 5,000 req/s, an internal contradiction in the docs. Lessons use 1,000 | lambda/latest/dg/lambda-concurrency.html |
| REQ-004.7 | Alarm evaluation delay | No fetched page gives the data-point count; lessons say only that target tracking manages the alarms and EC2 metrics arrive every 5 minutes (1 minute with detailed monitoring). Warmup default is unset (falls back to the default cooldown), health check grace is 300 s in the console and 0 s in CLI/SDK | autoscaling/ec2/userguide/as-scaling-target-tracking.html |
| REQ-004.18 | 3,000 read / 1,000 write units per partition | Matches | amazondynamodb/.../bp-partition-key-design.html |
| REQ-004.20 | t3.micro standard baseline 10 percent per vCPU | Matches (10 percent, 12 credits per hour, 288 maximum) | AWSEC2/UserGuide/burstable-credits-baseline-concepts.html |

Other facts the simulation can reuse that PRD-004 does not list: S3 3,500 write and 11,000 read requests per second per prefix; SQS 1 MiB messages, 4-day default retention, 30 s default visibility timeout, about 120,000 in-flight messages for standard queues, Lambda SQS mapping scaling from 5 concurrent batches by 300 per minute up to 1,250.

## Claims not fully verified (confirmed = quoted from a fetched page; probable = inferred)

- Lambda SQS event source mapping pollers run outside the learner's VPC (REQ-003.13 exemption): no docs page says it. Lessons state it as the playground's modelling assumption (probable).
- ASG subnets must belong to one VPC: inferred from "you choose the VPC and subnets" and `VPCZoneIdentifier`; no page says mixing is refused (probable).
- ALB internet-facing in private subnets warning: inferred from the private-subnet definition (probable).
- SQS message-size and data-transfer pricing dimensions are marked "(unverified)" in `sqs.md`; the SQS pricing page returned only a title.
- RDS alias impossibility: the English docs list alias targets and RDS is absent, but no page states "no alias to RDS" outright.
- T3 network bandwidth figures were not stated in the lessons beyond what the page showed.
- EC2 pricing dimension statements link the pricing page, not a docs page.

## Glossary terms used (`{{term}}` markers, for `src/content/glossary/en.json`)

AMI, AZ, Adaptive capacity, Auto Scaling group, CDN, CIDR, CNAME, CloudWatch, DB instance, DB subnet group, DNS, EC2, ENI, Elastic IP address, LCU, Multi-AZ, NAT gateway, RCU, Region, Short polling, Storage classes, TTL, Throttling, VPC, VPC link, VPC origin, WCU, alias record, bucket, bucket policy, cache hit ratio, cross-zone load balancing, dead-letter queue, distribution, edge location, event notification, event source mapping, fail open, gateway endpoint, health check, hosted zone, hot partition, idle timeout, internet gateway, invalidation, listener, long polling, objects, on-demand mode, origin, partition key, provisioned mode, record, regional edge cache, routing policy, security group, subnet, subnet group, target group, vCPU, visibility timeout, zone apex.

Spelling variants to normalise in the glossary: "subnet group" (ElastiCache) versus "DB subnet group" (RDS), "Region" capitalised, and sentence-case entries such as "Throttling" and "Storage classes".

## Open questions

1. Lesson cross-references are plain text ("the lesson EC2 vs Lambda") because the content format defines no link syntax; a `{{lesson:id}}` marker could be added later.
2. Comparison lessons use `scope: global` because no single scope applies; the lessons feature may skip the "where it sits" diagram for `kind: comparison`.
