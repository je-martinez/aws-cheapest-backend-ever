# Deploy to real AWS, and remove it

For [#11](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/11). The decisions are in
[ADR-0004](decisions/ADR-0004-real-aws-deployment.md).

> [!CAUTION]
> **Nothing here has been run against AWS.** Every command from [Preview](#2-preview) on uses a real account. An agent must ask the owner
> before each deployment, preview included. An approval for one does not cover the next.

## Validate without an account

```sh
pnpm typecheck
pnpm test          # includes the aws-dev program, run with mocks: resources, permissions, limits and target checks
pnpm cost:infra    # lists every resource that aws-dev declares, and which ones cost money
pnpm test:e2e      # the same program and ZIP, in Floci
```

A real `preview` needs credentials, because the provider asks AWS for the account ID. So these are the only checks without an account.

## What it creates

All in `us-east-1`. Everything with a name is called `cheapest-backend-graphql`.

| Resource | Cost |
|---|---|
| HTTP API, with its route, integration and stage | For each request |
| Lambda function, with its invoke permission | For each request and its duration |
| Log group `/aws/lambda/cheapest-backend-graphql`, 7 days | For each GB written and stored |
| Data transfer out (not a resource) | For each GB |
| IAM role and its policy | Free |

Nothing costs money while idle, except the stored logs until they expire. [The cost model](cost-model.md) has the amounts.

### Limits

| Limit | Value | Notes |
|---|---|---|
| Requests | 10/s, bursts of 20 | More get a 429. AWS applies it on a [best-effort basis](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html): it is a target, not a ceiling |
| Lambda | 256 MB, 10 s | |
| Lambda concurrency | Not reserved | Reserving must leave [100 units free](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html), so it can fail in a new account, whose quota is lower |

The API is public and has no authentication. At 10 requests/s for a whole month, it would cost [about $47](cost-model.md#cost-of-abuse).
Floci stores the request limit but does not apply it, so only AWS can test it.

## How the targets stay apart

| | `local-floci` | `aws-dev` |
|---|---|---|
| Needs | Floci running in this worktree | `AWS_DEV_ACCOUNT_ID` and `AWS_DEV_PROFILE` |
| Credentials | `test`/`test`; `~/.aws` is hidden | Only that profile. It cannot be `default` |
| `AWS_*` variables of the shell | Removed | Removed, also `AWS_PROFILE`, keys, region and endpoints |
| Endpoint | This worktree's Floci, on `127.0.0.1` | AWS; custom endpoints are ignored |
| Region | `us-east-1`, from the stack file | The same |
| Wrong account | Not applicable | The provider stops before it changes anything |
| State | `.pulumi-state/` in the worktree | `.pulumi-state-aws/<account>/` in the **main checkout** |

## 1. Prepare

1. Get the owner's approval for this deployment, and agree when it will be removed.
2. Set a budget **before** deploying. See [Budgets](#budgets-and-their-limits).
3. Create a profile only for this account, with temporary credentials: `aws configure sso --profile cheapest-backend`. Do not use the root user.
4. Choose a passphrase for the state and keep it in a password manager: the next commands ask for it.
5. In the shell that you will use, and not in `.env` or a shell profile:

```sh
export AWS_DEV_ACCOUNT_ID=<12 digits>
export AWS_DEV_PROFILE=cheapest-backend
# The AWS CLI with the same settings as the script: this profile, and never the endpoint of Floci.
aws_dev() {
  env -u AWS_CONFIG_FILE -u AWS_SHARED_CREDENTIALS_FILE AWS_IGNORE_CONFIGURED_ENDPOINT_URLS=true \
    aws --profile "$AWS_DEV_PROFILE" --region us-east-1 "$@"
}
aws_dev sts get-caller-identity --query Account --output text    # must be that account
```

Pulumi asks for the passphrase, or reads it from `PULUMI_CONFIG_PASSPHRASE`. The first command adds an `encryptionsalt` to
`infra/Pulumi.aws-dev.yaml`. Do not commit it. Another worktree creates its own, which is harmless because this stack has no secrets.

## 2. Preview

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm pulumi aws-dev preview
```

The first time, expect `11 to create`: the resources above, the stack and the provider. If there are more, or any is replaced or deleted, stop.

## 3. Deploy

```sh
pnpm pulumi aws-dev up    # shows the plan again and asks; do not use --yes
```

If it fails halfway, some resources already exist. Run `up` again, or [remove it](#5-remove).

## 4. Check it

The same requests as `pnpm test:e2e`, but over the internet:

```sh
GRAPHQL_URL=$(pnpm -s pulumi aws-dev stack output graphqlUrl) node --test e2e/graphql.ts
```

A pass also shows that the invoke permission works, which [Floci cannot detect](floci-validation.md#a-missing-permission-is-not-detected). Then:

```sh
# Both must print the same hash.
pnpm -s pulumi aws-dev stack output artifactSha256
aws_dev lambda get-function-configuration --function-name cheapest-backend-graphql \
  --query CodeSha256 --output text

# The real durations, to replace the assumed 50 ms in the cost model.
aws_dev logs filter-log-events --log-group-name /aws/lambda/cheapest-backend-graphql --filter-pattern REPORT \
  --query 'events[].message' --output text
```

Remove the account ID and request IDs before you paste any output in an issue: this repository is public.

## 5. Remove

In a new shell, repeat step 5 of [Prepare](#1-prepare) first. It must show the account that you deployed to.

```sh
pnpm build
pnpm pulumi aws-dev destroy
```

- [ ] It says `11 deleted`. If it says that there is nothing to delete, check `AWS_DEV_ACCOUNT_ID`: each account has its own state.
- [ ] The four commands below print nothing. They do not use the Pulumi state, so they also find what it forgot.
- [ ] The next day, Cost Explorer shows no new usage of API Gateway, Lambda or CloudWatch. Billing data arrives late.
- [ ] The budget and the profile are removed, if nothing else uses them.

```sh
aws_dev lambda list-functions --query "Functions[?FunctionName=='cheapest-backend-graphql'].FunctionName" --output text
aws_dev apigatewayv2 get-apis --query "Items[?Name=='cheapest-backend-graphql'].ApiId" --output text
aws_dev logs describe-log-groups --log-group-name-prefix /aws/lambda/cheapest-backend-graphql \
  --query 'logGroups[].logGroupName' --output text
aws_dev iam list-roles --query "Roles[?RoleName=='cheapest-backend-graphql'].RoleName" --output text
```

An error is not an empty result: run it again until it works. If the state is lost, delete by hand what these
commands find: first the API, then the function, the log group and the role.

**Do not delete `.pulumi-state-aws/` in the main checkout while something is deployed.** Git ignores it, so `git clean -fdx` deletes it.

## Budgets and their limits

Create a [monthly cost budget](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-create.html) with an email alert in the
Billing console. For a test, $5 is enough. Pulumi does not create it: it needs an email address, this repository is public, and
the budget must exist before the stack and outlive it.

- **It does not stop spending.** It only sends an email, unless you configure an action.
- **It is late.** AWS [updates it up to three times a day](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html),
  usually 8 to 12 hours apart, and the alert can take longer. What limits the cost in the meantime is the request limit.
- **It is free** [without actions](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/).
- **To stop the cost, run `destroy`.**

An account on the AWS [Free plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) is safer for a test: AWS
says that it has no charges. It ends after six months or when the credits are used, and then AWS closes the account.

AWS pages read on 2026-12-26.
