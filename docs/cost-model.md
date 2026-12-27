# Monthly cost model

What this backend would cost on AWS, for [#10](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/10).
The decision is in [ADR-0003](decisions/ADR-0003-cheapest-practical-architecture.md).

**Result:** with the assumptions below, the current architecture, HTTP API + Lambda, costs $1.81 a month for 1 million
requests at list price. More than half of that is API Gateway. A Lambda function URL is the cheapest serverless option at every volume.
From about 3 million requests a month, the smallest always-on server costs less than HTTP API + Lambda.

**These are estimates, not a bill.** Nothing was deployed. The prices are published; the workload is assumed.

- **Region:** `us-east-1`, the one in the `aws-dev` stack.
- **Prices:** read on 2026-12-27. [cost/prices.json](../cost/prices.json) has each price, its SKU, its publication date and the URL of that exact version.
- **Currency:** US dollars, without taxes.

## Reproduce it

```sh
pnpm cost           # prints the tables below, offline, from cost/prices.json
pnpm cost:prices    # downloads the latest prices; then review the diff and update the totals in the text
```

To try another workload, change `defaults` in [cost/model.ts](../cost/model.ts); the volumes are in
[cost/report.ts](../cost/report.ts). `pnpm test` fails if this document does
not have the output of `pnpm cost`.

### Where the prices come from

The [AWS Price List bulk files](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/using-the-aws-price-list-bulk-api-fetching-price-list-files-manually.html)
are public JSON files. They worked without an AWS account or credentials. The AWS Pricing Calculator
[takes its prices from the same API](https://docs.aws.amazon.com/pricing-calculator/latest/userguide/what-is-pricing-calculator.html).

| Alternative | Why not |
|---|---|
| [AWS Pricing Calculator](https://calculator.aws/) | A web page. We found no documented public API, so an estimate cannot be repeated by a script |
| [Infracost](https://github.com/infracost/infracost) | Its README lists Terraform, Terragrunt, CloudFormation and AWS CDK, not Pulumi |

## Assumptions

None of these was measured on AWS. The duration matters most: replace it with the `REPORT` lines of a real deployment.

| Input | Value | Reason |
|---|---|---|
| Memory, processor | 256 MB, arm64 | What `infra/graphql-function.ts` defines |
| Duration | 50 ms for each request | A guess for a query without a database. The memory table shows 10 and 200 ms |
| Cold starts | 1% of requests, 500 ms each | A guess. AWS [bills this time](https://aws.amazon.com/blogs/compute/aws-lambda-standardizes-billing-for-init-phase/) since 2025-08-01 |
| Response | 2 KB with headers | A guess. The two current queries return less |
| Logs | 0.5 KB for each request, kept 7 days | A guess for the lines that Lambda writes. The application logs nothing |
| Retries | 1% more requests | A guess for clients that retry. For synchronous calls, API Gateway [returns the error to the client](https://docs.aws.amazon.com/lambda/latest/dg/invocation-retries.html) |
| Month | 730 hours | An average month |

## Results

<!-- Output of `pnpm cost`. Do not edit it by hand. -->

### List price, no free tier

| Requests/month | Idle | 1k | 100k | 1M | 10M |
| --- | ---: | ---: | ---: | ---: | ---: |
| HTTP API + Lambda | $0.00 | <$0.01 | $0.18 | $1.81 | $18.12 |
| Function URL + Lambda | $0.00 | <$0.01 | $0.08 | $0.80 | $8.02 |
| CloudFront + function URL | $0.00 | <$0.01 | $0.18 | $1.80 | $18.02 |
| Lambda Web Function | $0.00 | $2.80 | $2.89 | $3.71 | $12.00 |
| Lightsail server, 0.5 GB | $4.91 | $4.91 | $4.91 | $4.91 | $4.91 |

### With the always-free allowances

| Requests/month | Idle | 1k | 100k | 1M | 10M |
| --- | ---: | ---: | ---: | ---: | ---: |
| HTTP API + Lambda | $0.00 | <$0.01 | $0.10 | $1.01 | $11.92 |
| Function URL + Lambda | $0.00 | $0.00 | $0.00 | <$0.01 | $1.82 |
| CloudFront + function URL | $0.00 | $0.00 | $0.00 | <$0.01 | $1.92 |
| Lambda Web Function | $0.00 | $2.79 | $2.85 | $3.30 | $7.85 |
| Lightsail server, 0.5 GB | $4.91 | $4.91 | $4.91 | $4.91 | $4.91 |

### What the current architecture pays for

| HTTP API + Lambda | Idle | 1k | 100k | 1M | 10M |
| --- | ---: | ---: | ---: | ---: | ---: |
| HTTP API | $0.00 | <$0.01 | $0.10 | $1.01 | $10.10 |
| Lambda requests | $0.00 | <$0.01 | $0.02 | $0.20 | $2.02 |
| Lambda compute | $0.00 | <$0.01 | $0.02 | $0.19 | $1.85 |
| Ephemeral storage | $0.00 | $0.00 | $0.00 | $0.00 | $0.00 |
| Transfer out | $0.00 | <$0.01 | $0.02 | $0.17 | $1.73 |
| Logs | $0.00 | <$0.01 | $0.02 | $0.24 | $2.41 |

### Memory, duration and processor

| Lambda compute, 1M requests | 10 ms | 50 ms | 200 ms |
| --- | ---: | ---: | ---: |
| 128 MB, arm64 | $0.03 | $0.09 | $0.35 |
| 256 MB, arm64 | $0.05 | $0.19 | $0.69 |
| 256 MB, x86_64 | $0.06 | $0.23 | $0.86 |
| 512 MB, arm64 | $0.10 | $0.37 | $1.38 |
| 1024 MB, arm64 | $0.20 | $0.74 | $2.76 |

### Break-even

| Costs the same at list price | Requests/month |
| --- | ---: |
| HTTP API + Lambda = Lightsail server, 0.5 GB | 2.7M |
| Function URL + Lambda = Lightsail server, 0.5 GB | 6.1M |
| HTTP API + Lambda = Lambda Web Function | 3.1M |
| Function URL + Lambda = Lambda Web Function | none below 1,000M |

### Cost of abuse

| Sustained for a month | HTTP API + Lambda | Function URL + Lambda |
| --- | ---: | ---: |
| 10 requests/s | $47.14 | $20.86 |
| 100 requests/s | $471.44 | $208.64 |
| 10,000 requests/s | $44,346.66 | $20,664.66 |

### Fixed cost avoided

One provisioned concurrency unit of 256 MB, always on, before any request: $2.19 a month.

## How to read them

- **Free allowances.** The second table applies only the ones that do not expire: 1 million Lambda requests and 400,000
  GB-seconds, 5 GB of logs, 100 GB of transfer, and 1 TB and 10 million requests in CloudFront. It assumes that nothing else
  in the account uses them, and that arm64 counts towards them.
- **Not applied.** API Gateway has 1 million free HTTP API calls a month
  [for 12 months](https://aws.amazon.com/api-gateway/pricing/), for new customers only. Accounts opened since 2025-07-15 get up to $200 in credits
  instead. AWS excludes the free tier from its Web Functions examples; we did not find which allowance applies, so requests, CPU and
  memory have none here.
- **HTTP API or function URL.** The URL has no price of its own, so it saves the whole `HTTP API` row: $1 for each million requests.
- **arm64 or x86_64.** arm64 costs 20% less for each GB-second, at the same duration. Keep it.
- **Memory.** Lambda gives CPU [in proportion to memory](https://docs.aws.amazon.com/lambda/latest/dg/configuration-memory.html).
  Twice the memory costs twice as much only if the duration stays the same; code limited by CPU can finish in half the time, for the same price. Keep 256 MB until a real
  measurement says otherwise.
- **Lambda Web Functions.** This function type runs a normal HTTP server, handles several requests at once, and bills
  [CPU in use, plus memory while the environment exists](https://docs.aws.amazon.com/lambda/latest/dg/web-functions.html).
  The table keeps one environment running all month if there is any traffic, so low volumes are probably too high.
  It would cost less with slow I/O, such as a database, because waiting uses no CPU. It needs a different entry point, and we have not
  tested it with Floci.
- **The server** is cheap because it is one small machine. The price includes no redundancy, and somebody has to patch it, renew its
  certificate and restart it. We did not test whether 0.5 GB handles 10 million requests.

## Fixed costs to avoid

| Option | Cost before any request | Why not |
|---|---|---|
| NAT gateway | $32.85 a month for each one ($0.045 × 730 hours), plus $0.045 for each GB ([VPC pricing](https://aws.amazon.com/vpc/pricing/)) | Only a Lambda in a VPC that calls the internet needs it. This one has no private resource to reach, so it needs no VPC |
| Provisioned concurrency | See [the table](#fixed-cost-avoided) | It only avoids cold starts, and it ends the zero cost when idle |

## Public endpoints and abuse

Both the HTTP API and a function URL with `AuthType: NONE` are public: anyone who finds them can spend our money. The abuse
table shows how much, if every request runs the function.

| | HTTP API | Function URL, `NONE` | CloudFront + function URL, `AWS_IAM` |
|---|---|---|---|
| Limit on requests | [Throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html) for each route, best effort. The [default](https://docs.aws.amazon.com/apigateway/latest/developerguide/limits.html) is 10,000 requests/s for the account; this program sets 10 | Only reserved concurrency: [10 requests/s for each unit](https://docs.aws.amazon.com/lambda/latest/dg/urls-configuration.html) | WAF rules, at an extra cost not modeled here |
| Authentication | JWT, IAM or Lambda authorizers | None; the code must do it | CloudFront signs the requests; clients still need their own |
| AWS WAF | [No](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-vs-rest.html) | Not directly | Yes |
| Catch | $1 for each million requests | Reserving concurrency must leave [100 units free](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html), and new accounts start with a reduced quota | For `POST`, the client [must send the SHA-256 of the body](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-lambda.html), which normal GraphQL clients do not |

Do not expose an unauthenticated function URL in production without a threat model. At least: who may call it, what one
query can cost, what limits the rate, who gets the alert, and how to turn it off. Setting reserved concurrency to 0 turns it off.

**Requests that API Gateway throttles are most likely free.** Its developer guide said so: "API Gateway-throttled requests are not charged when
the request rate or burst rate exceeds the preconfigured limits"
([copy of 2021-12-02](https://web.archive.org/web/20211202141251/https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-pricing.html)).
The page covered API Gateway in general and did not name HTTP APIs. AWS has since removed it, and on 2026-12-26 we found no current page that
confirms or contradicts it. If it still holds, a route limit also limits the bill: a limit of 10 requests/s costs about what the
10 requests/s row shows, however many more arrive. Throttling is best effort, so this is not an exact maximum.

A budget alert does not stop spending; it only tells you about it.

## The cost comment on each PR

CI runs `pnpm cost:infra` on every PR and keeps one comment with a summary of the monthly cost of each service and the total, every
resource, and what the PR adds, changes or removes. To see it before opening the PR, run `pnpm cost:infra main`.

It runs the Pulumi program with mocks, without AWS, an emulator or state, and prices the resources it declares. These settings
come from the program; the traffic and the rest come from the assumptions above:

| Resource | Settings that change its cost |
| --- | --- |
| Lambda function | Memory, processor, and ephemeral storage (`/tmp`) over the 512 MB that Lambda includes |
| Log group | Retention and log class |

- **A new type of resource fails the check** until somebody gives it a price, or lists it as free, in
  [cost/infra.ts](../cost/infra.ts). So does a log group whose logs never expire, or an API that is not HTTP.
- **A setting that may have a cost also fails the check** until somebody prices it or lists it as free. For example, active tracing,
  layers or a VPC in the function, and access logs or detailed metrics in the API stage. The settings of IAM, the route, the
  integration and the permission are not checked, because they have no charge of their own.
- **Two details are assumptions.** Ephemeral storage is charged during cold starts too, as compute is. Logs of the
  `INFREQUENT_ACCESS` class cost half to ingest, and we use the same storage price as for `STANDARD`. We found neither stated by AWS.
- **Each resource is priced as if it received every request.** With a second function, the total would be too high.
- **Both columns use the prices and assumptions of the PR.** If a PR changes those, the difference stays at $0.00.
- **If the program of the base branch cannot run** with the packages of the PR, the report has only the current cost and says so.
- **PRs from forks** get no comment, because their token cannot write. The same report is in the summary of the CI run.

The comment only informs: a higher cost does not block the PR.

## Not modeled

- A database, authentication, WAF, a custom domain, DNS, alarms, tracing and API Gateway access logs. The program has none of them.
- Requests that a function URL rejects with 429. We did not find whether AWS bills them.
- The CloudFront flat-rate Free plan ($0, with 1 million requests and 100 GB). Its page does not name function URLs as an origin.
- Request bodies, because transfer into AWS is free, and responses over 512 KB, which HTTP API counts as several requests.
- Other regions, taxes, support plans, Savings Plans and private discounts.

## Checks

`pnpm test` reproduces two examples from [Lambda pricing](https://aws.amazon.com/lambda/pricing/), read on 2026-12-26: Event
Functions example 1 ($2.73) and Web Functions example 2 ($19.61). It also reproduces the ephemeral storage of example 3 ($0.08).

The [AWS Pricing Calculator](https://calculator.aws/) gave the same amounts as the 10M column of the breakdown. We typed the values by hand on 2026-12-26, for
`us-east-1` and without the free tier: 10.1 million requests (with retries), 55 ms (with cold starts) and 256 MB on Arm.

| | Calculator | This model |
|---|---:|---:|
| HTTP API | $10.10 | $10.10 |
| Lambda requests | $2.02 | $2.02 |
| Lambda compute | $1.85 | $1.85 |

Logs, transfer, CloudFront, Lightsail and the fixed costs were not compared with the calculator.
