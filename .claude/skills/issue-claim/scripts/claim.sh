#!/usr/bin/env bash
# Check, take and release an issue, from inside a worktree of this repository.
#
#   claim.sh check   N           is anybody already on it? (read-only)
#   claim.sh claim   N           take it: local lock first, then the GitHub label and a comment
#   claim.sh release N [reason]  give it up; a reason is also posted to the issue
#   claim.sh list                the local locks
#   claim.sh prune               drop locks whose worktree no longer exists
#
# The local lock is `issue-claims/N` in git's common directory (one for ALL worktrees of a clone).
# `mkdir` is atomic, so exactly one of those worktrees can take it.
# ⚠ Other clones (on this machine too), other machines and cloud sessions cannot see it: the label is what stops them.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
top=$(git rev-parse --show-toplevel)
conf=$top/.claude/roles.conf
[[ -f $conf ]] && . "$conf"
LABEL=${CLAIM_LABEL:-status:in-progress}
MARK=issue-claim:

die() { echo "claim: $*" >&2; exit 1; }
warn() { echo "claim: $*" >&2; }

common=$(git rev-parse --path-format=absolute --git-common-dir)
dir="$common/issue-claims"
me=$(basename "$top")
branch=$(git branch --show-current || true)
branch=${branch:-"(detached)"}

# ⚠ A leading zero would make 012 and 12 two different locks.
need_num() { [[ ${1-} =~ ^[1-9][0-9]*$ ]] || die "give an issue number (no leading zero)"; }

# git lists a vanished directory until `git worktree prune`, so check the directory too.
# ⚠ Take the list into a variable first: `grep -q` closing the pipe early makes git die of SIGPIPE,
#   pipefail turns that into a false, and a live lock reads as stale.
live_worktree() {
  [[ -n $1 && -d $1 ]] || return 1
  local wts
  wts=$(git worktree list --porcelain) || return 1
  grep -qxF "worktree $1" <<< "$wts"
}

# owner file, one line: worktree path <TAB> branch <TAB> time
read_owner() {
  o_path= o_branch= o_time=
  [[ -f $dir/$1/owner ]] && IFS=$'\t' read -r o_path o_branch o_time < "$dir/$1/owner" || true
}

has_label() { [[ ,$1, == *,"$LABEL",* ]]; }

# state<TAB>title<TAB>labels. ⚠ Stops if gh fails: an unknown state is not "free".
issue_info() {
  gh issue view "$1" --json state,title,labels \
    --jq '[.state, .title, ([.labels[].name] | join(","))] | @tsv' \
    || die "gh issue view $1 failed (network or auth)"
}

cmd_check() {
  local n=$1 rc=0 info state title labels
  read_owner "$n"
  if [[ ! -d $dir/$n ]]; then
    echo "local:  no lock"
  elif [[ -z $o_path ]]; then
    echo "local:  locked, but no owner yet (another worktree may be taking it right now)"; rc=1
  elif [[ $o_path == "$top" ]]; then
    echo "local:  this worktree ($me) holds it ($o_time)"
  elif live_worktree "$o_path"; then
    echo "local:  $(basename "$o_path") holds it ($o_branch, $o_time)"; rc=1
  else
    echo "local:  stale lock ($o_path no longer exists). \`prune\` clears it"; rc=1
  fi

  info=$(issue_info "$n")
  IFS=$'\t' read -r state title labels <<< "$info"
  echo "issue:  #$n $title ($state, labels: ${labels:-none})"
  [[ $state == OPEN ]] || { echo "        closed"; rc=1; }
  if has_label "$labels" && [[ $o_path != "$top" ]]; then
    echo "        \"$LABEL\" is set (with no local lock, somebody in another clone, on another machine or in the cloud has it)"; rc=1
  fi
  gh issue view "$n" --json comments \
    --jq "[.comments[] | select(.body | startswith(\"$MARK\"))] | last | select(. != null) | \"        last record: \(.createdAt) \(.body)\"" \
    || warn "could not read the comments"

  local prs
  prs=$(gh pr list --state open --limit 100 --json number,title,headRefName,body) \
    || die "gh pr list failed"
  prs=$(jq -r --arg re "#$n\\b" '.[] | select((.title + "\n" + .body) | test($re)) | "\(.number)\t\(.headRefName)\t\(.title)"' <<< "$prs")
  if [[ -n $prs && $o_path == "$top" ]]; then
    # ⚠ Our own PR on an issue we hold (a staged issue's earlier PR) is no reason to stop.
    echo "PR:     an open PR points at this issue (this worktree holds it, so for reference)"
    sed 's/^/        #/' <<< "$prs"
  elif [[ -n $prs ]]; then
    echo "PR:     an open PR points at this issue"
    sed 's/^/        #/' <<< "$prs"; rc=1
  else
    echo "PR:     none"
  fi

  # Branches usually look like fix/234-... Match "/N-" or "/N" at the end; ⚠ matching `[-_]` too
  # would find 64 inside x86_64. For reference only: the number can match by accident.
  local re="/$n(-|\$)" wts brs
  wts=$(git worktree list | grep -E "$re" || true)
  brs=$(git branch -a --format='%(refname:short)' | grep -E "$re" || true)
  [[ -n $wts ]] && { echo "worktree: contains the number (for reference)"; sed 's/^/        /' <<< "$wts"; }
  [[ -n $brs ]] && { echo "branch: contains the number (for reference; remote ones are as old as your last fetch)"; sed 's/^/        /' <<< "$brs"; }

  [[ $rc == 0 ]] && echo "result: free to start" || echo "result: STOP and ask the user"
  return $rc
}

cmd_claim() {
  local n=$1 info state title labels ok=1 tmp
  info=$(issue_info "$n")
  IFS=$'\t' read -r state title labels <<< "$info"
  [[ $state == OPEN ]] || die "#$n is closed"
  if has_label "$labels" && [[ ! -d $dir/$n ]]; then
    die "#$n has \"$LABEL\" but there is no local lock (somebody in another clone, on another machine or in the cloud may have it)"
  fi

  mkdir -p "$dir"
  if mkdir "$dir/$n" 2>/dev/null; then
    # ⚠ Write owner to a temp file and mv it: another worktree must never read a half-written owner.
    tmp=$(mktemp "$dir/.owner.XXXXXX")
    printf '%s\t%s\t%s\n' "$top" "$branch" "$(date -Iseconds)" > "$tmp"
    mv "$tmp" "$dir/$n/owner"
    echo "local:  took #$n ($me)"
  else
    read_owner "$n"
    [[ -n $o_path && $o_path == "$top" ]] \
      || die "#$n is held by ${o_path:+$(basename "$o_path")} (${o_branch:-owner still being written}, $o_time)"
    # A retry: the GitHub half may have failed last time, so go on to the label and the comment.
    echo "local:  this worktree already holds #$n. Checking the GitHub half"
  fi

  local names
  names=$(gh label list --limit 200 --json name --jq '.[].name') || names=
  if ! grep -qxF "$LABEL" <<< "$names"; then
    gh label create "$LABEL" >/dev/null || warn "could not create the label \"$LABEL\""
  fi
  gh issue edit "$n" --add-label "$LABEL" >/dev/null || { warn "could not add the label"; ok=0; }
  # ⚠ A retry must not comment twice: skip when the last record is already ours.
  local last
  last=$(gh issue view "$n" --json comments \
    --jq "[.comments[] | select(.body | startswith(\"$MARK\"))] | last | select(. != null) | .body") || last=
  if [[ $last == "$MARK $me started"* ]]; then
    echo "GitHub: the record is already there"
  else
    gh issue comment "$n" --body "$MARK $me started (branch $branch)" >/dev/null || { warn "could not comment"; ok=0; }
  fi
  if [[ $ok == 1 ]]; then
    echo "GitHub: \"$LABEL\" is set and the record is posted"
  else
    echo "GitHub: part failed. The lock is local only, so other clones and machines cannot see it. Fix it, then run: $0 claim $n"
    return 1
  fi
}

# ⚠ A label that stays makes every other session stop for good, so say how to remove it by hand.
remove_label() {
  if gh issue edit "$1" --remove-label "$LABEL" >/dev/null; then
    echo "GitHub: removed \"$LABEL\" from #$1"
  else
    warn "could not remove \"$LABEL\" from #$1. Run: gh issue edit $1 --remove-label $LABEL"
    return 1
  fi
}

cmd_release() {
  local n=$1 reason=${2-} ok=0
  [[ -d $dir/$n ]] || die "no local lock on #$n"
  read_owner "$n"
  [[ $o_path == "$top" ]] || die "#$n is held by ${o_path:+$(basename "$o_path")}. It cannot be released from this worktree"
  rm -r "$dir/$n"
  echo "local:  released #$n"
  remove_label "$n" || ok=1
  if [[ -n $reason ]]; then
    gh issue comment "$n" --body "$MARK $me released: $reason" >/dev/null || { warn "could not comment"; ok=1; }
  fi
  return $ok
}

cmd_list() {
  [[ -d $dir ]] || { echo "no locks"; return 0; }
  local d n s found=0
  for d in "$dir"/*/; do
    [[ -d $d ]] || continue
    found=1; n=$(basename "$d"); read_owner "$n"
    if [[ -z $o_path ]]; then s=" (owner still being written)"
    elif live_worktree "$o_path"; then s=""
    else s=" (stale: the worktree is gone)"; fi
    printf '#%s\t%s\t%s\t%s%s\n' "$n" "$(basename "${o_path:-?}")" "$o_branch" "$o_time" "$s"
  done
  [[ $found == 1 ]] || echo "no locks"
}

cmd_prune() {
  [[ -d $dir ]] || return 0
  local d n rc=0
  for d in "$dir"/*/; do
    [[ -d $d ]] || continue
    n=$(basename "$d"); read_owner "$n"
    [[ -z $o_path ]] && continue   # being taken right now. Never remove it
    live_worktree "$o_path" && continue
    rm -r "$d"
    echo "local:  removed the stale lock on #$n ($o_path)"
    remove_label "$n" || rc=1
  done
  return $rc
}

case ${1-} in
  check)   need_num "${2-}"; cmd_check "$2" ;;
  claim)   need_num "${2-}"; cmd_claim "$2" ;;
  release) need_num "${2-}"; cmd_release "$2" "${3-}" ;;
  list)    cmd_list ;;
  prune)   cmd_prune ;;
  *)       sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
