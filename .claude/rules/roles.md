# Roles

⚠ **`MUST` = required, `SHOULD` = default, `MAY` = optional.**

⚠ **This file is the owner of how work is split across sessions.** ⚠ **It is optional**: a project that
runs one issue in one session (`loop-controller` alone) never reads it and loses nothing.

⚠ **Where it came from, and how far that goes.** ⚠ **It was written from one project, `my-os`
(a hobby OS), and it has run in that one project only.** ⚠ **That is below this repository's own bar**
(README §3). ⚠ **It is here as an exception, and README §3 says so.** ⚠ **Nothing below was observed
anywhere else.** ⚠ **A second project running it is what moves it out of the exception row; adopting it
is not that.**

## Why it exists

⚠ **Grounds: with more than one session working at once, three things happen that one session
never sees.**

```text
two sessions take the same issue          -> one of them wasted, and the PRs collide
two sessions edit the same file           -> the later merge is a rebase round trip
a session ends with a process still running -> the host keeps running something nobody owns
```

⚠ **Each has a script and a check. None is a matter of being careful.**

## The roles

| Role | Does | Never does |
|---|---|---|
| **Owner** | decides design, permissions, and changes to the rules; approves merges when `MERGE_AUTHORITY=owner` | works the queue |
| **PM** | turns the owner's decisions into issues; is where escalations arrive | merges, or writes code |
| **Dispatcher** | claims an issue, checks overlap, briefs a worker, takes the worker's PR, asks the reviewer, merges when allowed | edits the rules; reviews its own dispatch |
| **Worker** | one issue, one branch, one PR, in its own worktree | claims or releases an issue; merges; comments on the PR; asks the reviewer |
| **Reviewer** | reads a PR cold, and answers with one verdict line | edits code; merges; touches labels |

⚠ **The same session may fill more than one role in a small project** (a PM that is also the
dispatcher). ⚠ **What it may not do is review its own work**, which is `change-review` § 0 whatever the
roles.

⚠ **my-os's names, for anyone reading its records:** Middle PM = Dispatcher, lane = Worker,
review role = Reviewer.

## ⚠ Who may merge

⚠ **`MERGE_AUTHORITY` in [`.claude/roles.conf`](../roles.conf). The default is `owner`, and it is
the only value the rest of this template assumes.**

| `owner` (default) | `dispatcher` |
|---|---|
| The merge is the one human gate (`loop-controller` § 7). The owner approves **one head SHA**. | The reviewer's verdict on **one head SHA** is the gate. The owner is not asked at the merge. |
| `pr-merge.sh` needs `review: merge-ok` for the head **and** `--owner-approved <sha>` equal to it. | `pr-merge.sh` needs `review: merge-ok` for the head. |

⚠ **Both bind the permission to one SHA, and both end in `gh pr merge --match-head-commit`.**
⚠ **Grounds** (`git.md`): what was read is what was approved; a commit pushed after is not read.
⚠ **Both refuse a PR whose CI is not entirely green, or did not run.**

⚠ **What `dispatcher` costs, stated so nobody picks it by accident.**

- ⚠ **The human gate moves from "this merge" to "the rules the reviewer judges by".** ⚠ **A wrong rule
  now merges unasked.** ⚠ **The owner's attention goes to design, permissions and rules, never to the
  merge.**
- ⚠ **`--owner-approved` is a statement by the caller.** ⚠ **Nothing proves the owner said it.** ⚠ **The
  wall is that it must equal the head, and that `gh` refuses the merge if the head moved.**
- ⚠ **The reviewer's verdict comes from the same GitHub account as everything else.** ⚠ **It is told
  apart by shape only** (`pr-merge.sh`'s comment). ⚠ **That is a convention, not an identity.** ⚠ **Whoever
  merges confirms the verdict with the reviewer directly.**

⚠ **Choosing `dispatcher` is a decision recorded in `docs/adr/`, with who decided and when.**
⚠ **Never flip it in a PR that does something else.**

## Escalation: what goes up, what does not

⚠ **Default to deciding. Go up only for what cannot be walked back.**

| Goes up (to the PM, who decides whether the owner is asked) | Stays with the dispatcher |
|---|---|
| a design choice with real options (`status:needs-decision`) | assignment, how workers are started, the order of overlapping work |
| a permission, a secret, a refusal by the host | review round trips, sending a PR back |
| a change to the rules, `CLAUDE.md`, `.claude/`, labels, memory | merging a PR the reviewer cleared (when `MERGE_AUTHORITY=dispatcher`) |
| a failure on the default branch whose cause bears on an owner decision | small calls: a PR body fix, a branch name, one more check |

⚠ **Only the PM edits shared assets** (the rules, `CLAUDE.md`, skills, labels). ⚠ **A dispatcher with a
better idea sends it up as a proposal.**

## Execution queue

⚠ **The dispatcher keeps its work in one file** (`tmp/dispatch-queue.md`, untracked, overwritten at
each break). ⚠ **Starting a worker is the dispatcher's call; nothing starts one automatically.**

- ⚠ **At most `<FILL IN: the cap>` workers run at once.** ⚠ **The number lives here and nowhere else.**
- Three sections: **running** (issue, role, branch, started), **ready** (in the order to start), **waiting**
  (each with why: another PR to merge first, a decision pending, an overlapping worker).
- ⚠ **A queue name per job.** ⚠ **Jobs with the same name run one at a time.** ⚠ **Jobs with
  different names may run side by side up to the cap.**
  - `exclusive`: the job needs the whole machine; nothing else starts while it runs
  - `file:<path>`: jobs that touch the same file share a name (find them with `brief.sh --overlap`)
  - `parallel`: no conflicts; up to the cap
- When one ends (merged or dropped), look at **ready** from the top and start the next.

## Handoff state

⚠ **A dispatcher's context ends. Its state must not.** ⚠ **At each break it overwrites
`tmp/dispatch-state.md`** and the next one starts by reading it:

```text
now:        what is running (issues, PRs, workers)
waiting on: whom, for what
decided:    what the owner or PM decided since the last break (with the date)
next:       what to do first
```

⚠ **`tmp/` is untracked, so a decision recorded only there is lost with the machine.**
⚠ **A decision the owner made goes to `docs/adr/` as well.**

## Worker contract

⚠ **A worker is started by the dispatcher with `.claude/skills/dispatch/scripts/brief.sh`'s output.**
⚠ **The brief names this file; it does not restate it.**

- MUST: read `gh issue view N --comments` first.
- MUST: work in its own worktree, on the branch the brief names.
- MUST NOT: claim or release (the dispatcher holds the claim), merge, comment on the PR, ask the reviewer.
- MUST: for a fix, show the check failing **before** the change (the negative control).
- MUST: push only its own branch. ⚠ **Never `main`, never `--force`, never another branch.**
- MUST: when push or PR creation is refused, **stop**. ⚠ **Do not route around it.** Report the commit SHA and
  the refusal; the dispatcher opens the PR.

### Finishing

1. Write the PR body (`pr-open.sh --template` prints the skeleton; the headings are `loop-controller` § 6's).
2. Open it, as a draft: `pr-open.sh <sha> <branch> <issue> --body <file>`. ⚠ **Try `--dry-run` first.**
3. After a `fix` verdict, add commits on top of the head (never rebase) and run `pr-open.sh <sha> <branch> <issue> --update`.
4. ⚠ **A rebase onto the default branch needs a new branch `<branch>-v2` and a new PR; the old one is closed
   by the dispatcher.** ⚠ **No force push, ever.**

### Before finishing

⚠ **Grounds: a worker that ends with a waiting loop or a long run still going leaves something the host
keeps running and nobody owns.** ⚠ **Stop what you started** before the report: waiting loops, long
runs, anything holding a shared resource.

⚠ **The `SubagentStop` hook (`hooks/subagent-leftovers.sh`) refuses to let a worker end while anything
is left, and lists it.** ⚠ **It stops nothing.** ⚠ **The report still ends with these three outputs**, which the
dispatcher reads before removing the worktree:

```bash
git status --short --ignore-submodules=none
git submodule status
.claude/tools/worker-leftovers.sh <the worker's worktree>   # nothing printed = nothing left
```

## Reviewer contract

- ⚠ **Reads cold: the issue and the diff, again every time.** ⚠ **The author's account of the change is
  not grounds for a verdict.** (`change-review` § 0)
- ⚠ **Answers with one PR comment whose FIRST line is exactly one of**

  ```text
  review: merge-ok <40-hex head sha>
  review: fix <sha>
  review: merge-ok-after-fix <sha>
  ```

  ⚠ **Only `merge-ok` merges, and only the sha it names.** `merge-ok-after-fix` says the fix left is small (wording,
  a comment), ⚠ **never anything that changes behaviour or a check**; ⚠ **the head with the fix still needs its own
  `merge-ok`.** ⚠ **The sha is the head that was read.**
- From line 2: what to fix (`file:function`, what happens; no line numbers), and any overlap with another
  open PR ("which should go first" is the dispatcher's call).
- ⚠ **Never edits, commits, pushes, merges or relabels.** ⚠ **The only thing it writes is that comment.**

## ⚠ Never put into the template

```text
the domain's machinery   emulators, seats, execution slots, the host's load
a second reviewer's verdicts counting toward a merge
a tool that acts on a project's issues without a claim
```

⚠ **Each is a claim only one project can make** (README §3). ⚠ **A project that needs one writes
its own file here and lists it in `rules/README.md`.**
