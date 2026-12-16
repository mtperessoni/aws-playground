---
id: dynamodb
title: Amazon DynamoDB
kind: component
scope: region
summary: A serverless key-value and document database that lives in a Region, not in your VPC, and is limited per partition rather than per server.
related: [region, vpc, vpc-endpoint, lambda, rds, elasticache, compare-rds-dynamodb]
---
## What it is

Amazon DynamoDB is a serverless, fully managed NoSQL database that aims for single-digit millisecond responses at any scale ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)). It stores data as tables of items, and each item is a set of attributes ([core components](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html)). By default DynamoDB replicates your data across three {{AZ}} of the Region it lives in ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).

It is a regional service. A table belongs to a Region, not to a {{VPC}} or a subnet, so on the canvas you drop it in the Region area and reach it from your VPC through its endpoint ([gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)).

## How it works

**Keys and partitions.** Every table has a primary key: either a {{partition key}} alone, or a partition key plus a sort key ([core components](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html)). DynamoDB feeds the partition key value into an internal hash function, and the result decides which partition stores the item ([core components](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html)). Items with the same partition key are stored together, sorted by the sort key ([core components](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html)).

**Capacity.** Reads and writes are measured in units. One read unit is one strongly consistent read per second, or two eventually consistent reads per second, of an item up to 4 KB, and one write unit is one write per second of an item up to 1 KB ([quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)). Transactional reads and writes cost two units each ([quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)). With {{on-demand mode}} you pay per request and need no capacity planning, while in {{provisioned mode}} you state the reads and writes per second you want and pay for that hourly capacity ([capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)). The units are called {{RCU}} and {{WCU}} in provisioned mode, and read and write request units in on-demand mode ([quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)).

**Per-partition ceiling.** However much table capacity you have, every partition is designed to deliver at most 3,000 read units and 1,000 write units per second ([partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)). If one key draws far more traffic than the rest, its partition becomes a {{hot partition}} and requests above the ceiling are throttled ([burst and adaptive capacity](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/burst-adaptive-capacity.html)). {{Adaptive capacity}} helps by giving busy partitions more throughput, within the table's total capacity and the partition maximum ([burst and adaptive capacity](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/burst-adaptive-capacity.html)). It is turned on for every table at no extra cost ([burst and adaptive capacity](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/burst-adaptive-capacity.html)).

**Worked example.** A game writes all player actions under the single partition key `leaderboard`, with small items of 1 KB or less ([write unit size](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)). All writes land on one partition, so a burst of 1,500 writes per second wants 1,500 write units there, above the 1,000 ceiling ([partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)). Roughly a third of the writes are throttled even though the table as a whole has plenty of capacity. Item size matters too: a strongly consistent read of a 20 KB item costs 5 read units, so one hot item can sustain about 600 such reads per second before it hits the partition limit ([partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)). The fix is a better key, for example `leaderboard#<player id>`, so traffic spreads over many partitions.

## When to use

- Your access pattern is "get or put by key", and you want consistent latency whether you have a hundred users or a hundred million ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- Traffic is spiky or unpredictable and you do not want to size servers: on-demand mode is the recommended default for most workloads ([capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)).
- You build serverless applications, since DynamoDB integrates with Lambda triggers and API Gateway ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- You need multi-Region, multi-active replication through global tables ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).

## When not to use

- You need ad hoc joins and rich SQL. DynamoDB has no JOIN operator, and AWS recommends denormalizing your data instead ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- Your items are large. A single item cannot exceed 400 KB, including attribute names ([quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)). Keep big files in S3 and store a pointer in DynamoDB.
- Your access patterns are not known up front. Queries are built around the primary key and secondary indexes, so a table is designed for the questions you plan to ask ([core components](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html)).

## Compared with

- **RDS**: RDS is a relational server inside your VPC that you size, with a [connection cap that depends on instance memory](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html). DynamoDB is a regional, serverless table store that [throttles at the partition level](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) rather than by connection count. See the lesson "RDS vs DynamoDB".
- **ElastiCache**: ElastiCache is a volatile in-memory cache in your VPC. DynamoDB is durable storage, and DAX is its own cache for DynamoDB reads that can improve read performance by up to 10 times ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- **S3**: S3 stores whole objects, while DynamoDB stores small items you read and write by key. The 400 KB item size limit is the boundary ([quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)).

## Limits and quotas

| Item | Value | Source |
| --- | --- | --- |
| Per-partition throughput | 3,000 read units and 1,000 write units per second | [partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html) |
| Read unit | One strongly consistent read, or two eventually consistent reads, per second for an item up to 4 KB | [quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) |
| Write unit | One write per second for an item up to 1 KB | [quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) |
| Item size | 400 KB maximum | [quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) |
| Partition key value | 1 to 2,048 bytes | [quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) |
| Sort key value | 1 to 1,024 bytes | [quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) |
| Throughput per table (default) | 40,000 read and 40,000 write units, in both modes; adjustable | [service quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html) |
| Throughput per account (provisioned mode) | 80,000 read and 80,000 write capacity units by default | [service quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html) |
| New on-demand table | Sustains up to 4,000 writes and 12,000 reads per second, then instantly up to double its previous peak | [on-demand mode](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html) |
| Burst capacity | Up to 300 seconds of unused capacity is kept for spikes | [burst and adaptive capacity](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/burst-adaptive-capacity.html) |
| Tables per Region | 2,500 by default | [service quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html) |
| Secondary indexes per table | 20 global (default) and 5 local | [service quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html) |
| Query or Scan result | 1 MB per call | [quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) |
| Switching to on-demand | Up to four times in a rolling 24-hour window | [quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html) |
| Table size | No practical limit | [service quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html) |

## Cost model

DynamoDB charges for reading, writing and storing data, plus any optional features you turn on ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)). The main choice is the capacity mode:

- **On-demand**: pay per read request unit and write request unit, and nothing when there is no traffic ([on-demand mode](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html)).
- **Provisioned**: pay for the hourly read and write capacity you provision, whether or not you use all of it ([capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)). Steady workloads with predictable growth are the best fit for it ([capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)).
- **Storage**: billed for the data you keep, and an always-free tier includes 25 GB ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- **Network path**: a gateway VPC endpoint adds no charge ([gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)), but an interface endpoint costs extra ([gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)).

A poorly spread partition key can make you pay for capacity you cannot use, because the hot partition throttles while the rest sits idle ([burst and adaptive capacity](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/burst-adaptive-capacity.html)).

## Common mistakes

- **Dropping DynamoDB inside a VPC or subnet.** The canvas refuses it because DynamoDB is a regional service: you reach it from a VPC through a gateway or interface endpoint, instead of placing the table in the VPC ([gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)). Put it in the Region area.
- **Forgetting the network path from a private subnet.** A private instance with no route to DynamoDB cannot call it. A gateway endpoint lets a VPC reach DynamoDB without an internet gateway or NAT device and with no additional cost ([gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)). Without one, the traffic has to leave through a NAT device or an internet gateway to reach the public endpoint.
- **Expecting a gateway endpoint to work from everywhere.** It exists only in the Region where you created it, and it does not serve on-premises networks, VPN, peering or transit gateway traffic ([gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)). Use an interface endpoint for those cases.
- **Using one partition key for everything.** One value sends all traffic to one partition, which can serve at most 1,000 write units per second ([partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)). Choose a key with many distinct values, so the load spreads.
- **Treating on-demand as unlimited.** On-demand tables still have a default table-level cap of 40,000 read and write units, and a table that more than doubles its previous peak within 30 minutes can be throttled ([on-demand mode](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html)).
- **Storing big blobs in items.** Items stop at 400 KB, and larger items also use more read and write units ([quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)).

## Sources

- [What is Amazon DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)
- [DynamoDB core components](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.CoreComponents.html)
- [Best practices for partition keys](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)
- [DynamoDB burst and adaptive capacity](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/burst-adaptive-capacity.html)
- [DynamoDB throughput capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)
- [DynamoDB on-demand capacity mode](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html)
- [Constraints in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)
- [Quotas in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html)
- [Gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)
