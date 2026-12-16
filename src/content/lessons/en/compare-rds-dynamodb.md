---
id: compare-rds-dynamodb
title: RDS vs DynamoDB
kind: comparison
scope: global
summary: Choose between a relational database you size inside your VPC and a serverless key-value table that lives in the Region.
related: [rds, dynamodb, elasticache, vpc, vpc-endpoint]
---
## Summary

Both store application data durably, but they are built for different shapes of problem. Amazon RDS runs a relational engine such as MySQL or PostgreSQL on an instance in your VPC ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)). DynamoDB is a serverless NoSQL database with no servers to size, reached through a regional endpoint ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)). Pick RDS when you need relational queries and an existing SQL application, and DynamoDB when your access is by key and you want scaling without capacity planning.

## Decision table

| Criterion | RDS | DynamoDB |
| --- | --- | --- |
| Data model | Relational tables, SQL, joins ([engines](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html)) | Key-value and document items, no JOIN operator ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)) |
| Where it lives | Inside your VPC, in a subnet from its DB subnet group ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)) | In the Region, reached through a gateway or interface VPC endpoint ([gateway endpoints](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)) |
| Scaling limit | Instance memory sets the connection cap, for example about 60 on a db.t3.micro MySQL ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)) | Each partition delivers up to 3,000 read units and 1,000 write units per second ([partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)) |
| Capacity planning | You pick an instance class, which also fixes memory and connections ([instance classes](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.DBInstanceClass.Summary.html)) | On-demand mode needs none and is the recommended default ([capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)) |
| High availability | Multi-AZ keeps a synchronous standby in another AZ, which cannot serve reads ([Multi-AZ](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)) | Data is replicated across three AZs by default ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)) |
| Item or row size | Set by the engine, so check its file size limits ([RDS quotas](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html)) | 400 KB per item maximum ([quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html)) |
| Billing shape | Instance hours, storage, backup storage and data transfer ([RDS billing](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)) | Per request unit in on-demand mode, or provisioned hourly capacity ([capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)) |
| Idle cost | The instance bills for its hours even when idle ([RDS billing](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)) | On-demand tables with no traffic are not charged for throughput ([on-demand mode](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/on-demand-capacity-mode.html)) |

## Choose X when

### RDS

- You need joins, multi-table transactions or ad hoc SQL, and your team or application already speaks MySQL, PostgreSQL, MariaDB, Oracle or SQL Server ([engines](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html)).
- The dataset has a clear relational schema that the database should enforce.
- Your client count is modest and predictable, so the connection cap of the chosen instance class is not a worry ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)).
- You want the database kept private in your VPC, reachable only from your own tiers ([hiding a DB instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html#USER_VPC.Hiding)).

### DynamoDB

- Access is by primary key at high volume, and latency must stay consistent as you grow ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- Traffic is spiky or hard to forecast and you want to avoid sizing instances ([capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)).
- Many short-lived clients (such as Lambda functions) would otherwise exhaust database connections, since DynamoDB has no connection cap to manage ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- You can design the partition key so load spreads, avoiding a single hot partition ([partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)).

## Sources

- [Working with a DB instance in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)
- [Quotas and constraints for Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html)
- [Multi-AZ DB instance deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)
- [DB instance billing for Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)
- [What is Amazon DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)
- [DynamoDB partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html)
- [DynamoDB throughput capacity modes](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/capacity-mode.html)
- [Gateway endpoints for DynamoDB](https://docs.aws.amazon.com/vpc/latest/privatelink/vpc-endpoints-ddb.html)
