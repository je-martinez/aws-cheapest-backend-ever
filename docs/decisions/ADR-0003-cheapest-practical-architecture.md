# ADR-0003: Keep HTTP API and one Lambda as the cheapest practical architecture

- **Status:** Proposed; accepted when its PR is merged
- **Date:** 2026-12-26
- **Issue:** [#10](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/10)

## Context

ADR-0001 chose API Gateway HTTP API and left its cost to #10. The [cost model](../cost-model.md) compares five architectures
in `us-east-1`, with assumed workloads and no real deployment.

| List price a month | Idle | 1M requests | 10M requests |
|---|---:|---:|---:|
| HTTP API + Lambda (current) | $0.00 | $1.81 | $18.12 |
| Function URL + Lambda | $0.00 | $0.80 | $8.02 |
| Lightsail server, 0.5 GB | $4.91 | $4.91 | $4.91 |

## Decision

Keep HTTP API + Lambda, arm64, 256 MB, without a VPC or provisioned concurrency.

A function URL is cheaper, but it saves only $1 for each million requests. For that dollar, HTTP API gives a rate limit
for each route that does not depend on the account's concurrency quota, and standard authorizers for later. A public URL without them needs a threat model first.

## Consequences

- This is not the lowest possible price. It is the lowest one that we would expose to the internet.
- #11 must set route throttling. Without it, the only limit is the account's 10,000 requests/s.
- Look at this again when any of these is true:
  - Traffic stays above about 3 million requests a month. From there, a small server and Lambda Web Functions cost less.
  - A real deployment shows a duration far from the assumed 50 ms.
  - The backend waits for a database, which favors Web Functions.
- Moving to a function URL is a small change: it uses the same payload format 2.0, so the handler should not change. We have not tested it.
