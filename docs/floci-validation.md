# Floci validation

**Pinned version: Floci 2.7.0**, since [#8](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/8). Its results
are in [Floci 2.7.0](#floci-270). The other sections describe 2.3.0, tested for #7, unless they say otherwise.

**Result:** Floci 2.3.0 has no blocker for this project. It runs the Pulumi program and the ZIP planned for AWS without
changes, and it answers a real `POST /graphql`. This confirms Floci as the emulator in
[ADR-0001](decisions/ADR-0001-experiment-baseline.md), so no other emulator is needed.

It does not show that the stack works on AWS. Above all, Floci did not detect a missing Lambda permission.

Tested on 2026-12-26 for [#7](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/7).

| | Local | CI |
|---|---|---|
| Machine | Apple M2 Max, macOS 27.3, OrbStack | GitHub-hosted `ubuntu-24.04` (x64) and `ubuntu-24.04-arm` |
| Docker / Compose | 29.8.2 / 5.5.0 | 28.0.4 / 2.38.2 |
| Node.js | 24.22.3 | 24, from `.nvmrc` |

All used Floci 2.3.0 (`sha256:e0b292df4dc9559b7b1bf4f51bdda4bb8e269276236438cd03cae661260ea8a9`), Pulumi 3.283.0,
`@pulumi/aws` 7.58.0 and the ZIP with SHA-256 `yxGy9RqnOLyjcilAI1DIe+vC3xor1LoFxMFQOOroMns=`. The local Lambda ran in
`public.ecr.aws/lambda/nodejs:24` (`sha256:7614fb6a59bdd56e29b23f0fc05cf6a260e5553f7359ca38961e267d8aa01525`).

## Commands

Deploy, request and destroy commands are in the [README](../README.md#deploy-to-floci). The other checks used the AWS CLI
with `test`/`test` credentials, no profile, and always `--endpoint-url http://localhost:4566`:

```sh
aws lambda get-function-configuration --function-name cheapest-backend-graphql
aws lambda invoke --function-name cheapest-backend-graphql --cli-binary-format raw-in-base64-out \
  --payload file://event.json --log-type Tail out.json
aws lambda remove-permission --function-name cheapest-backend-graphql --statement-id invoke-from-http-api
aws logs filter-log-events --log-group-name /aws/lambda/cheapest-backend-graphql
```

## Compatibility

Control plane means that the resource was created and reads back as defined. Data plane means that it did its job.

| Resource | Control plane | Data plane |
|---|---|---|
| STS | `GetCallerIdentity` returns account `000000000000` | Not applicable |
| IAM role and policy | Pass | **Not enforced** by default |
| Lambda function | Pass: create, code update, delete; `CodeSha256` matches the ZIP | Pass: direct invoke and HTTP. `--log-type Tail` returns no log |
| Lambda permission | Pass | **Not enforced**: see below |
| HTTP API, integration, route | Pass | Pass: `POST /graphql` works; other methods and paths return 404 |
| `$default` stage | Pass, `AutoDeploy: true` | Pass, but at a different URL: `/execute-api/<api-id>/$default` |
| Log group | Pass, 7-day retention | Pass for `console.log`. There were no `START`, `END` or `REPORT` lines. Expiry was not tested |

The URL is the only deviation from AWS, and it is limited to the `graphqlUrl` output in `infra/index.ts`.

### HTTP requests

Sent with `curl` to the emulated HTTP API:

| Request | Status | Body |
|---|---|---|
| `{ health }` | 200 | `{"data":{"health":"ok"}}` |
| `hello` with the variable `{"name":"Ada"}` | 200 | `{"data":{"hello":"Hello, Ada!"}}` |
| `hello` without its variable | 400 | `BAD_USER_INPUT` |
| Unknown field | 400 | `GRAPHQL_VALIDATION_FAILED` |
| Resolver error (blank name) | 200 | `"data":null` and `BAD_USER_INPUT`, no stack trace |
| Malformed JSON | 400 | `Unexpected end of JSON input` |
| `GET /graphql`, or `POST` to another path | 404 | `{"message":"Not Found"}` |

A direct `aws lambda invoke` with a payload 2.0 event also returned `statusCode` 200 and the same `health` body.

### A missing permission is not detected

After `aws lambda remove-permission`, `POST /graphql` still returned 200. It also did with
`FLOCI_SERVICES_IAM_ENFORCEMENT_ENABLED=true`, although Floci logged `policy enforcement enabled`. On AWS, API Gateway
needs that permission to invoke the function. Floci documents this limit: "HTTP API integrations are not checked yet"
([2.7.0 docs](https://github.com/floci-io/floci/blob/2.7.0/docs/services/api-gateway.md), read on 2026-12-26). A green
local run therefore says nothing about this permission; only #11 can test it.

## Lifecycle

| Scenario | Result |
|---|---|
| `up` again without changes | `11 unchanged` |
| `preview --refresh` | `11 unchanged`; the refresh only adds empty defaults and the inline policy to the state |
| Code change, then `up` | `1 updated, 10 unchanged`; the next request runs the new code |
| `destroy`, then `up` | `11 deleted`, nothing left in Floci, then `11 created` and HTTP 200 |
| Floci restarts, then `up` | **Misleading:** `11 unchanged`, but the API returns 404 because Floci forgot everything |
| Floci restarts, then `up --refresh` | Recovers: `9 created`, HTTP 200, new API ID |
| Floci restarts, then `destroy` | Works, and leaves the state empty |
| `destroy` while Floci is stopped | Fails after 66 seconds with `connection refused`; it does not try AWS |
| Floci is killed (`docker compose kill`) | Its Lambda container stays as `Exited`, even after Floci starts again. Remove it with `docker rm` |

The misleading case, after `docker compose restart`:

```text
$ pnpm pulumi local-floci up --yes --skip-preview
Resources:
    11 unchanged
$ curl "$(pnpm -s pulumi local-floci stack output graphqlUrl)" -H 'content-type: application/json' -d '{"query":"{ health }"}'
{"message":"Invalid API id specified"}
$ pnpm pulumi local-floci up --yes --skip-preview --refresh
Resources:
    + 9 created
    2 unchanged
```

**Parallel instances work.** Three ran at once from three worktrees, on ports 4566, 4567 and 4568, with the same resource
names. Each had its own state, Docker network and API. Restarting one did not affect the Lambda of another. For this
test the ports were changed by hand; now `FLOCI_PORT` sets them.

## Times and footprint

These describe Floci on these machines, **not AWS**. Most are single runs.

| | Local | CI x64 | CI arm64 |
|---|---|---|---|
| Start until healthy | 0.9 s, image present | 6.5 s, pulls the image | 7.0 s, pulls the image |
| First `preview`, downloads the CLI and plugin | 33 s | 12.4 s | 12.3 s |
| `up`, 11 resources | 7.5 s | 8.0 s | 7.9 s |
| `up` without changes | 1.9 s | 3.0 s | 2.9 s |
| `destroy` | 7.1 s | 7.4 s | 7.2 s |
| First request | 0.2-0.3 s, image present | 15.1 s, pulls the image | 10.0 s, pulls the image |
| Next request | 3 ms (median of 50) | 4 ms | 4 ms |

Three instances in parallel took up to 18 s for `up`. Memory: Floci used 22 MiB idle and about 75 MiB after a deploy; the
Lambda container used about 20 MiB of its 256 MiB limit. Images: 250 MB for Floci and 449 MB for the arm64 Lambda image.

## CI

A temporary workflow, now removed, ran install, typecheck, tests, deploy, two requests and `destroy` on both runners. Both
passed in under 75 seconds ([run](https://github.com/je-martinez/aws-cheapest-backend-ever/actions/runs/51998979832)).
For #9:

- On x64, the function declares `arm64` but ran in the amd64 image. By default Floci
  [uses the host's architecture](https://floci.io/floci/services/lambda/) (read on 2026-12-26). Use `ubuntu-24.04-arm` to
  run the declared one.
- Allow at least 30 seconds for the first request, because it pulls the Lambda image.
- On both runners Pulumi warned that it used the preinstalled `pulumi-language-nodejs` instead of the pinned one.

## No calls to AWS

The no-change, refresh, code update, recovery, `destroy` and parallel runs had `HTTPS_PROXY` pointing to a proxy that
recorded and refused everything. It recorded no AWS host; its only entry was `api.github.com`, from a `gh` command in the
same shell. The first deploy, the CI runs and `destroy` with Floci stopped did not use the proxy. All credentials were
`test`/`test`, and no AWS resource was created.

## Floci 2.7.0

The latest release on 2026-12-26, tested that day on the same Mac. The [changelog](https://github.com/floci-io/floci/blob/2.7.0/CHANGELOG.md)
from 2.4.0 to 2.7.0 marks no breaking change. `compose.yaml` pins these digests, both for arm64 and x64:

- `floci/floci:2.7.0@sha256:a1e100040c3930a17ac3cf475a26688bd9c11b87ddfed37a3064259312338687`
- `public.ecr.aws/lambda/nodejs:24@sha256:7614fb6a59bdd56e29b23f0fc05cf6a260e5553f7359ca38961e267d8aa01525`. The image ID
  of the running Lambda container matched it.

| Check | Result |
|---|---|
| The eight requests in [HTTP requests](#http-requests) | Same statuses and error codes |
| `up` again, and `preview --refresh` | `11 unchanged` |
| Code change, then `up` | `1 updated, 10 unchanged`; the next request runs the new code |
| Floci restarts, then `up` | Still misleading: `11 unchanged`, but the API returns 404 |
| Then `up --refresh` | `9 created, 2 unchanged`, HTTP 200 |
| `destroy`, then `up` | `11 deleted`, nothing left in Floci, then `11 created` and HTTP 200 |
| Floci restarts, then `destroy` | Works, and leaves the state empty |
| `docker compose down` without `destroy` | No container, network or volume left; after a new start, `destroy` empties the state |
| Any command while Floci is stopped | Fails in 0.3 s and says how to start it |
| Three instances at once, ports 4566 to 4568 | All return 200, each with its own Lambda container |
| One is killed and started, then restarted | Its old Lambda container is removed; those of the other two keep the same ID and return 200 |
| Calls to AWS | None. A proxy that records and refuses everything saw no request in any of these runs |

CI runs `pnpm test:e2e` on 2.7.0 since #9. Not repeated on 2.7.0: the direct `aws lambda invoke`, memory use and image sizes. A missing Lambda permission is
still not detected: a short run for #7 confirmed it. That run did not confirm `--log-type Tail`, which 2.7.0 documents.

### How instances stay apart

- **Names:** Compose names the project after the folder. `compose.yaml` passes that name as
  `FLOCI_DOCKER_RESOURCE_NAMESPACE`, because at startup Floci removes the Lambda containers left in its own namespace
  ([docs](https://github.com/floci-io/floci/blob/2.7.0/docs/services/lambda.md)). If two folders have
  the same name, set another `COMPOSE_PROJECT_NAME` in the `.env` of one; otherwise `docker compose up` in one replaces the
  Floci of the other.
- **Endpoint:** `scripts/pulumi.sh` finds the running Floci that was started from its own folder, whatever its project name. There is no default to fall back to.
- **`destroy` and `refresh`:** by default Pulumi uses the endpoint saved in the state. After two instances swapped ports,
  such a `destroy` deleted resources of the other one, and its API returned 500. The script sets
  `PULUMI_RUN_PROGRAM=true` to use the current endpoint; with it, the other instance was not affected.

## Limitations

- Floci needs the Docker socket, which gives it control of Docker.
- Throttling is stored but **not enforced**: with a limit of 10 requests/s and bursts of 20, 100 requests sent 25 at a time all
  returned 200 (2.7.0, for #11).
- Not tested: CORS, authorizers, whether concurrent requests get the right answers, Lambda timeouts, persistent storage, other Docker
  engines on macOS, and a Linux desktop.
