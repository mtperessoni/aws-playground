# PRD-003 Service rules · 02 Place services outside the VPC

> Load this when you build or change where regional and global services, or Lambda functions, may be placed. Read with ./README.md (non-goals, rows across steps, open questions).

| ID | Requirement (EARS) | Acceptance check | Phase | Evidence |
|---|---|---|---|---|
| REQ-003.8 | The playground shall place S3 buckets, DynamoDB tables, SQS queues and API Gateway APIs in the Region scope, never inside a VPC or subnet. | rule test: S3 dropped in a subnet refused | skeleton | docs.aws.amazon.com/AmazonS3/latest/userguide/creating-buckets-s3.html |
| REQ-003.9 | The playground shall place a Lambda function in the Region scope by default, and when the learner attaches it to a VPC, require subnets and a security group of that VPC. | rule test: VPC-attached Lambda without a subnet refused | skeleton | docs.aws.amazon.com/lambda/latest/dg/configuration-vpc.html |
| REQ-003.10 | The playground shall place CloudFront distributions and Route 53 hosted zones in the global scope, outside every Region. | rule test: CloudFront in a Region refused | skeleton | docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html |
