# Gentle AI: agent workflow and skills under evaluation

[Gentle AI](https://github.com/Gentleman-Programming/gentle-ai) configures coding agents with a workflow, review
agents and skills. It is a developer tool on trial, not a dependency: the project builds, tests and deploys
without it. [AGENTS.md](../AGENTS.md) wins over anything it generates. #13 decides whether to keep it.

Tested on 2026-12-26: Gentle AI 5.4.0, Claude Code 2.1.358, Codex CLI 0.180.0, Engram 3.9.0, macOS arm64.

## What is installed

Only the `skills` component, at workspace scope, with four skills: `skill-registry`, `judgment-day`, `branch-pr`
and `issue-creation`. Gentle AI 5.4.0 lists no TypeScript, AWS or GraphQL skills.

| Path | Content | In Git |
|---|---|---|
| `.claude/CLAUDE.md` | Workflow and review instructions, 82 KB | Yes, generated |
| `.claude/agents/`, `.claude/skills/`, `.codex/skills/` | 8 review agents and the skills | Yes, generated |
| `.claude/settings.json` | Hooks, plus `GENTLE_AI_TELEMETRY=0`, which we added | Yes |
| `.codex/AGENTS.md` | The same workflow for Codex, 87 KB. Codex did not load it | Ignored |
| `.atl/` | Local skill index | Ignored |
| `~/.codex/hooks.json` | 3 hooks that run in **every** Codex project | Outside the repository |
| `~/.gentle-ai/` | State, backups and the telemetry choice | Outside the repository |

Do not edit the generated files by hand, except the telemetry setting.

## Set up

Cloning the repository already gives both agents the skills. Without the binary, Claude's hooks report
`gentle-ai: command not found`, but sessions still work. To install it:

```sh
cp ~/.codex/hooks.json ~/.codex/hooks.json.bak-pre-gentle-ai   # if the file exists
brew tap gentleman-programming/tap
brew trust --formula gentleman-programming/tap/gentle-ai
brew install gentleman-programming/tap/gentle-ai
```

To add the Codex hooks, or to regenerate the files after an upgrade, run this from the repository root and review
`git diff`. Codex may ask you to trust the new hooks.

```sh
GENTLE_AI_NO_SELF_UPDATE=1 gentle-ai install --agent claude-code,codex --scope workspace \
  --component skills --skill skill-registry,judgment-day,branch-pr,issue-creation \
  --persona custom --no-telemetry
```

**Do not add other components without checking them first:**

- `engram`, also in the `minimal` preset, registers Engram again at user level, replaces our entry in
  `.codex/config.toml`, and sets `model_instructions_file` there to an absolute path.
- `permissions` writes to `~/.claude/settings.json` even at workspace scope.

## Diagnose

```sh
gentle-ai version
gentle-ai telemetry status   # expected: disabled
gentle-ai doctor
```

`doctor` reports `unhealthy` with this setup. That is expected: `gga` is not installed and Engram is registered by us.
Do not follow its suggestion to run `gentle-ai sync` to restore Engram.

## Roll back

```sh
gentle-ai restore --list                 # find the backup made before the first install
gentle-ai restore <id>                   # restores ~/.codex/hooks.json
git revert <commit>                      # removes the files from the repository
brew uninstall gentle-ai
brew untrust --formula gentleman-programming/tap/gentle-ai
```

Restoring the first backup also deletes the files the install created in that worktree. Gentle AI keeps only the five
newest backups, so the manual copy above is safer. If you use it, first check that you have not changed the hooks
since. `gentle-ai uninstall` left the repository files in place in our test.

## Evidence

Run on 2026-12-26. "Sandbox" means a temporary `HOME` and a disposable clone.

| Check | Where | Result |
|---|---|---|
| Install | Sandbox, then the real machine | 26 checks passed. Of the global configuration files compared, only `~/.codex/hooks.json` changed; existing hooks kept |
| Same command again | Sandbox and real worktree | No file changed; telemetry setting kept |
| Claude session | Real worktree | 4 skills, 8 agents, one `engram` server. Named ODD as its workflow and AGENTS.md as the winner |
| Codex session | Real worktree | 4 skills, one `engram` server, `mem_context` worked. Named no workflow |
| Claude without the binary | Real worktree | Answered; `SessionStart` and `Stop` hooks failed with exit code 127 |
| Restore the first backup | Sandbox | `hooks.json` byte-identical to the original; generated files removed |
| `uninstall` | Sandbox | Hooks removed; repository files left |

**Context cost:** the same one-turn Claude prompt used 53,015 input tokens here and 22,070 on `main`, about 31,000
more per session. One run each, with user settings disabled.

Not tested: the review agents and workflow on a real change, the new Codex hooks running, Linux and Windows.
