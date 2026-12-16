---
id: elasticache
title: Amazon ElastiCache
kind: component
scope: vpc
summary: A managed in-memory cache (Valkey, Redis OSS or Memcached) that lives in your VPC and takes load off a slower database.
related: [vpc, subnet, az, security-group, ec2, rds, dynamodb, compare-rds-dynamodb]
---
## What it is

Amazon ElastiCache is a managed in-memory data store used as a cache, so repeated reads are answered from RAM instead of hitting a slower database ([What is ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.html)). It works with the Valkey, Redis OSS and Memcached engines ([What is ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.html)). You can run it in two formats: a serverless cache that you create by giving it a name, or a node-based cluster where you choose the node type, the node count and the {{AZ}} placement ([What is ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.html)). The playground models the node-based cluster inside a {{VPC}}.

## How it works

**Placement.** A node-based cluster in a VPC is created through a {{subnet group}}: a collection of subnets (typically private) that ElastiCache uses to choose a subnet and IP addresses for your nodes ([subnets and subnet groups](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SubnetGroups.html)). ElastiCache provides a default IPv4 subnet group, or you can create your own ([subnets and subnet groups](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SubnetGroups.html)).

**Reaching it.** A node-based cluster in a VPC is meant to be reached from an {{EC2}} instance in the same VPC, or from another VPC through VPC peering ([accessing ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/accessing-elasticache.html)). The cluster has no public IP address and so cannot be reached from outside the VPC ([accessing ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/accessing-elasticache.html)). Clients still need a {{security group}} rule for the cache port, and the default port is 6379 for Valkey and Redis OSS and 11211 for Memcached ([accessing ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/accessing-elasticache.html)).

**Failover.** For Valkey and Redis OSS, enabling {{Multi-AZ}} spreads replicas across AZs and promotes the replica with the least replication lag if the primary fails ([Multi-AZ with Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html)). Writes usually resume within a few seconds, and ElastiCache propagates the DNS name of the promoted replica so applications using the primary endpoint need no change ([Multi-AZ with Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html)).

**Worked example (cache-aside).** A product page needs data that lives in an RDS database. The web server first asks the cache for the key. On a hit it returns the value straight from memory. On a miss it queries the database, writes the result into the cache, and returns it. Later requests for the same product skip the database. The cache can be emptied or lost without losing data, because the database stays the source of truth.

## When to use

- A small set of rows is read far more often than it changes (product pages, session data, leaderboards), and you want to shield the database from that repeated load.
- You need to share state between several app servers, such as web sessions, and a plain in-process cache would not be shared.
- Traffic is spiky or hard to forecast: AWS recommends serverless for most new workloads, and it scales automatically ([serverless or node-based](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html)).
- Your traffic is predictable and busy enough to keep nodes well used, which is where a node-based cluster tends to cost less than serverless ([serverless or node-based](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html)).

## When not to use

- The data must survive on its own. Without replicas, a failed primary comes back empty and the data is lost unless you restore from a snapshot ([Multi-AZ with Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html)). Keep a durable database behind the cache.
- Every request reads a different key, so almost nothing is ever answered from memory and the cache mostly adds an extra hop.
- You need relational queries, joins or transactions across tables. Use a relational database such as RDS for that.

## Compared with

- **RDS**: RDS is the durable relational store, and ElastiCache sits in front of it to answer repeated reads faster. They are usually used together, not as alternatives.
- **DynamoDB**: DynamoDB is a durable key-value database with its own regional endpoint, while ElastiCache is a volatile in-VPC cache. DynamoDB has a separate caching option, DAX, that speeds up reads by up to 10 times ([What is DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)).
- **Memcached vs Valkey or Redis OSS**: Memcached is multi-threaded and simple but has no replication, no automatic failover and no sorted sets, whereas Valkey and Redis OSS offer replication and richer data types ([comparing engines](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SelectEngine.html)).

## Limits and quotas

| Item | Value | Source |
| --- | --- | --- |
| Subnet groups per Region | 300 by default, adjustable | [ElastiCache quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html) |
| Subnets per subnet group | 20 by default, adjustable | [ElastiCache quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html) |
| Nodes per Region | 300 by default, adjustable | [ElastiCache quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html) |
| Nodes per Memcached cluster | 60 by default | [ElastiCache quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html) |
| Nodes per Valkey or Redis OSS cluster (cluster mode enabled) | 90 by default | [ElastiCache quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html) |
| Nodes per shard | 6, with one read/write primary and the rest read-only replicas | [ElastiCache quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html) |
| Serverless caches per Region | 40 by default | [ElastiCache quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html) |
| Memory reserved on each node | 25 percent by default, so usable data memory is lower than the node size | [serverless or node-based](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html) |
| Multi-AZ | Needs at least one replica in a different AZ from the primary | [Multi-AZ with Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html) |
| Replication | Asynchronous, so a small amount of data can be lost when a primary fails over | [Multi-AZ with Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html) |

## Cost model

ElastiCache has two billing shapes ([serverless or node-based](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html)):

- **Node-based**: you pay for node-hours ([ElastiCache pricing](https://aws.amazon.com/elasticache/pricing/)), whether or not the capacity is used, so a bigger node type or more replicas raises the bill.
- **Serverless**: you pay for data stored (GB-hours) and for requests (ECPUs).
- **Purchase options**: node-based clusters can use reserved nodes, which give up to 55 percent off node pricing for a stable node count ([serverless or node-based](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html)).
- **Data transfer**: node-based clusters pay standard data transfer rates when clients and nodes sit in different AZs.

Which shape is cheaper depends on how full your nodes would be on average, not on a fixed rule ([serverless or node-based](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html)). Engine choice also changes the price, since Valkey is priced lower than Redis OSS and Memcached on both shapes ([serverless or node-based](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html)).

## Common mistakes

- **Placing the cache outside a VPC, or without a subnet group.** If you create a node-based cluster in an Amazon VPC you must use a subnet group, and the canvas refuses an ElastiCache cluster that is not tied to one VPC through a subnet group ([subnets and subnet groups](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SubnetGroups.html)). ElastiCache needs the subnet group because that is how it picks the subnets and IP addresses for the nodes. A serverless cache takes a list of subnets directly instead of a subnet group resource ([subnets and subnet groups](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SubnetGroups.html)), and a serverless cache on Valkey 9.0 or later can also expose a public endpoint with IAM authentication and TLS ([What is ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.html)). The playground teaches the node-based, in-VPC shape, which is why it asks for a subnet group.
- **Expecting to connect from the internet.** A node-based cluster has no public IP address, so a laptop outside the VPC cannot connect to it ([accessing ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/accessing-elasticache.html)). Port forwarding through a NAT instance exists, but AWS limits that approach to testing and development and suggests a VPN for production ([accessing ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/accessing-elasticache.html)).
- **Opening the cache port to everyone in a shared security group.** Allowing 0.0.0.0/0 on the default security group does not expose the cluster itself, but the same group on other instances with public IP addresses might expose something else, so use a security group dedicated to ElastiCache ([accessing ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/accessing-elasticache.html)).
- **Calling one node "highly available".** Multi-AZ works only on Valkey or Redis OSS clusters with more than one node in each shard ([Multi-AZ with Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html)), and Memcached has no replication at all ([comparing engines](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SelectEngine.html)).
- **Treating the cache as the only copy of the data.** Failover is asynchronous, so a little data can be lost, and a cluster with no replicas starts empty after a primary failure ([Multi-AZ with Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html)). Always be able to rebuild the cache from the database.

## Sources

- [What is Amazon ElastiCache](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.html)
- [Subnets and subnet groups](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SubnetGroups.html)
- [Accessing your ElastiCache cluster or replication group](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/accessing-elasticache.html)
- [Minimizing downtime with Multi-AZ for Valkey and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/AutoFailover.html)
- [Choosing between serverless and node-based clusters](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.deployment.html)
- [Comparing Valkey, Memcached and Redis OSS](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/SelectEngine.html)
- [ElastiCache endpoints and quotas](https://docs.aws.amazon.com/general/latest/gr/elasticache-service.html)
