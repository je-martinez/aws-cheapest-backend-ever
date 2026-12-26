# AGENTS.md: rules for every agent in this repo

This file is canonical for every coding agent. Tool-specific files such as `CLAUDE.md` only point here.
Read [README.md](README.md) for the goals and [docs/decisions/](docs/decisions/) for the decisions.

## Ask the owner first

- Creating, previewing against or changing anything in a real AWS account, or anything that costs money.
- Adding a database, authentication, a VPC, provisioned concurrency or a second Lambda.
- Changing global or user-level configuration (`~/.claude`, `~/.codex`, `~/.aws`, Orca settings, MCP
  registrations). Prefer project scope. If approved, back up the file and show the diff first.
- Merging a PR, or pushing to `main`.

## Source of truth

Git is the source of truth: code, ADRs and docs first, then GitHub issues and PRs. Agent memory and
chat history are hints. If they disagree with the repository, the repository wins.

## Workflow

1. Start from an issue whose dependencies are closed. No issue, no change.
2. Use one branch and one worktree per issue, from an up-to-date `main`.
   Branch name: `<type>/<issue>-<topic>`, for example `feat/5-graphql-lambda`.
3. Keep the PR atomic: one issue, no unrelated changes. Split it if it needs two explanations.
4. Use conventional commits with the issue number: `feat: add health query (#5)`.
5. The PR body has `Closes #<issue>`, the commands run with their real results, and what was not verified.
6. Record a decision that is costly to reverse as `docs/decisions/ADR-NNNN-<topic>.md`. Do not rewrite
   an accepted ADR; supersede it with a new one.

Types: `feat`, `fix`, `docs`, `test`, `chore`, `refactor`. Files and folders use kebab-case.

## Verification

- Run every check the repository defines before opening a PR, and report failures as they are.
  There are no build or test commands yet; #5 adds them and must list them here.
- Report only what was run. Keep "documented", "deployed to an emulator" and "invoked over HTTP" separate.
- An emulator result says nothing about real AWS performance, cost or IAM security.
- Read external versions and limits from official docs, and record the source and date.

## Secrets and AWS access

- Never commit, print or paste into an issue, PR or agent memory: credentials, tokens, `.env` files,
  Pulumi state or passphrases. This repository is public.
- Local work uses emulator credentials only, never a real AWS profile.
- Local commands must fail when the emulator endpoint is missing, never fall back to AWS.
- If a secret is exposed, stop and tell the owner. It must be revoked; deleting the commit is not enough.

## Agent memory

- Memory is optional. Every task must be doable from the repository and its issues alone.
- Save: decisions, fixes, constraints, issue references and short summaries.
- Never save: secrets, personal or customer data, or transcripts.
- Never commit memory databases or exports. Remote sync stays off unless the owner approves it.
- Anything another contributor needs goes in Git, not only in memory.

## Developer tools are not dependencies

Orca, Engram, Gentle AI and Gentle Shell are developer tools. They must not appear in
`package.json`, the Lambda bundle, the Pulumi program or required CI checks. The project must build, test and
deploy without them.
