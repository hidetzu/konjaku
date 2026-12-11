#!/usr/bin/env bash
# Squash-merge a PR that is allowed to merge, then tidy up (from the merging session's worktree).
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
# ⚠ Who may merge is MERGE_AUTHORITY in .claude/roles.conf (rules/roles.md):
#   owner       needs --owner-approved <sha> equal to the head
#   dispatcher  needs a reviewer verdict line on the PR for this head (below)
# ⚠ Either way: CI must be entirely green (not one pending), and the head must equal what was approved.
#
# Reviewer verdict: the FIRST line of a PR comment, matching
#   ^review: (merge-ok|fix|merge-ok-after-fix) <40 hex>$
# Everyone is the same GitHub account, so the author cannot tell comments apart; the shape does.
# The LAST such line wins. merge-ok must name this head. merge-ok-after-fix may name an ancestor of the head, and
# the diff since then is printed so the merging session can see it stayed inside what was asked.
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

info=$(gh pr view "$pr" --json state,headRefName,headRefOid,baseRefName \
  --jq '[.state, .headRefName, .headRefOid, .baseRefName] | @tsv') || die "gh pr view $pr failed"
IFS=$'\t' read -r state branch oid base <<< "$info"
case $state in
  OPEN) merged_before=0 ;;
  MERGED) merged_before=1; echo "pr-merge: #$pr is already MERGED. Skipping the merge and only tidying" >&2 ;;
  *) die "#$pr is $state" ;;
esac
[[ $base == "$MAIN" ]] || die "#$pr targets $base, not $MAIN"
[[ $oid == "$head"* ]] || die "#$pr's head is $oid, not $head (it moved after the approval)"
[[ $branch != "$MAIN" ]] || die "the head branch is $MAIN"

if ((!merged_before)); then
  # ── who may merge ──
  if [[ $AUTH == owner ]]; then
    [[ -n $approved ]] || die "MERGE_AUTHORITY=owner: pass --owner-approved <sha> (the SHA the owner approved in this run)"
    [[ $oid == "$approved"* ]] || die "the owner approved $approved but the head is $oid. ⚠ A new commit voids the approval: ask again"
    echo "pr-merge: owner approval named $approved (the caller's statement, held to the head by --match-head-commit)" >&2
  else
    # ⚠ Runs under --dry-run too, so one can see whether it would stop.
    verdicts=$(gh pr view "$pr" --json comments --jq '.comments[].body | split("\n")[0]') || die "gh pr view $pr --json comments failed"
    vline=$(grep -E '^review: (merge-ok|fix|merge-ok-after-fix) [0-9a-f]{40}[[:space:]]*$' <<< "$verdicts" | tail -1 || true)
    [[ -n $vline ]] || die "#$pr has no reviewer verdict (a comment whose first line is review: merge-ok <sha>)"
    read -r _ vkind vsha <<< "$vline"
    case $vkind in
      fix) die "#$pr's last verdict is fix ($vsha). Add the fixes and ask for review again" ;;
      merge-ok)
        [[ $vsha == "$oid" ]] || die "the merge-ok was for $vsha, but the head is $oid. Ask for review again" ;;
      merge-ok-after-fix)
        if [[ $vsha != "$oid" ]]; then
          git fetch --quiet origin "$branch" || die "git fetch origin $branch failed"
          git cat-file -e "$vsha^{commit}" 2> /dev/null || die "the verdict's $vsha is not here"
          git merge-base --is-ancestor "$vsha" "$oid" || die "the head $oid is not a descendant of the verdict's $vsha (it was rebased). Ask for review again"
          echo "pr-merge: commits added after the conditional verdict ($vsha). Check they stay inside what was asked:" >&2
          git diff --stat "$vsha" "$oid" >&2
        fi ;;
    esac
    echo "pr-merge: reviewer verdict $vkind $vsha" >&2
  fi

  # ── CI: ⚠ never merge on red or pending ──
  checks=$(gh pr view "$pr" --json statusCheckRollup \
    --jq '.statusCheckRollup[]? | [(.name // .context), (.status // "COMPLETED"), (.conclusion // .state // "")] | @tsv') \
    || die "gh pr view $pr --json statusCheckRollup failed"
  if [[ -z $checks ]]; then
    echo "pr-merge: note: the PR reports no checks at all. That is not green; it is absence" >&2
  else
    notok=$(awk -F'\t' '!(($2=="COMPLETED" || $2=="") && ($3=="SUCCESS" || $3=="SKIPPED" || $3=="NEUTRAL")) {print "  " $1 ": " $2 " " $3}' <<< "$checks")
    [[ -z $notok ]] || { printf '%s\n' "$notok" >&2; die "CI is not entirely green. Never merge on red or pending"; }
  fi
fi

# Before merging, look for reasons a later step would stop: a stop after the merge leaves the worktree,
# the local branch and the claim behind.
cur=$(git branch --show-current || true)
[[ -z $(git status --porcelain --untracked-files=no) ]] || die "changes remain in this worktree (${cur:-detached}). Clear them first"
[[ -n $cur ]] || die "this worktree is detached. Be on a branch so it can fast-forward afterwards"
[[ $cur != "$branch" ]] || die "this worktree is on the PR's own branch $branch. Merge from another worktree"
# ⚠ An ancestor of origin/<default> before the merge is one after it.
git merge-base --is-ancestor HEAD "origin/$MAIN" || die "$cur has local commits that are not on origin/$MAIN, so it cannot fast-forward"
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

if ((!merged_before)); then
  # gh refuses a short sha, so pass the 40 characters read from the PR.
  run gh pr merge "$pr" --squash --match-head-commit "$oid"

  if ((dry)); then
    echo "+ gh pr view $pr --json state   # stops unless MERGED"
  else
    merged=$(gh pr view "$pr" --json state --jq .state)
    [[ $merged == MERGED ]] || die "#$pr did not become MERGED ($merged). Leaving the branch and stopping"
  fi
fi

# If GitHub deleted it at merge time, do not.
if git ls-remote --exit-code --heads origin "refs/heads/$branch" > /dev/null; then
  run git push origin --delete "$branch"
fi
run git fetch --prune origin
run git merge --ff-only "origin/$MAIN"

# From here on, one failing does not stop the rest; what is left is listed at the end.
left=() worker_left=0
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
