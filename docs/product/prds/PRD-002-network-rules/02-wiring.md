# PRD-002 Network rules · 02 Wire and check

> Load this when you build or change route tables, the public or private derivation, security groups or the reachability trace. Read with ./README.md (non-goals, open questions).

Scenario: the learner adds an EC2 instance in a private subnet, asks whether it can reach the internet, and the trace answers "route table: no route to a NAT gateway or internet gateway".

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-002.4 | The playground shall associate every subnet with exactly one route table of its VPC (the main one by default), and keep the local route for the VPC CIDR undeletable (AWS lets you replace its target for middlebox routing; the playground does not model that). | rule test: new subnet shows the main table; deleting the local route refused | skeleton | docs.aws.amazon.com/vpc/latest/userguide/VPC_Route_Tables.html |
| REQ-002.5 | The playground shall show a subnet as public when its route table holds any route to an internet gateway, and as private otherwise. | rule test: add 0.0.0.0/0 → IGW, label turns public; a narrower IGW route also makes it public; remove all, private | skeleton | docs.aws.amazon.com/vpc/latest/userguide/VPC_Internet_Gateway.html |
| REQ-002.7 | The playground shall let traffic flow between two components only when a security group of the source allows it outbound and a security group of the destination allows it inbound (by CIDR or source security group), treating return traffic as allowed because security groups are stateful. | rule test: no inbound rule blocks; source egress removed blocks; 443 from the ALB's SG plus default egress allows | skeleton | docs.aws.amazon.com/vpc/latest/userguide/vpc-security-groups.html |
| REQ-002.10 | When the learner asks whether node A can reach node B, the playground shall trace the path hop by hop (source security group, route table, gateway or endpoint, destination security group) and name the hop that blocks it. | rule test: private EC2 → internet without NAT names "route table: no route to a NAT or internet gateway" | skeleton | narration |
