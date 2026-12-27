# ADR-0004: Opt-in deployment to real AWS

- **Status:** Proposed; accepted when its PR is merged
- **Date:** 2026-12-26
- **Issue:** [#11](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/11)
- **Changes:** two rows of [ADR-0002](ADR-0002-pulumi-targets.md), `aws-dev` and State. The rest of it stays

## Context

`aws-dev` was defined but never run. Before anyone runs it, it must be hard to reach the wrong account, the bill must have a limit,
and nothing may stay in AWS after the removal.

## Decision

| Topic | Decision | Why |
|---|---|---|
| Opt-in | `aws-dev` needs `AWS_DEV_ACCOUNT_ID` and `AWS_DEV_PROFILE`, and rejects the profile `default` | An active AWS session is not an approval |
| Shell settings | The script removes every other `AWS_*` variable and `FLOCI_ENDPOINT`, and ignores custom endpoints | Only the two variables decide the target |
| State | `.pulumi-state-aws/<account>/` in the main checkout | We delete worktrees after a merge. A state inside one would be lost, and its resources would stay in AWS. It is apart from `.pulumi-state/`, which is safe to delete to reset Floci |
| Request limit | 10 requests/s with bursts of 20, for every route | ADR-0003 asks for one. It is far above what a test needs, and costs about $47 if somebody uses all of it for a month |
| Lambda concurrency | Not reserved | It can fail in a new account, and the request limit already covers the only entry |
| Budget | Created by hand, before the stack | It needs an email address, and it must outlive the stack |
| CI | Never deploys to AWS | It would need credentials in a public repository |

## A problem found while testing

With one state for all accounts, `up` with a second account succeeded: Pulumi changed the account in the state, reported the resources
as unchanged, and created nothing. After that, `destroy` in the first account was rejected, so its resources would have stayed there.
We saw it in Floci, with two account IDs and Pulumi 3.283.0. That is why each account has its own state.

`destroy` alone is safe: it uses the account saved in the state and rejects any other. For that reason the script removes
`PULUMI_RUN_PROGRAM` for `aws-dev`, although `local-floci` needs it.

## Consequences

- The state is on one machine. Nobody can remove the stack from another one with Pulumi, but the names are fixed, so
  [the guide](../aws-deployment.md#5-remove) can find and remove everything without it.
- The limit is best effort, and Floci does not apply it. Only a real deployment can test it.
- An approved deployment is still a separate decision of the owner.
