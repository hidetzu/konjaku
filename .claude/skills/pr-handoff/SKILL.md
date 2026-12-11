---
name: pr-handoff
description: From a worker's commit to a merged PR - open it (pr-open.sh), take it, ask the reviewer, merge when allowed (pr-merge.sh), and tidy up. Use when a worker reports a commit, when the reviewer answers, and ⚠ before ever typing git push, gh pr create or gh pr merge by hand. Belongs to the roles layer (rules/roles.md).
---

# From a worker's commit to a merge

⚠ **This belongs to the roles layer** ([`rules/roles.md`](../../rules/roles.md)): optional, run in one project only.
Typed by hand a merge is 5 to 8 commands in an order that is easy to get wrong, so two scripts hold it. ⚠ **The order is
here, and `roles.md` points to it.**

Run from a worktree's root, one command each, path written out (`S=…; $S/…` makes a compound command). Needs `gh`
(logged in) and `jq`. Both scripts take `--dry-run`: run the read-only parts and print the rest. ⚠ **Use it the first
time, and whenever unsure.**

## Rules the scripts hold to

- ⚠ **No force push.** Commits added on a PR's head go to the same branch by fast-forward (`--update`), same PR. Only
  a rebase onto the default branch gets a new branch `<branch>-v2` and a new PR; the old PR is closed with a comment.
- ⚠ **Never push to the default branch directly.**
- ⚠ **Merge permission covers the one head SHA it was given** ([`rules/git.md`](../../rules/git.md)). ⚠ **Any new
  commit voids it.**
- ⚠ **Never merge on CI that is red or pending.** No checks at all is reported, not counted as green.

## 1. Receive: the worker's PR

A worker finishes by running `pr-open.sh` itself (`rules/roles.md`, "Finishing"). Its report carries the PR number and the
head SHA. Look at the PR (`gh pr view M`, `gh pr diff M --name-only`): the headings, the last line, the checks table,
conflicts. If it is complete, ask the reviewer; if not, send it back to the same worker (1b).

The dispatcher runs `pr-open.sh` only when the worker's push or PR creation was **refused** (the report has the SHA and the
refusal).

```bash
./.claude/skills/pr-handoff/scripts/pr-open.sh <sha> <branch> <issue> --body tmp/pr-<issue>.md [--title "..."] [--label L] [--dry-run]
```

- `pr-open.sh --template` prints the body skeleton. ⚠ **Without the required headings (`PR_REQUIRED_HEADINGS`, `loop-controller`
  § 6's four) and a last line `Closes #N` or `Refs #N`, it opens nothing.**
- It fetches, then stops if the remote already has `<branch>` (and says `--update` or `-v2`), and runs `git merge-tree` against
  `origin/<default>` and stops on a conflict.
- Labels come from the issue minus `status:*`. The title is Conventional Commits; the default is the commit's subject.
- It ends with `PR #M  head <40-hex sha>`. ⚠ **That sha is what the merge uses.**

## 1b. After "fix"

The worker adds commits on top of the head (no rebase) and runs:

```bash
./.claude/skills/pr-handoff/scripts/pr-open.sh <new sha> <branch> <issue> --update [--dry-run]
```

If the remote tip is an ancestor of the new sha, it fast-forwards and opens no PR; ⚠ it looks for an open PR first and does
not push if there is none. If it is not an ancestor (a rebase), it stops: use `<branch>-v2`, close the old PR. Ask the reviewer
again with the new head's SHA.

## 2. Merge

```bash
./.claude/skills/pr-handoff/scripts/pr-merge.sh <PR> <head sha> [--owner-approved <sha>] [--issue N] [--worker-worktree <path>] [--dry-run]
```

⚠ **Who may merge is `MERGE_AUTHORITY` in `.claude/roles.conf`** (`rules/roles.md`, "Who may merge"). It stops, changing
nothing, unless:

- `owner`: `--owner-approved` names the head SHA the owner approved in this run. ⚠ **A statement, not proof; the wall is the match with the head.**
- `dispatcher`: the last `review:` line on the PR is `merge-ok` for exactly this head, or `merge-ok-after-fix` for an ancestor of it
  (then the diff since is printed; ⚠ **look that it stayed inside the fix**). `fix` or no verdict stops it.
- either: the PR is OPEN and targets the default branch; the head equals what was passed; CI is entirely green; this worktree is on its own branch,
  clean, and can fast-forward; `--worker-worktree` is a worktree whose HEAD is this PR's head.

Then, in order: `gh pr merge --squash --match-head-commit`; confirm MERGED (else stop, keeping the branch); delete the remote branch
(if GitHub did not); `git fetch --prune`; fast-forward this worktree; remove the worker's worktree after checking it (changes
remaining, a live lock held by a process other than this session, or a process running inside it all keep it); delete the
local branch only if its tip is the PR's head; `claim.sh release N`.

Whatever fails after the merge does not stop the rest. What is left is listed at the end, exit 1. If the worker was still
running, rerun later with the same PR and sha and only `--worker-worktree`.

⚠ **Stopped before the merge: carry on by hand from the message** (nothing before it changed).
