# Gentle AI: agent workflow, skills and review

[Gentle AI](https://github.com/Gentleman-Programming/gentle-ai) configures coding agents with a workflow, review
agents and skills. It is a developer tool, not a dependency: the project builds, tests and deploys
without it. [AGENTS.md](../AGENTS.md) wins over anything it generates. [The experiment report](experiment-report.md#agent-tools)
says what to keep, here and in other repositories.

Tested on 2026-12-26: Gentle AI 5.4.0, Claude Code 2.1.358, Codex CLI 0.180.0, Engram 3.9.0, macOS arm64.

## What is installed

Only the `skills` component, at workspace scope, with four skills: `skill-registry`, `judgment-day`, `branch-pr`
and `issue-creation`. Gentle AI 5.4.0 lists no TypeScript, AWS or GraphQL skills.

| Path | Content | In Git |
|---|---|---|
| `.claude/CLAUDE.md` | Workflow and review instructions, 82 KB | Yes, generated |
| `.claude/agents/`, `.claude/skills/`, `.codex/skills/` | 8 review agents and the skills | Yes, generated |
| `.claude/settings.json` | Hooks, plus `GENTLE_AI_TELEMETRY=0`, which we added | Yes |
| `.cursor/agents/`, `.agents/agents/` | The 3 Judgment Day agents, for Cursor and Antigravity | Yes, generated |
| `.agents/skills` | Link to `.codex/skills`, read by Antigravity | Yes |
| `.codex/AGENTS.md` | The same workflow for Codex, 87 KB. Codex did not load it | Ignored |
| `.atl/` | Local skill index | Ignored |
| `~/.gentle-ai/` | State, backups and the telemetry choice | Outside the repository |

Do not edit the generated files by hand, except the telemetry setting.

**Keep it in this repository only.** The owner tried the full global installation on 2026-12-26 and removed it the
same day. It changed the settings of Claude Code, Codex, Cursor, Gemini and Antigravity, set Claude's default
permission mode to `bypassPermissions`, and loaded the workflow twice here.

## Set up

Cloning the repository already gives both agents the skills. Without the binaries, sessions still work, but Claude's
hooks report `gentle-ai: command not found`. To install the binaries:

```sh
brew tap gentleman-programming/tap
brew trust --formula gentleman-programming/tap/gentle-ai
brew install gentleman-programming/tap/gentle-ai
gentle-ai telemetry disable
```

Do not run `gentle-ai` without arguments, `gentle-ai sync` or a plain `gentle-ai install`: they can change user-level
configuration. Even with `--scope workspace`, the installer added hooks to `~/.codex/hooks.json` and skills to
`~/.agents/skills`. To regenerate the files after an upgrade, use a temporary home, then review `git diff`:

```sh
T="$(mktemp -d)" && mkdir -p "$T/.claude" "$T/.codex"
HOME="$T" GENTLE_AI_NO_SELF_UPDATE=1 gentle-ai install --agent claude-code,codex --scope workspace \
  --component skills --skill skill-registry,judgment-day,branch-pr,issue-creation \
  --persona custom --no-telemetry
```

Do not add the `engram` component, which is also in the `minimal` preset: it replaces our entry in
`.codex/config.toml` and sets `model_instructions_file` there to an absolute path.

### Cursor and Antigravity

Both read `AGENTS.md`. They do not get Gentle AI's workflow, as Codex does not. Gentle AI generates no `review-*`
agents for them, but Cursor also reads `.claude/agents/` and `.claude/skills/`, so it offers those five too. To regenerate their three agents, repeat the command above in a disposable clone with
`--agent cursor,antigravity`, then copy only these files:

| Generated | Copy to |
|---|---|
| `.cursor/agents/jd-*.md` | `.cursor/agents/` |
| `.gemini/config/agents/jd-*.md` | `.agents/agents/` |

Do not commit the rest. `.cursor/rules/gentle-ai.mdc` is the 58 KB workflow, the skills are copies of the ones here,
and Antigravity documents `.agents/`, not `.gemini/config/`, as its
[project folder](https://antigravity.google/docs/customization-discovery) (read on 2026-12-26).

## CodeGraph and GGA

Both came with the full installation. The programs are installed on the machine, but no agent uses them outside
this repository.

- **[CodeGraph](https://github.com/colbymchenry/codegraph) 1.6.7** gives agents a symbol index of the code. It is
  registered in `.mcp.json` and `.codex/config.toml`, with telemetry off. Install it with
  `npm install -g @colbymchenry/codegraph@1.6.7` and run `codegraph init` once per worktree. **It is not in use:**
  nobody has created that index here.
- **GGA 2.10.1** asks Claude to review staged files against `AGENTS.md`. It is manual and uses model quota:

  ```sh
  brew trust --formula gentleman-programming/tap/gga && brew install gentleman-programming/tap/gga
  GGA_PROVIDER=claude command gga run
  ```

  `command` avoids shells where `gga` is an alias for a Git command. The variable is needed because GGA ignores its
  configuration files with macOS's bash 3.2. Do not run `gga install`: it adds a commit hook that calls the model.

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
git revert <commit>                      # removes the files from the repository
brew uninstall gentle-ai gga
npm uninstall -g @colbymchenry/codegraph
rm -r ~/.gentle-ai                       # state and backups; check that you do not need them first
```

If the installer changed your user configuration, `gentle-ai restore --list` shows its backups. Restoring one
overwrites later changes, so compare first. In our cleanup, those backups did not list some of the files the installer
had created for Gemini. `gentle-ai uninstall` left the repository files in place in our test.

## Evidence

Run on 2026-12-26. "Sandbox" means a temporary `HOME` and a disposable clone.

| Check | Where | Result |
|---|---|---|
| Install | Sandbox, then the real machine | 26 checks passed. On the real machine it also changed `~/.codex/hooks.json` and added skills to `~/.agents/skills`; both were later reverted |
| Same command again | Sandbox and real worktree | No file changed; telemetry setting kept |
| Claude session | Real worktree | 4 skills, 8 agents, one `engram` server. Named ODD as its workflow and AGENTS.md as the winner |
| Codex session | Real worktree | 4 skills, one `engram` server, `mem_context` worked. Named no workflow |
| Claude without the binary | Real worktree | Answered; `SessionStart` and `Stop` hooks failed with exit code 127 |
| Restore the first backup | Sandbox | `hooks.json` byte-identical to the original; generated files removed |
| `uninstall` | Sandbox | Hooks removed; repository files left |

**Context cost:** the same one-turn Claude prompt used 53,015 input tokens here and 22,070 on `main`, about 31,000
more per session. One run each, with user settings disabled.

After the global installation was removed, checked on the same day:

| Check | Result |
|---|---|
| Regenerate with a temporary `HOME` | No change in the repository or in the user configuration compared |
| Claude and Codex here | Engram and CodeGraph connected from the project configuration. Claude named ODD; Codex named no workflow |
| Claude in an unrelated repository | None of these servers, agents or skills |
| GGA on one staged TypeScript file | Reviewed against `AGENTS.md` and passed. It judged a placeholder key harmless |
| Same Claude prompt, user settings enabled | 69,390 input tokens; 92,594 with both installations |

Since then, the native review has run on real changes: see [the report](experiment-report.md#the-gentle-ai-review). Not tested: whether
the workflow improves the work, CodeGraph on real code, Linux and Windows.
