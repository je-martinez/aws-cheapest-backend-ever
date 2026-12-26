# Engram: optional shared memory for coding agents

[Engram](https://github.com/Gentleman-Programming/engram) lets coding agents read each other's
notes from one local SQLite database. It is a developer tool, not a dependency: the project builds, tests and
deploys without it. What may be saved is defined in [AGENTS.md](../AGENTS.md#agent-memory).

Tested on 2026-12-26: Engram 3.9.0, Claude Code 2.1.358, Codex CLI 0.180.0, macOS arm64.

## Set up

1. Check for an existing registration first. If either command finds a user-level one, decide which to keep
   before going on.

   ```sh
   claude mcp get engram
   codex mcp get engram
   ```

2. Install. Homebrew asks you to trust third-party formulas; this trusts only this one, not the whole tap.
   The tap installs its latest version, so compare `engram version` with the tested one above.

   ```sh
   brew tap gentleman-programming/tap
   brew trust --formula gentleman-programming/tap/engram
   brew install gentleman-programming/tap/engram
   engram version
   ```

3. Approve the server in each client. The registrations are already in the repository.

   | Client | File | How to approve |
   |---|---|---|
   | Claude Code | `.mcp.json` | Run `claude --permission-mode default` in the repository and choose "Use this MCP server". The preselected option is "Continue without using this MCP server" |
   | Codex | `.codex/config.toml` | Run `codex` in the repository and trust the project. This is saved in `~/.codex/config.toml`. Trusting the main checkout also covers its worktrees |
   | Cursor | `.cursor/mcp.json`, a link to `.mcp.json` | Run `cursor-agent` in the repository, trust the folder and approve `engram` and `codegraph` |
   | Antigravity | `.agents/mcp_config.json`, a link to `.mcp.json` | Run `agy` in the repository. Trust the folder if it asks, and allow the tools when it asks |

4. Check it: `/mcp` inside Claude Code, `codex mcp get engram`, `cursor-agent mcp list` and `engram doctor`.
   `agy mcp list` shows only user-level servers, so ask Antigravity which tools it has instead.

Cursor and Antigravity also ask before an agent calls a tool. Without a person to answer, as in `cursor-agent -p` or
`agy -p`, they reject the call.

After opening `agy`, wait until `/mcp` lists `engram`. In one test, a prompt sent two seconds after opening it got the
answer that Engram was not loaded.

Do not run `engram setup`: it registers Engram for every project on the machine.

### When Claude Code does not ask

Claude Code starts the server without asking in some modes. Checked on 2026-12-26 in this repository, already
trusted and with no saved approval:

| How Claude Code starts | Asks | Starts Engram |
|---|---|---|
| Interactive, `--permission-mode default` | Yes | Not before you answer |
| Interactive, `--permission-mode bypassPermissions` | No | Yes |
| `claude -p` | No | Yes |

The [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp), read on 2026-12-26, describes both
exceptions. Bypass mode skips the question when `skipDangerousModePermissionPrompt` is set in user or managed
settings, as it was in this check. A tool that launches Claude Code, such as Orca, may use bypass mode.

- **"Pending approval" while Engram works:** `claude mcp get engram` shows the saved approval, not the current
  session. A session that skipped the question saves none. Use `/mcp` to see the session.
- **Risk:** in these modes, a repository's `.mcp.json` can start programs on your machine without asking. Read
  that file before opening a repository you do not trust.

## How it behaves here

- **Tools:** `--tools=core` exposes six: save, search, read, timeline, context and update. No lifecycle hooks
  are installed, so nothing is captured automatically; agents save only when they call `mem_save`.
- **Project name:** taken from the `origin` remote, then stored in `.git/engram-project-identity.json`. Linked
  worktrees share it, so no committed Engram config is needed.
- **Network:** Engram documents no telemetry. Its daily update check, which sends `GITHUB_TOKEN` to GitHub
  if set, is disabled for the MCP servers. In your own shell, set `ENGRAM_NO_UPDATE_CHECK=1`.
- **Remote sync:** off, and it stays off. Do not run `engram cloud` or commit the output of `engram sync`.
- **Projects are a filter, not a security boundary.** Default searches return only the current project, but any
  local agent can read another project's note by ID or by naming that project. Never save secrets.

## Back up, reset, remove

```sh
# Back up and restore. The file holds every note in plain text; keep it outside the repository.
engram export ~/engram-backup.json --project aws-cheapest-backend-ever
engram import ~/engram-backup.json

# Reset: permanently delete this project's notes only
engram delete project aws-cheapest-backend-ever --hard

# Remove the tool
brew uninstall engram
brew untrust --formula gentleman-programming/tap/engram
brew untap gentleman-programming/tap
```

The database is in `~/.engram` and survives the uninstall. Deleting that folder erases the notes of **all**
projects. `.git/engram-project-identity.json` can be deleted too.

## Without Engram

Nothing else changes. Decline the server, or leave Engram uninstalled: the client reports that `engram` failed
to start and the session continues. Use the repository, its issues and its PRs, which are the source of truth
in any case.

## Evidence

Run on 2026-12-26 with synthetic notes in a temporary `ENGRAM_DATA_DIR`. Steps 2 and 3
share one Claude session; every other agent step was a new session with a new Engram process. No `engram mcp`
process was running before step 2 or before step 4, so the notes survived a restart.

| # | Session | Call | Result |
|---|---|---|---|
| 1 | Codex, worktree 1 | `mem_save` note A | `"id":1,"project":"aws-cheapest-backend-ever","project_source":"git_remote"` |
| 2 | Claude, worktree 1 | `mem_search` "widget cache token" | `[1] #1 (decision) — SYNTHETIC-A codex decision`, `sync_id` `obs-c5ddb8655704c063`, same as step 1 |
| 3 | Claude, worktree 1 | `mem_save` note B | `"id":2,"sync_id":"obs-149622b4b8fe6530"` |
| 4 | Codex, worktree 2 | `mem_search` "gadget queue token" | `[1] #2 (decision) — SYNTHETIC-B claude decision`, `sync_id` `obs-149622b4b8fe6530`, same project |
| 5 | Claude and Codex, unrelated repository | `mem_search` for A and B, `mem_context` | `"project":"unrelated-project"`, `No memories found`, `No previous session memories found.` |
| 6 | MCP client, unrelated repository | `mem_get_observation` with `id: 1` | Returns note A: the limit described above |
| 7 | CLI, second database | export, import, search, `delete project --hard`, search | 2 notes restored, then `No memories found` |
| 8 | Claude and Codex, `engram` command missing | Plain prompt | Both answered; Claude reported `"status":"failed"` for the server |

How the clients were started matters:

- The Claude sessions above loaded this repository's `.mcp.json` through `--mcp-config`.
- The Codex sessions above got the same server definition through `-c` flags. Later, with the main checkout
  trusted, a Codex session in worktree 1 loaded `.codex/config.toml` without flags and `mem_context` returned
  `"project":"aws-cheapest-backend-ever"`.
- After the merge, an interactive Claude session in bypass mode loaded `.mcp.json` directly, saved a real note
  (`"id":1,"sync_id":"obs-876a359fee83e988"`) and found it with `mem_search`. A new Codex session, without flags,
  found the same `sync_id`. Saving from Codex without flags was not tested.

On the same day, after the owner approved the server and the tool call, interactive sessions of Cursor
(2026.12.23) and Antigravity (1.6.4) each found a note saved by Claude.

Not tested: accepting Claude's approval prompt, a machine reboot, Linux, Windows and separate clones.
Engram documents that separate clones do not share an identity binding; they get the same project name only if
their remote has the same repository name.
