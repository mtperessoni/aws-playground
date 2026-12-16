---
id: rds
title: Amazon RDS
kind: component
scope: vpc
summary: A managed relational database that runs inside your VPC, with optional Multi-AZ failover and connection limits set by instance memory.
related: [vpc, subnet, az, security-group, ec2, elasticache, dynamodb, compare-rds-dynamodb]
---
## What it is

Amazon RDS runs a relational database engine (MySQL, MariaDB, PostgreSQL, Oracle, SQL Server and others, see the [engine list](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html)) for you, so you work with tables and SQL while AWS operates the server. In this playground it is a {{VPC}} resident: a {{DB instance}} sits in a {{subnet}} chosen from its {{DB subnet group}}, and it uses the {{AZ}} that holds that subnet ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)).

## How it works

**Placement.** You create a DB subnet group, which is a list of subnets from one VPC. When you launch a DB instance, RDS picks one subnet and one IP address from that group, and gives the instance a network interface there ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)). Clients should connect with the instance's DNS name, because the underlying IP address changes during a failover ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)).

**{{Multi-AZ}}.** With a Multi-AZ DB instance deployment, RDS keeps a standby copy in a different AZ and replicates to it synchronously, so a failure of the primary or of its AZ can be survived ([Multi-AZ DB instance deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)). The standby is for failover, and you cannot use it to serve read traffic ([Multi-AZ DB instance deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)). Because writes are copied before they are acknowledged, commit latency can rise compared with a single-AZ instance ([Multi-AZ DB instance deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)).

**Connections.** Every client connection uses memory on the server, so the number of simultaneous connections is capped by a parameter whose default is derived from the instance class memory ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)). This is the number the load simulation checks: send more concurrent clients than the cap and the extra ones are refused.

**Worked example.** A shop runs two web servers, one in each of two private subnets in different AZs. Both talk to one MySQL DB instance on the small db.t3.micro class (1 GiB of memory, per the [class specs](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.DBInstanceClass.Summary.html)) with Multi-AZ switched on. The DB subnet group holds the two private subnets, so the primary lands in one AZ and RDS places the standby in the other. If the primary's AZ fails, RDS promotes the standby and the same DNS name now points at it. Meanwhile each web server can open only a few dozen connections, because a db.t3.micro MySQL instance allows roughly 60 in total ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)).

## When to use

- Your data is relational: tables, joins, transactions and a schema you want the database to enforce.
- You already have an application written for MySQL, PostgreSQL, MariaDB, Oracle or SQL Server and want the same engine without running the server yourself ([supported engines](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html)).
- You want a standby in another AZ with automatic failover, and you can accept the extra commit latency ([Multi-AZ](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)).

## When not to use

- Your access pattern is simple key lookups at very large scale with unpredictable traffic. A key-value store such as DynamoDB scales without connection limits to manage ([DynamoDB quotas](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/ServiceQuotas.html)).
- You expect thousands of short-lived clients (for example many Lambda functions) opening their own connections. Each connection costs memory, and AWS recommends RDS Proxy for apps that open and close connections often ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)).
- You need to read from the standby. A Multi-AZ DB instance standby does not serve reads, so use a read replica or a Multi-AZ DB cluster instead ([Multi-AZ DB instance deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)).

## Compared with

- **DynamoDB**: DynamoDB is regional, serverless and key-based, while RDS is a VPC-bound relational server you size yourself. See the lesson "RDS vs DynamoDB".
- **ElastiCache**: a cache sits in front of a database to absorb repeated reads. It does not replace the system of record. See the ElastiCache lesson.
- **A database on EC2**: you can install an engine yourself, but then you own patching, backups and failover. RDS offers a Multi-AZ standby with automatic failover as a built-in option ([Multi-AZ](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)).

## Limits and quotas

The playground's simulation uses these figures, so the lesson and the simulation agree.

| Item | Value | Source |
| --- | --- | --- |
| MySQL `max_connections` default | `DBInstanceClassMemory/12582880`, and RDS sets the limit to 16,000 if the result is higher | [connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections) |
| MariaDB 10.5 and higher default | `LEAST(DBInstanceClassMemory/25165760, 12000)`; MariaDB 10.4 uses `DBInstanceClassMemory/12582880` | [connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections) |
| PostgreSQL `max_connections` default | `LEAST(DBInstanceClassMemory/9531392, 5000)` | [connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections) |
| SQL Server user connections | Default 0, which means unlimited | [connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections) |
| What `DBInstanceClassMemory` is | Bytes, and smaller than the GiB figure of the class because RDS reserves memory for the OS and its own processes | [connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections) |
| Example: db.t3.micro, MySQL | About 60 connections by default | [connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections) |
| Example: 8 GiB class (db.m7g.large), MySQL | About 630 connections, against 683 if the full 8 GiB were used | [connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections) |
| Instance class memory | db.t3.micro 1 GiB, db.t3.small 2 GiB, db.t3.medium 4 GiB, db.t3.large 8 GiB, db.m5.large 8 GiB | [instance class specs](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.DBInstanceClass.Summary.html) |
| DB subnet group | Needs subnets in at least two AZs of the Region | [RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html) |
| Subnets per DB subnet group | 20, not adjustable | [RDS quotas](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html) |
| DB instances per Region | 40 in most Regions, adjustable | [RDS quotas](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html) |
| Read replicas per primary | 15 by default | [RDS quotas](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html) |
| Multi-AZ standby | In a different AZ from the primary | [Multi-AZ](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html) |
| Public access | Every subnet of the DB subnet group must be public, with an internet gateway | [RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html) |

You can lower the connection cap through the parameter group, and setting it too high can leave the instance in the incompatible-parameters status because connections consume memory ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)).

## Cost model

RDS bills along several dimensions, not one price ([DB instance billing](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)):

- DB instance hours, set by the instance class, for example db.t3.small or db.m5.large ([DB instance billing](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)).
- Provisioned storage, billed by the GiB-month, and Provisioned IOPS, billed by the IOPS-month, for the storage types that use them ([RDS billing](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)).
- Backup storage, billed by the GiB-month, covering automated backups and manual snapshots ([RDS billing](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)).
- Data transfer, billed by the GB, in and out to the internet and other Regions ([RDS billing](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)).
- Purchase option: On-Demand pays for the hours you use, while Reserved instances commit to a one-year or three-year term for a discount.

A Multi-AZ deployment keeps a second, synchronous copy running, so size it into your estimate ([Multi-AZ](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)). Larger classes cost more per hour but also raise the connection cap, because the cap follows memory ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)).

## Common mistakes

- **A DB subnet group with subnets in one AZ.** The canvas refuses it because each DB subnet group should cover at least two AZs, which is what lets RDS build a standby in another AZ when needed ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)). The advice applies even to single-AZ instances, in case you convert them to Multi-AZ later ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)).
- **Placing the Multi-AZ standby in the primary's AZ.** A standby next to the primary protects against an instance failure but not an AZ outage, so RDS provisions it in a different AZ ([Multi-AZ](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)). The canvas refuses a standby in the primary's AZ for that reason.
- **Making the database publicly accessible with a private subnet in its group.** A publicly accessible instance needs every subnet in its DB subnet group to be public, and mixing public and private subnets is discouraged ([RDS in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)). Public access also needs an internet gateway on those subnets ([troubleshooting connections](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Troubleshooting.html)).
- **Exposing a database to the internet when you did not need to.** A public endpoint gives a public IP address to your data store, and only the security group stands between it and the internet ([hiding a DB instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html#USER_VPC.Hiding)). The usual pattern keeps the database private and lets only the web tier reach it ([hiding a DB instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html#USER_VPC.Hiding)), which is why the canvas warns when you turn public access on.
- **Forgetting the security group.** By default a DB instance allows no access, so you must add an inbound rule from the clients that need it ([troubleshooting connections](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Troubleshooting.html)).
- **Sending more clients than the connection cap.** Each connection uses memory, and a small class allows few of them ([connection limits](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html#RDS_Limits.MaxConnections)). Pool connections, add RDS Proxy, or move to a larger class.

## Sources

- [Quotas and constraints for Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Limits.html)
- [Working with a DB instance in a VPC](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_VPC.WorkingWithRDSInstanceinaVPC.html)
- [Multi-AZ DB instance deployments](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html)
- [Hardware specifications for DB instance classes](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.DBInstanceClass.Summary.html)
- [DB instance billing for Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/User_DBInstanceBilling.html)
- [Troubleshooting for Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/CHAP_Troubleshooting.html)
