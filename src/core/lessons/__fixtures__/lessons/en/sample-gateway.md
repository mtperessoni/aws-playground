---
id: sample-gateway
title: Sample gateway
kind: component
scope: subnet
summary: A fixture lesson used by the loader tests.
related: [sample-peering]
---
## What it is
A **sample** gateway lets a {{CIDR}} block reach `10.0.0.0/16` through [the VPC guide](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html).
## How it works
1. The first step.
2. The second step, with a nested list:
   - nested one
   - nested two
### A sub-heading
Text with a [lesson link](lesson:sample-peering#how-it-works) and an *emphasised* word.
## When to use
- Use it for tests.
## When not to use
Skip it in production.
## Compared with
| Option | Strength | Weakness |
| --- | --- | --- |
| A | fast | pricey |
| B | cheap | slow |
## Limits and quotas
The quota is 5 per Region, see [the quotas page](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html).
## Cost model
It costs nothing here.
## Common mistakes
```text
## not a heading inside a fence
```
Do not do this.
## Sources
- [Amazon VPC quotas](https://docs.aws.amazon.com/vpc/latest/userguide/amazon-vpc-limits.html)
