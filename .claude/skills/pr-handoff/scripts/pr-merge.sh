#!/usr/bin/env bash
# Squash-merge a PR that is allowed to merge, then tidy up (from the merging session's own clone or worktree).
#
#   pr-merge.sh <PR> <head sha> [--owner-approved <sha>] [--issue N] [--worker-worktree <path>] [--dry-run]
#
#   <head sha>          the PR's head. ⚠ A different head makes gh refuse (--match-head-commit)
#   --owner-approved    ⚠ required when MERGE_AUTHORITY=owner: the SHA the owner approved in this run.
#                       It is a STATEMENT by the caller, not proof; the wall is that it must equal the head
#   --issue N           after the merge, `claim.sh release N`. Not for an earlier PR of a staged issue
#   --worker-worktree   remove that worker's worktree, after checking it
#   --dry-run           runs the read-only parts and only prints the rest
#   An already MERGED PR skips the merge and only tidies (the second run, if a worker's worktree was left)
#
# ⚠ Every merge needs a reviewer verdict for this exact head AND CI that ran and is entirely green (not one pending,
#   not zero checks). MERGE_AUTHORITY in .claude/roles.conf (rules/roles.md) says whether the owner is asked too:
#   owner       also needs --owner-approved <sha> equal to the head
#   dispatcher  the verdict is the gate; the owner is not asked
#
# Reviewer verdict: the FIRST line of a PR comment, exactly
#   review: merge-ok <40 hex>
# ⚠ Only merge-ok merges. `fix`, `merge-ok-after-fix` and a line that starts with "review:" but has another shape all stop:
#   an approval covers one commit, so a fix added afterwards needs a new verdict for the new head.
# The LAST line that starts with "review:" is the one that counts.
# ⚠ A comment is a record, not an identity: everyone is the same GitHub account, so the shape says "this is a verdict",
#   not who wrote it. The merging session confirms it with the reviewer directly; this script cannot.
#
# A draft PR is taken out of draft right before the merge, after every check. If it then does not merge, it goes back to draft.
# The PR's branch is deleted by `gh pr merge --delete-branch` and by nothing else. If it is still there, it is listed, not removed.
set -euo pipefail

die() { echo "pr-merge: $*" >&2; exit 1; }
usage() { sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

top=$(git rev-parse --show-toplevel)
conf=$top/.claude/roles.conf
[[ -f $conf ]] && . "$conf"
MAIN=${DEFAULT_BRANCH:-main}
AUTH=${MERGE_AUTHORITY:-owner}
[[ $AUTH == owner || $AUTH == dispatcher ]] || die "MERGE_AUTHORITY must be owner or dispatcher: $AUTH"

dry=0 issue='' worker='' approved=''
pos=()
while (($#)); do
  case $1 in
    --dry-run) dry=1; shift ;;
    --issue) [[ $# -ge 2 ]] || usage; issue=$2; shift 2 ;;
    --owner-approved) [[ $# -ge 2 ]] || usage; approved=$2; shift 2 ;;
    --worker-worktree) [[ $# -ge 2 ]] || usage; worker=$2; shift 2 ;;
    -h|--help) usage ;;
    -*) die "unknown option: $1" ;;
    *) pos+=("$1"); shift ;;
  esac
done
[[ ${#pos[@]} -eq 2 ]] || usage
pr=${pos[0]} head=${pos[1]}
[[ $pr =~ ^[1-9][0-9]*$ ]] || die "give a PR number: $pr"
[[ -z $issue || $issue =~ ^[1-9][0-9]*$ ]] || die "give an issue number: $issue"
[[ $head =~ ^[0-9a-f]{7,40}$ ]] || die "give the head sha: $head"
[[ -z $approved || $approved =~ ^[0-9a-f]{7,40}$ ]] || die "--owner-approved needs a sha: $approved"

run() {
  if ((dry)); then printf '+ %q' "$1"; shift; printf ' %q' "$@"; echo; else "$@"; fi
}

# The value of $2 (HEAD, locked) in the block of worktree $1 of `git worktree list --porcelain`. 1 if there is no such line.
wt_field() {
  git worktree list --porcelain | awk -v w="worktree $1" -v k="$2" '
    $0==w{f=1;next} /^worktree /{f=0}
    f && ($0==k || index($0, k" ")==1){sub("^"k" ?",""); print; found=1}
    END{exit !found}'
}

# Fields after `state` in /proc/<pid>/stat, into f. Read after ") " so a space in comm does no harm.
read_stat() {
  local st
  { st=$(< "/proc/$1/stat"); } 2> /dev/null || return 1
  read -ra f <<< "${st##*) }"
}

# Is the pid in a lock reason ("... (pid N start S)") still the same process? start is field 22 (starttime),
# which tells a reused pid from the original.
lock_pid=''
lock_holder_alive() {
  local start=''
  lock_pid=''
  if [[ $1 =~ pid\ ([0-9]+)\ start\ ([0-9]+) ]]; then
    lock_pid=${BASH_REMATCH[1]} start=${BASH_REMATCH[2]}
  elif [[ $1 =~ pid\ ([0-9]+) ]]; then
    lock_pid=${BASH_REMATCH[1]}
  else
    return 1
  fi
  read_stat "$lock_pid" || return 1
  [[ -z $start || ${f[19]} == "$start" ]]
}

# Is $1 an ancestor of this script? ⚠ The merging session's own process locks every worker it started,
# so a live lock pid that is OUR ancestor says nothing about whether the worker is still running.
is_ancestor() {
  local p=$$
  while ((p > 1)); do
    [[ $p == "$1" ]] && return 0
    read_stat "$p" || return 1
    p=${f[1]}
  done
  return 1
}

# Processes whose cwd is inside the worker's worktree.
worker_procs() {
  local d c
  for d in /proc/[0-9]*; do
    c=$(readlink "$d/cwd" 2> /dev/null) || continue
    [[ $c == "$worker" || $c == "$worker"/* ]] || continue
    echo "  ${d#/proc/} $(tr '\0' ' ' < "$d/cmdline" 2> /dev/null | cut -c1-100)"
  done
}

# May the worker's worktree be removed? 0 yes, 1 changes remain, 2 the worker is still running.
# Ignored files (logs, build output) are not looked at; --force removes them.
worker_check() {
  local st sub bad reason procs
  st=$(cd "$worker" && git status --porcelain --ignore-submodules=none) || return 1
  sub=$(cd "$worker" && git submodule status) || return 1
  # Leading + (submodule HEAD differs from the record) or U (conflict). - (not initialised) loses nothing.
  bad=$(grep -E '^[+U]' <<< "$sub" || true)
  if [[ -n $st || -n $bad ]]; then
    echo "pr-merge: changes remain in $worker. Not removing it; look first" >&2
    [[ -z $st ]] || { echo "  git status --porcelain --ignore-submodules=none:"; sed 's/^/    /' <<< "$st"; } >&2
    [[ -z $bad ]] || { echo "  git submodule status:"; sed 's/^/    /' <<< "$bad"; } >&2
    return 1
  fi
  if reason=$(wt_field "$worker" locked) && lock_holder_alive "$reason" && ! is_ancestor "$lock_pid"; then
    echo "pr-merge: $worker is locked by a live process $lock_pid (not this session): $reason" >&2
    return 2
  fi
  procs=$(worker_procs)
  if [[ -n $procs ]]; then
    printf 'pr-merge: processes are running inside %s:\n%s\n' "$worker" "$procs" >&2
    return 2
  fi
  return 0
}

cd "$top"
claim=$top/.claude/skills/issue-claim/scripts/claim.sh
self=./.claude/skills/pr-handoff/scripts/pr-merge.sh

info=$(gh pr view "$pr" --json state,headRefName,headRefOid,baseRefName,isDraft,url \
  --jq '[.state, .headRefName, .headRefOid, .baseRefName, .isDraft, .url] | @tsv') || die "gh pr view $pr failed"
IFS=$'\t' read -r state branch oid base draft url <<< "$info"
case $state in
  OPEN) merged_before=0 ;;
  MERGED) merged_before=1; echo "pr-merge: #$pr is already MERGED. Skipping the merge and only tidying" >&2 ;;
  *) die "#$pr is $state" ;;
esac
[[ $base == "$MAIN" ]] || die "#$pr targets $base, not $MAIN"
[[ $oid == "$head"* ]] || die "#$pr's head is $oid, not $head (it moved after the approval)"
[[ $branch != "$MAIN" ]] || die "the head branch is $MAIN"

if ((!merged_before)); then
  # ── the reviewer's verdict, whoever may merge. ⚠ Runs under --dry-run too, so one can see whether it would stop ──
  verdicts=$(gh pr view "$pr" --json comments --jq '.comments[].body | split("\n")[0]') || die "gh pr view $pr --json comments failed"
  vline=$(grep -E '^review:' <<< "$verdicts" | tail -1 || true)
  [[ -n $vline ]] || die "#$pr has no reviewer verdict (a comment whose first line is review: merge-ok <sha>)"
  vline=${vline%"${vline##*[![:space:]]}"}
  # ⚠ A last verdict we cannot read must not fall back to an older merge-ok.
  [[ $vline =~ ^review:\ (merge-ok|fix|merge-ok-after-fix)\ ([0-9a-f]{40})$ ]] \
    || die "#$pr's last review line is not in the verdict's shape ($vline). Ask the reviewer to post it again"
  vkind=${BASH_REMATCH[1]} vsha=${BASH_REMATCH[2]}
  case $vkind in
    merge-ok) [[ $vsha == "$oid" ]] || die "the merge-ok was for $vsha, but the head is $oid. Ask for review again" ;;
    fix) die "#$pr's last verdict is fix ($vsha). Add the fixes and ask for review again" ;;
    *) die "#$pr's last verdict is $vkind ($vsha), and only merge-ok merges. Add the fix, then ask for a merge-ok on the new head" ;;
  esac
  echo "pr-merge: reviewer verdict $vkind $vsha" >&2

  # ── the owner's approval ──
  if [[ $AUTH == owner ]]; then
    [[ -n $approved ]] || die "MERGE_AUTHORITY=owner: pass --owner-approved <sha> (the SHA the owner approved in this run)"
    [[ $oid == "$approved"* ]] || die "the owner approved $approved but the head is $oid. ⚠ A new commit voids the approval: ask again"
    echo "pr-merge: owner approval named $approved (the caller's statement, held to the head by --match-head-commit)" >&2
  fi

  # ── CI: ⚠ never merge on red or pending, or when nothing ran ──
  checks=$(gh pr view "$pr" --json statusCheckRollup \
    --jq '.statusCheckRollup[]? | [(.name // .context), (.status // "COMPLETED"), (.conclusion // .state // "")] | @tsv') \
    || die "gh pr view $pr --json statusCheckRollup failed"
  [[ -n $checks ]] || die "#$pr reports no checks at all. That is not green; it is absence. Wait for CI, or find out why it did not run"
  notok=$(awk -F'\t' '!(($2=="COMPLETED" || $2=="") && ($3=="SUCCESS" || $3=="SKIPPED" || $3=="NEUTRAL")) {print "  " $1 ": " $2 " " $3}' <<< "$checks")
  [[ -z $notok ]] || { printf '%s\n' "$notok" >&2; die "CI is not entirely green. Never merge on red or pending"; }
  awk -F'\t' '$3=="SUCCESS"{found=1} END{exit !found}' <<< "$checks" || die "every check on #$pr was skipped, so CI verified nothing"

  # ⚠ Deleting the branch closes any open PR that targets it.
  stacked=$(gh pr list --base "$branch" --state open --json number --jq '.[].number') || die "gh pr list --base $branch failed"
  [[ -z $stacked ]] || die "open PR(s) target $branch and would be closed with it: #${stacked//$'\n'/, #}. Retarget them to $MAIN first (the diff changes, so they need a new review)"
fi

# Before merging, look for reasons a later step would stop: a stop after the merge leaves the worktree,
# the local branch and the claim behind.
cur=$(git branch --show-current || true)
[[ -z $(git status --porcelain --untracked-files=no) ]] || die "changes remain in this worktree (${cur:-detached}). Clear them first"
# A clone per session sits detached at origin/<default>; that is fine, and it is moved along afterwards.
# ⚠ An ancestor of origin/<default> before the merge is one after it.
git merge-base --is-ancestor HEAD "origin/$MAIN" \
  || die "${cur:-the detached HEAD} has commits that are not on origin/$MAIN, so it cannot move forward. Go to origin/$MAIN first; never merge from the PR's own commit"
if [[ -n $worker ]]; then
  if [[ -d $worker ]]; then
    worker=$(realpath "$worker")
    # ⚠ Take the list into a variable: `grep -q` closing the pipe early kills git with SIGPIPE under pipefail.
    wts=$(git worktree list --porcelain) || die "git worktree list failed"
    grep -qxF "worktree $worker" <<< "$wts" || die "$worker is not a worktree"
    [[ $worker != "$top" ]] || die "$worker is this session's own worktree"
    # ⚠ It must be THIS PR's worker (a reviewer's worktree must never be removed by mistake).
    worker_head=$(wt_field "$worker" HEAD || true)
    [[ $worker_head == "$oid" ]] || die "$worker's HEAD is ${worker_head:-?}, not the PR's head $oid. It is not this PR's worker"
    rc=0; worker_check || rc=$?
    ((rc != 1)) || die "stopped before the merge (nothing changed)"
    ((rc != 2)) || echo "pr-merge: merging, but leaving the worker's worktree" >&2
  else
    echo "pr-merge: the worker's worktree $worker is already gone" >&2
    worker=''
  fi
fi

# Is the PR merged now? 0 yes, 1 no, 2 unknown. ⚠ If this script took it out of draft and it did not merge, put it back:
# a PR out of draft is one step closer to a merge than anybody asked for.
undrafted=0
settle() {
  local st='' d=''
  IFS=$'\t' read -r st d < <(gh pr view "$pr" --json state,isDraft --jq '[.state, .isDraft] | @tsv' 2> /dev/null) || true
  case $st in
    MERGED) return 0 ;;
    OPEN)
      if ((undrafted)) && [[ $d != true ]]; then
        if gh pr ready "$pr" --undo > /dev/null; then echo "pr-merge: #$pr is back to draft" >&2
        else echo "pr-merge: ⚠ #$pr is OPEN and NOT a draft, and could not be put back. By hand: gh pr ready $pr --undo" >&2; fi
      fi
      return 1 ;;
    *) echo "pr-merge: ⚠ could not read #$pr's state (${st:-no answer}). It may or may not have merged, and may be out of draft. Look at it" >&2
      return 2 ;;
  esac
}
interrupted() {
  trap '' INT TERM HUP
  if settle; then echo "pr-merge: interrupted, but #$pr is MERGED. Run this again with the same arguments to tidy" >&2
  else echo "pr-merge: interrupted before #$pr merged" >&2; fi
  exit 1
}

if ((!merged_before)); then
  if ((!dry)); then trap interrupted INT TERM HUP; fi
  if [[ $draft == true ]]; then
    undrafted=1
    run gh pr ready "$pr" || { settle || true; die "could not take #$pr out of draft. Not merging"; }
  fi
  # gh refuses a short sha, so pass the 40 characters read from the PR.
  # ⚠ --repo keeps gh away from local branches. Without it, gh deletes the local branch FIRST, and when that fails
  #   (detached, or a worktree has it checked out) it leaves the remote one. The local branch is tidied below.
  mrc=0
  run gh pr merge "$pr" --squash --match-head-commit "$oid" --delete-branch --repo "${url%/pull/*}" || mrc=$?
  if ((dry)); then
    echo "+ gh pr view $pr --json state,isDraft   # stops unless MERGED, and puts a draft back"
  else
    # ⚠ gh can fail after the merge went through (deleting the branch, a lost answer), so ask the PR, not the exit code.
    settle || die "#$pr did not become MERGED (gh exit $mrc). Nothing was tidied"
    ((mrc == 0)) || echo "pr-merge: gh ended with $mrc, but #$pr is MERGED. Carrying on with the tidying" >&2
  fi
  trap - INT TERM HUP
fi

# From here on, one failing does not stop the rest; what is left is listed at the end.
left=() worker_left=0
run git fetch --prune origin || left+=("git fetch --prune origin")
if ((!dry)); then
  # ⚠ Only look. A branch that is still there stays until somebody allowed to delete it does so.
  rc=0; git ls-remote --exit-code --heads origin "refs/heads/$branch" > /dev/null || rc=$?
  case $rc in
    0) left+=("the branch $branch is still on the remote (not deleted here by any other means; ask the owner)") ;;
    2) ;;
    *) left+=("could not see whether $branch is still on the remote (git ls-remote exit $rc)") ;;
  esac
fi
if [[ -n $cur ]]; then run git merge --ff-only "origin/$MAIN"; else run git switch --quiet --detach "origin/$MAIN"; fi \
  || left+=("moving this worktree (${cur:-detached}) to origin/$MAIN")

if [[ -n $worker ]]; then
  rc=0; worker_check || rc=$?
  if ((rc == 0)); then
    if wt_field "$worker" locked > /dev/null; then
      run git worktree unlock "$worker" || rc=3
    fi
    # A worktree with an initialised submodule needs --force. worker_check showed nothing is lost.
    ((rc != 0)) || run git worktree remove --force "$worker" || rc=3
  fi
  if ((rc != 0)); then
    worker_left=1
    if ((rc == 2)); then
      left+=("the worker's worktree $worker (when the worker is done, run only: $self $pr $oid --worker-worktree $worker)")
    elif ((rc == 3)); then
      left+=("the worker's worktree $worker (see the git error above; then git worktree unlock / git worktree remove --force by hand)")
    else
      left+=("the worker's worktree $worker (look at the above; if not needed, git worktree unlock / git worktree remove --force)")
    fi
  fi
fi

# The local branch goes only if its tip is the PR's head (a squash merge needs -D).
if local_tip=$(git rev-parse --verify --quiet "refs/heads/$branch"); then
  if [[ $local_tip != "$oid" ]]; then
    echo "pr-merge: the local $branch is $local_tip, not the PR's head, so it stays" >&2
  elif ((worker_left)); then
    left+=("the local branch $branch (after removing the worker's worktree: git branch -D $branch)")
  elif ! run git branch -D "$branch"; then
    left+=("the local branch $branch (git branch -D $branch)")
  fi
fi

if [[ -n $issue ]]; then
  run "$claim" release "$issue" || left+=("the claim on #$issue ($claim release $issue)")
fi

if ((${#left[@]})); then
  echo "pr-merge: #$pr is merged (origin/$MAIN $(git rev-parse --short "origin/$MAIN")). Left over:" >&2
  printf '  - %s\n' "${left[@]}" >&2
  exit 1
fi
echo "pr-merge: tidied #$pr (origin/$MAIN $(git rev-parse --short "origin/$MAIN"))"
