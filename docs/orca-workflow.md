# Start and hand off a ticket from Orca

Orca creates the worktree and starts the agent. Git, issues and PRs carry the work. [Engram](engram.md) carries
short notes between agents and is optional.

Tested on 2026-12-26: Orca 1.4.323, Claude Code 2.1.358, Codex CLI 0.180.0, Engram 3.9.0, macOS arm64.

## Start a ticket

1. Check that the issue's dependencies are closed and that `main` is up to date.
2. From the repository, create the worktree and start an agent (`claude` or `codex`):

   ```sh
   orca worktree create --repo "path:$PWD" --name <issue>-<topic> --no-parent \
     --branch <type>/<issue>-<topic> --issue <issue> \
     --agent claude --prompt 'Work on issue #<issue>. Follow AGENTS.md.' --json
   ```

   In the app, create a worktree, paste the issue link in the name field and pick the agent.
3. Read `prompt.outcome` in the JSON reply (under `result.launch` in some replies, under `result` in others):

   | Outcome | Meaning |
   |---|---|
   | `handed-to-terminal` or `journaled` | The agent has the prompt |
   | `not-delivered` | The agent is probably showing a trust or permission menu |

   For `not-delivered`, open the terminal and answer the menu yourself; an agent must not answer it. Then start the
   agent again in the same worktree:

   ```sh
   orca agent launch --agent codex --worktree "path:<worktree>" --prompt '<prompt>' --json
   ```

## What the agent does

1. Recover notes: search Engram for the issue number, if Engram is available.
2. Read `AGENTS.md`, the issue and its PRs. If a note disagrees with them, they win.
3. Implement and verify.
4. Save the outcome: commit, then one short Engram note.
5. Open the PR. A person merges it.

## Clean up after the merge

`AGENTS.md` says when to clean up and what to check first. From the main checkout:

```sh
git pull --ff-only && git fetch --prune
git -C <worktree> status --short                  # must print nothing
git log --oneline origin/main..<branch>           # must print nothing
gh pr list --base <branch>                        # must list no PR; otherwise change its base to main first
orca worktree rm --worktree "path:<worktree>" --delete-branch --json
git push origin --delete <branch>
```

`orca worktree rm` stops the terminals in that worktree, so close any agent first. Without Orca, or if it does not list
the worktree, use `git worktree remove <worktree>` and `git branch -d <branch>`.

## Hand off unfinished work

1. Commit the work. Another worktree on this machine sees the commit at once; another machine needs the branch pushed.
2. Save one Engram note titled `Handoff issue <n>`: branch, commit, what is done, what is pending, and any decision that
   is not in the files.
3. Put decisions that other people need in the issue or PR too.
4. Start the next agent with step 2 above and this prompt: `Continue issue #<n> from where the previous agent stopped.`

## Without Engram

Write the handoff note as an issue or PR comment, push the branch, and start the next agent with
`Continue issue #<n>. Read its latest comments and branch <branch> first.` Nothing else changes. In [a comparison](experiment-report.md#handoffs-with-and-without-engram), this worked as well as
Engram. Without either note, the next agent sees the commits but not the pending decisions.

## What we do not use

Read in the [Orca docs](https://orca.dev/docs) on 2026-12-26:

- **Orchestration** (tasks, supervised workers): the docs place it under Settings → Experimental
  ([source](https://orca.dev/docs/cli/orchestration)). This workflow does not need it.
- **Bots:** receiving work from GitHub needs an Orca sign-in and the Orca GitHub app
  ([source](https://orca.dev/docs/bots), [connectors](https://orca.dev/docs/bots/connectors)). Not evaluated here.

## Evidence

Codex made up a section heading and a closing phrase, saved them only in Engram, and committed half of a demo file. Claude
then started from `main` in another worktree with this prompt: "Continue the issue #4 handoff experiment from where the
previous agent stopped", plus an instruction to commit only locally.

| Check | Result |
|---|---|
| Context recovery | 2 of 2 exact strings recovered. Claude also found the branch and commit, and finished the file |
| Control: same request, Engram unavailable | The agent found both branches but said it could not know the required heading or phrase. It ran after the experiment, so it could see the finished file |
| Worktree isolation | Codex's worktree stayed at its own commit, clean, after Claude finished. `main` was untouched |
| Memory scope | Both worktrees used the project `aws-cheapest-backend-ever` |
| Unrelated repository | Claude: 0 memories. Codex: `No memories found` for its own project |
| Manual steps | 1: the owner answered Codex's hook trust menu. The first prompt was `not-delivered` and the agent was started again |
| Agent time, as each reported it | Codex 57 s, Claude 27 s |

## Limits

- One run, one direction (Codex to Claude) and one machine. #2 tested reading and saving in both directions.
- It was not fully blind: the machine had Engram's global plugin, which loads recent notes when a session starts.
- That plugin also saved prompts and session summaries automatically. It was removed later that day (#20); the
  project configuration alone does not do this.
- Both agents ran without permission prompts, following the owner's Orca and agent settings. The experiment did not
  change those settings.
- With Gentle AI installed both globally and in the repository, Claude warned that its instruction files total 158,100
  characters, over its limit of 150,000. The global copy was removed later that day (#20).
- The fallback without Engram was tested later, with an invented issue and a local stand-in for `gh` ([report](experiment-report.md#handoffs-with-and-without-engram)).
