# Experiment report

The results of the experiment, for [#13](https://github.com/je-martinez/aws-cheapest-backend-ever/issues/13). Written on 2026-12-28. Each
section links its evidence.

## Answers

| Question | Answer | Evidence |
|---|---|---|
| Does the slice work end to end locally? | Yes. `POST /graphql` works through the emulated HTTP API, without an AWS account, on macOS and in CI | [README](../README.md#end-to-end-test), #8, #9 |
| Is the infrastructure portable? | One program and one ZIP serve both targets, and only the URL differs in Floci. Never run on AWS, so this is prepared, not proven | [ADR-0002](decisions/ADR-0002-pulumi-targets.md), #6, #7 |
| Is Floci good enough? | Yes, to develop and test behavior. No, to test permissions, request limits, speed or cost | [Validation](floci-validation.md), #7 |
| What does it cost? | An estimate of $1.81 a month for 1 million requests, and nothing when idle | [Cost model](cost-model.md), #10 |
| Can it reach AWS safely? | There is a guarded, documented way to deploy and remove it. Nobody has run it | [Guide](aws-deployment.md), #11 |
| Are the agent tools worth keeping? | Some. See [the decisions](#agent-tools) | This report |

## Architecture recommendation

**Keep HTTP API and one arm64 Lambda with 256 MB**, as [ADR-0003](decisions/ADR-0003-cheapest-practical-architecture.md) decides. It is not
the cheapest option: a function URL would cost $0.80 instead of $1.81. It is the cheapest one that we would expose to the internet.
Above about 3 million requests a month, a small server costs less.

These amounts are list prices in `us-east-1`, read on 2026-12-27, without the free tier. They assume 50 ms for each request, 1% of cold starts, and
2 KB for each response. None of that was measured on AWS.

**Only a real deployment can validate:** duration and cold starts, the bill, the IAM role and the invoke permission, the request
limit, and the deploy and removal steps.

### Measured

| | Value | Says something about AWS? |
|---|---|---|
| Bundle | 756,669 bytes; the ZIP has 185,407 | Yes, it is the file that would be deployed |
| `up`, 11 resources | 7.5 s in Floci 2.3.0 | No |
| Next request | 3 ms, median of 50, in Floci 2.3.0 | No |

### Floci or AWS Emulator

Floci was the only one tested. AWS Emulator was discarded from its documentation and its open issues, without running it
([ADR-0001](decisions/ADR-0001-experiment-baseline.md#emulator)). So this is not a comparison of results.

## Agent tools

"Here" is this repository. "Elsewhere" is the recommendation for another one.

| Tool | Here | Elsewhere | Why |
|---|---|---|---|
| Orca 1.4 | Adopt | Adopt | One command gives each issue its own worktree and agent, and the worktrees did not interfere. Plain `git worktree` also works, so leaving it costs nothing |
| Engram 3.9.0 | Optional | Optional | It works, but a comment in the issue gave the same result. See [the comparison](#handoffs-with-and-without-engram) |
| Gentle AI 5.4.0, review | Adopt | Optional | It found real problems, though none that it considered blocking |
| Gentle AI 5.4.0, workflow and skills | Optional | Defer | A Claude session used 53,015 input tokens with it and 22,070 without it ([one run each](gentle-ai.md#evidence)), and its installer changed user settings. We did not measure a benefit |
| Floci UI 0.12.0 | Optional | Optional, with Floci | Useful to look at resources. It is not verification |
| CodeGraph 1.6.7 | Defer | Defer | Registered, but no index was created here, so it was never used on this code |
| GGA 2.10.1 | Defer | Defer | One trial. The Gentle AI review does the same job |
| Gentle Shell | Defer | Defer | **Not evaluated.** The owner discarded it because Orca already does that job (#12). This says nothing about its quality |

### Handoffs with and without Engram

An agent received a half-done issue. The branch had one commit, a refactor. The missing part was a length limit with four decisions that were
not in the files: the limit, how to count characters, what to do with spaces, and the exact error message. Three setups, three runs each:

| | Commits only | Note in the issue | Note in Engram |
|---|---:|---:|---:|
| Decisions followed, of 4 | 0, 0, 0 | 4, 4, 4 | 4, 4, 4 |
| Tool calls before the first edit | 7, 10, 6 | 4, 4, 4 | 13, 8, 8 |
| Tool calls in total | 17, 21, 17 | 16, 17, 15 | 24, 24, 17 |
| Seconds | 47, 55, 50 | 41, 40, 42 | 44, 48, 41 |
| Input tokens, thousands, mostly cached | 361, 381, 393 | 335, 358, 360 | 424, 488, 347 |
| Human interventions | 0 | 0 | 0 |

- **What matters is the note, not where it is.** Without it, the agent chose its own limit, 100 characters, in every run. It said so at the
  end, but it could not know that another decision existed.
- **Engram gave no advantage here.** Its agents made more calls before the first edit. The time and token differences are too small for
  three runs to mean much.
- **So write the handoff in the issue.** Other people and machines can read it there. Engram can still help with short notes that
  belong to no issue, but we did not measure that.

How it ran, on 2026-12-28: Claude Code 2.1.358 with Sonnet 5.6, without a person (`claude -p`), and a new clone for each run. The note had the same
text in both setups, and the prompt was always "Continue issue #99 from where the previous agent stopped", plus instructions to follow `AGENTS.md`
and not to push. The issue was invented and `gh` was a local stand-in, so nothing was published. Engram used a temporary database with only
that note. A script called the finished handler to check each decision.

**Limits:** one small task, one model, and a good note written by hand. It does not test whether agents write good notes, or whether search
finds the right one among many. Agents could not ask a question. Docker was stopped, so none ran the end-to-end test.

An earlier handoff between Codex and Claude, with Engram, recovered 2 of 2 details ([evidence](orca-workflow.md#evidence)).

### The Gentle AI review

It reviewed ten PRs, from #26 to #40, and made about 50 findings. Several repeat the same problem from two reviewers.
It approved every round, and most findings were fixed.

- **Useful:** it found that the MCP script started anyway if its port check failed
  ([#32](https://github.com/je-martinez/aws-cheapest-backend-ever/pull/32)), and that the cost report could show an incomplete total as
  complete ([#39](https://github.com/je-martinez/aws-cheapest-backend-ever/pull/39)).
- **Its limit:** the reviewers read the patch and run nothing. In the three PRs that also had an independent agent running the code, that agent found
  other problems, such as a test that could remove the Floci of another checkout
  ([#31](https://github.com/je-martinez/aws-cheapest-backend-ever/pull/31)). For risky changes, use both.

We did not record its time or tokens, or try the review without the generated instructions in
`.claude/CLAUDE.md`. Judgment Day, an installed skill in which two agents review the same change separately, has no recorded use.

### Compatibility, security and rollback

| Tool | Conflicts and security | Remove it |
|---|---|---|
| Orca | It may start agents without permission prompts, depending on the owner's settings. An agent can wait at a trust menu until a person answers | Use `git worktree` |
| Engram | Notes are plain text, and a project is not a security boundary: any local agent can read them all. In some modes Claude Code starts it without asking | [Steps](engram.md#back-up-reset-remove) |
| Gentle AI | The global installation changed the settings of five agents and set Claude to skip permission prompts. Keep it in the repository. Its generated files must be regenerated after an upgrade | [Steps](gentle-ai.md#roll-back) |
| Floci UI | The console has no login and can change resources, so it listens on `127.0.0.1` only. The MCP server is read-only | [Steps](floci-ui.md#console) |

Without any of them, the project still builds, tests and deploys.

## For other repositories

A minimal setup for Lihure, Layout Goods and Local Assistant. We did not look at those repositories, so adapt it to each one:

1. **A short `AGENTS.md`**, with `CLAUDE.md` pointing to it. The parts to copy: what needs the owner's approval, one issue for each branch
   and PR, what to verify, and what never to commit.
2. **One worktree for each issue**, from Orca or with `git worktree`.
3. **Handoffs in the issue**: branch, commit, what is done, what is pending, and the decisions that are not in the files.
4. **The same checks locally and in CI**, without real credentials.
5. **A second look at risky changes**, by an agent that runs the code. Add the Gentle AI review if its findings are worth the time there.

Leave out the rest until a repository needs it. If it deploys to AWS, copy also the separation of targets
([ADR-0002](decisions/ADR-0002-pulumi-targets.md), [ADR-0004](decisions/ADR-0004-real-aws-deployment.md)) and the cost comment on each PR.

**Do not create a shared toolkit yet.** Copy these files to one repository first. If the same change is then needed in both, extract it.

## Still open

- Everything that [only AWS can validate](#architecture-recommendation). It needs the owner's approval and a real account.
- Linux and Windows desktops for the agent tools.
- The effect of the Gentle AI workflow on the quality of the work.
