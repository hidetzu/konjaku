---
name: pr-handoff
description: From a worker's commit to a merged PR - open it (pr-open.sh), take it, ask the reviewer, merge when allowed (pr-merge.sh), and tidy up. Use when a worker reports a commit, when the reviewer answers, and ⚠ before ever typing git push, gh pr create or gh pr merge by hand. Belongs to the roles layer (rules/roles.md).
---

# From a worker's commit to a merge

⚠ **This belongs to the roles layer** ([`rules/roles.md`](../../rules/roles.md)), which this project runs.
Typed by hand a merge is 5 to 8 commands in an order that is easy to get wrong, so two scripts hold it. ⚠ **The order is
here, and `roles.md` points to it.**

Run from your own clone's root, one command each, path written out (`S=…; $S/…` makes a compound command). Needs `gh`
(logged in) and `jq`. Both scripts take `--dry-run`: run the read-only parts and print the rest. ⚠ **Use it the first
time, and whenever unsure.**

## Rules the scripts hold to

- ⚠ **No force push.** Commits added on a PR's head go to the same branch by fast-forward (`--update`), same PR. Only
  a rebase onto the default branch gets a new branch `<branch>-v2` and a new PR; the old PR is closed with a comment.
- ⚠ **Never push to the default branch directly.**
- ⚠ **Merge permission covers the one head SHA it was given** ([`rules/git.md`](../../rules/git.md)). ⚠ **Any new
  commit voids it.**
- ⚠ **Never merge on CI that is red or pending.** ⚠ **No checks at all, or only skipped ones, stops too.**
- ⚠ **A PR is opened as a draft.** ⚠ **Only `pr-merge.sh` takes it out of draft, right before the merge.** Do not type `gh pr ready` by hand.
- ⚠ **A branch is deleted only by `gh pr merge --delete-branch`.** ⚠ **If it is still there afterwards, it is reported, not removed another way.**
- ⚠ **Both scripts take the default branch as the target, and nothing else, unless `--base <branch>` names another.** ⚠ **It must
  be what the PR really targets, or they stop.** The verdict, the owner's approval and CI are asked for the same way.

## 1. Receive: the worker's PR

A worker finishes by running `pr-open.sh` itself (`rules/roles.md`, "Finishing"). Its report carries the PR number and the
head SHA. Look at the PR (`gh pr view M`, `gh pr diff M --name-only`): the headings, the last line, the checks table,
conflicts. If it is complete, ask the reviewer; if not, send it back to the same worker (1b).

⚠ **Look in the worker's clone too, before asking the reviewer.** Nothing else does: the merge script does not look there.

```bash
git -C <clone> status --short --ignore-submodules=none      # nothing printed = nothing uncommitted
git -C <clone> submodule status                             # no line starts with + or U
git -C <clone> rev-parse HEAD                               # the PR's head
.claude/tools/worker-leftovers.sh <clone>                   # nothing printed = nothing left running
```

If something is left, send it back to the worker: it stops what it started and commits what belongs in the PR. ⚠ **Do not stop
a process that is not yours.** ⚠ **No script removes a worker's clone.** Before anyone removes one, these four are run
again, and `git -C <clone> log --branches --not --remotes --oneline` and `git -C <clone> stash list` print nothing that is
still wanted (after a squash merge the PR's own commits are listed).

⚠ **If the push or the PR creation is refused, stop and report the SHA and the refusal.** ⚠ **No other role runs it instead, and
nobody goes on another way**: a refusal is for the owner to lift.

```bash
./.claude/skills/pr-handoff/scripts/pr-open.sh <sha> <branch> <issue> --body tmp/pr-<issue>.md [--base B] [--title "..."] [--label L] [--dry-run]
```

- `pr-open.sh --template` prints the body skeleton. Without the required headings (`PR_REQUIRED_HEADINGS` in `.claude/roles.conf`:
  what was checked, what worries us, what was found, how to revert) and a last line `Closes #N` or `Refs #N`, it opens nothing.
- A PR with no issue: give `none` for `<issue>` and end the body with `Issue: なし`. If only one of the two says so, it opens nothing.
- It fetches, then stops if the remote already has `<branch>` (and says `--update` or `-v2`), and runs `git merge-tree` against
  `origin/<base>` and stops on a conflict. A `--base` that is not on the remote stops it too.
- Labels come from the issue minus `status:*`. The title is Conventional Commits; the default is the commit's subject.
- The PR is a draft.
- It ends with `PR #M  head <40-hex sha>`. ⚠ **That sha is what the merge uses.**

## 1b. After "fix"

The worker adds commits on top of the head (no rebase) and runs:

```bash
./.claude/skills/pr-handoff/scripts/pr-open.sh <new sha> <branch> <issue> --update [--base B] [--dry-run]
```

If the remote tip is an ancestor of the new sha, it fast-forwards and opens no PR; ⚠ it looks for an open PR first and does
not push if there is none, or if that PR is not a draft (pushing there needs its own permission, `rules/git.md`). If it is not an ancestor (a rebase), it stops: use `<branch>-v2`, close the old PR. Ask the reviewer
again with the new head's SHA.

## 2. Merge

```bash
./.claude/skills/pr-handoff/scripts/pr-merge.sh <PR> <head sha> [--base B] [--owner-approved <sha>] [--issue N] [--dry-run]
```

⚠ **Who may merge is `MERGE_AUTHORITY` in `.claude/roles.conf`** (`rules/roles.md`, "Who may merge"). It stops, changing
nothing, unless:

- always: the last `review:` line on the PR is `merge-ok` for exactly this head. `fix`, `merge-ok-after-fix`, a line in another
  shape, or none stops it. ⚠ **The script reads a comment, which shows the shape and not who wrote it: confirm the verdict with
  the reviewer directly.**
- `owner`: also, `--owner-approved` names the head SHA the owner approved in this run. ⚠ **A statement, not proof; the wall is the match with the head.**
- `dispatcher`: the verdict is the gate, and the owner is not asked.
- always: the PR is OPEN and targets the default branch (or the `--base` given); the head equals what was passed; CI ran and is entirely green; no other
  open PR targets its branch (it would be closed); this clone or worktree is clean and has no commit that is not on
  `origin/<default>` (detached is fine; ⚠ **not on the PR's own commit**);
- with a `--base` other than the default branch: also, every workflow run for the head has finished (that branch has no ruleset
  to wait for the required checks).

⚠ **Into any branch it is a squash.** ⚠ **So do not use it for a PR that brings the default branch into another branch**: the
squash drops the ancestry, and the same changes conflict again next time. The base is never deleted, and this checkout
still moves to `origin/<default>`, not to the base.

Then, in order: `gh pr ready` if it is a draft; `gh pr merge --squash --match-head-commit --delete-branch`; confirm MERGED (else put
the draft back and stop); `git fetch --prune`; look whether the remote branch is gone; move this checkout to `origin/<default>`
(fast-forward on a branch, detached otherwise); delete the local branch only if its tip is the PR's head;
`claim.sh release N` with `--issue N` (⚠ **only from the clone that claimed it**; from another it is listed as left over).

Whatever fails after the merge does not stop the rest. What is left is listed at the end, exit 1. Running it
again with the same arguments only tidies.

⚠ **Stopped before the merge: nothing changed. Deal with what the message says and run it again.** ⚠ **Do not merge by hand around a
refusal.** If it says the state could not be read, look at the PR first: it may be merged, or out of draft.
