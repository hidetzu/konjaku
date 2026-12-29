---
name: dispatch
description: How a dispatcher hands an issue to a worker (an agent in its own clone) - check overlap, claim, draft the brief, add the substance, start the Agent. Use before starting any worker, on "hand #N to a worker", "run these in parallel". Belongs to the roles layer (rules/roles.md).
---

# Hand an issue to a worker

⚠ **This belongs to the roles layer** ([`rules/roles.md`](../../rules/roles.md)): ⚠ **not used when the shared rules it points to cannot be read.**
⚠ **It does not restate the worker's rules: the brief names `rules/roles.md` ("Worker contract") and the worker reads it.**
To add a rule, edit `roles.md`.

Run the scripts from the dispatcher's own clone. They need `gh` (logged in).

⚠ **One clone per session, side by side: `<dir>/<session>/<repository>`** (the same `<dir>` and the same last name for all).
⚠ **The overlap check finds the other clones by that shape.** A clone kept elsewhere is not looked at.

## 1. Check overlap

⚠ **Grounds: two workers on one file means the later merge is a rebase and a `-v2` branch.** So before starting one, list
the files the new job will probably touch and see whether any live worker or open PR already changes them.

```bash
.claude/skills/dispatch/scripts/brief.sh --overlap [FILE...]
```

With no files it reads `OVERLAP_FILES` in `.claude/roles.conf`: the files that even a one-line change tends to collide
on (an index, a table, a list of tests). ⚠ **That list is the project's to write.** It looks at the clones beside this one
that have the same origin (and at `.claude/worktrees/agent-*` of this clone, if there are any). For each it compares
against the merge-base with the default branch, including uncommitted changes and new files. It **skips** a worker whose
PR is merged or closed, and one idle past `--hours` (default 12), and **names those it skipped**. ⚠ **If there is nobody to compare it exits 1:
for the first worker that is expected; with a worker running it means the clones are not where it looks.** Open PRs: use
`gh pr list --state open` and `gh pr diff M --name-only`.

If something overlaps, decide the merge order. The later one starts after the earlier is on the default branch (then the
brief's SHA is the new one). If it is urgent, ask the earlier worker to take it.

Give each job a queue name (`brief.sh --queue`). ⚠ **Jobs with the same name run one at a time.**

- `file:<path>`: jobs that touch the same file share it
- `exclusive`: the job needs the whole machine; nothing else runs beside it
- `parallel`: no conflicts (the default)

## 2. Claim

```bash
.claude/skills/issue-claim/scripts/claim.sh check N
.claude/skills/issue-claim/scripts/claim.sh claim N
```

⚠ **A `check` that says STOP means do not hand it over.** After claiming, comment the worker's branch name on the issue
(it is decided in 3).

## 3. Draft the brief

```bash
.claude/skills/dispatch/scripts/brief.sh N --role design|code|test|docs [--queue NAME] [--type fix] [--name short] [--refs] > tmp/brief-N.md
```

It fetches, then prints what to read, the default branch's SHA, the branch `<type>/<N>-<short>`, the role, and the issue's
title and body. Role: **design** when the job is "look into it and propose" (read-only, the result is an issue);
**code** for a feature or a fix; **test** for test infrastructure or a test-only issue; **docs** for docs or skills.
`--refs` on a non-final stage of a staged issue.

## 4. Add the substance and start it

Under "From the dispatcher" add: what to do, the checks (which tier, `verify`), and when to report. ⚠ **Do not copy the
worker's rules in.** Give the worker its own clone, beside the others (see above), at the brief's SHA, and tell it
the path: ⚠ **it works only there.** Tell it where the shared rules are
too: they are not in this repository. A **design** worker only reads, so it needs no clone of its own.

When the worker reports, take its PR with [`pr-handoff`](../pr-handoff/SKILL.md).
