---
name: issue-claim
description: Before starting an issue, check that no other worktree or clone, no other machine or cloud session, and no person has it, then take it; give it up when done. Use on "do #N", "start issue N", "pick up the next issue", before creating a branch or reading code, and again when a PR merges or an issue is dropped. Needs `gh` (logged in) and `jq`.
---

# Claim an issue

⚠ **This belongs to the roles layer** ([`rules/roles.md`](../../rules/roles.md)), which is optional and has run
in one project only. ⚠ **A project running one issue per session does not need it.**

⚠ **Two sessions on one issue means one of them is wasted and the PRs collide.** ⚠ **So check, and take it, before
starting.** The taking is one script, `scripts/claim.sh`. Grounds:

- ⚠ **The decision is an atomic lock.** `mkdir issue-claims/N` in git's common directory (one for all worktrees of
  a clone), so among them exactly one gets it. ⚠ **Another clone has its own `.git` and its own locks, even on the same
  machine: it is stopped by the label on GitHub, not by the lock.**
- ⚠ **The label on GitHub is what stops everybody else.** The local lock cannot be seen from another
  clone, another machine, a cloud session or a person. Every session is the same GitHub user, so an assignee says nothing;
  the comment names the directory and the branch (⚠ clones often share a directory name, so go by the branch).
- ⚠ **Never decide by broadcasting a message.** An idle session does not answer, and silence is not "nobody is on
  it". Two sessions that ask at once both start.

Run from inside the clone or worktree that will hold the claim: `S=.claude/skills/issue-claim/scripts/claim.sh`.

## 1. Check (read-only)

```bash
$S check N
```

It reports the local lock, whether the issue is open, the `CLAIM_LABEL`, the last `issue-claim:` comment, open PRs that
point at the issue, and (for reference) worktrees and branches whose name contains the number. `git fetch --prune` first
so the remote branches are current.

⚠ **If the last line says STOP, do not start.** Say who holds it and since when, and let the user decide: wait, take a
different issue, or take it over because it is stale. ⚠ **Never delete a lock or a label on your own judgment.**

## 2. Claim

```bash
$S claim N
```

Local lock first, then the label, then a comment `issue-claim: <worktree> started (branch <name>)`.

- ⚠ **Not getting the lock means someone else was first.** Stop, as in 1.
- ⚠ **If the GitHub write fails, only the local lock is left and the exit is 1.** Tell the user, fix it, run `claim` again
  (the lock is already yours, so only the GitHub half repeats).
- Be on a branch before claiming; a detached HEAD puts `(detached)` in the comment.

**When a dispatcher hands the issue to a worker** (`rules/roles.md`): the dispatcher claims from its own clone and
releases at merge or when it drops the issue, so that claim and release stay in one session. The worker never claims.

## 3. Release

- **PR merged:** `$S release N` (or `pr-merge.sh --issue N`). The issue itself closes through the PR's `Closes`.
- **Staged issue, several PRs:** an earlier PR carries `Refs`, not `Closes`, and does not release. The last one releases.
- **Dropped, or handed elsewhere:** `$S release N "reason"`. The reason is commented so the next session can read why.

Only the worktree or clone that took it can release it. ⚠ **If the label could not be removed, the script prints the command to
run by hand.** ⚠ **A label left behind stops every other session for good**, so remove it.

## Now and then

- `$S list`: the local locks; one whose worktree is gone is marked stale.
- `$S prune`: remove locks (and labels) whose worktree is gone. Only when asked, or after `check` hit a stale lock and the
  user said to clear it.

## What this does not cover

- ⚠ **Two clones or two machines claiming at nearly the same moment can both succeed**, because a label and a comment are not atomic. The
  earlier comment wins; the later one releases.
- ⚠ **A person who starts by hand is invisible** unless they set the label. `check` also looks at open PRs and branches
  to make up for it.
