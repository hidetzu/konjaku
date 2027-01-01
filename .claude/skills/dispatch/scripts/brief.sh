#!/usr/bin/env bash
# Draft the instruction for a worker, or check whether workers overlap (from the dispatcher's own clone).
#
#   brief.sh <issue> [--role design|code|test|docs] [--queue NAME] [--type T] [--name SHORT] [--closes | --refs]
#   brief.sh --overlap [--hours H] [FILE...]
#
#   --role    the worker's role (the dispatch skill, 3). Default: code
#   --queue   the execution queue's name (the dispatch skill, 1). Default: parallel. Same-named work runs one at a time
#   --type    Conventional Commits type for the branch. Default: fix for a `type:bug` issue, else feat
#   --name    the branch's short name. Default: the first 4 words of the title
#   --closes | --refs   the PR's last line (`Closes #N` or `Refs #N`). Default: Closes. Use --refs mid-way through a staged issue
#
# Prints: what to read, the default branch's SHA, the branch, the role, then the issue's title and body.
# The dispatcher adds the substance under "From the dispatcher" and hands it to an Agent. Writes nothing (fetch only).
#
# --overlap: do the live workers change the given files? It looks at the clones beside this one
# (`<dir>/<session>/<repository>`, same origin), and at this clone's worktrees `.claude/worktrees/agent-*`.
# With no files, it reads OVERLAP_FILES in .claude/roles.conf. For each worker it compares against the merge-base
# with the default branch, and includes uncommitted changes and new files. ⚠ It skips a worker whose branch or HEAD is
# the head of a merged or closed PR, and one idle for more than --hours (default 12), and names those it skipped.
# ⚠ With nobody to compare it stops (exit 1): that is not "no overlap". It only reads the other clones.
set -euo pipefail

die() { echo "brief: $*" >&2; exit 1; }
usage() { sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

top=$(git rev-parse --show-toplevel)
conf=$top/.claude/roles.conf
[[ -f $conf ]] && . "$conf"
MAIN=${DEFAULT_BRANCH:-main}

# "origin" of the clone in $1, without the spelling differences that do not matter.
origin_of() { local u; u=$(cd "$1" && git remote get-url origin 2>/dev/null) || return 1; u=${u%/}; echo "${u%.git}"; }

# Who could be working: <name> TAB <path> TAB <branch>. Another repository's clone comes out with `!` for a branch.
candidates() {
  local here_origin d name br
  here_origin=$(origin_of "$top") || die "this clone has no origin"
  for d in "${top%/*/*}"/*/"${top##*/}"; do
    [[ -e $d/.git && ! $d -ef $top ]] || continue
    name=${d%/*}; name=${name##*/}
    if [[ $(origin_of "$d") == "$here_origin" ]]; then br=$(cd "$d" && git branch --show-current); else br='!'; fi
    printf '%s\t%s\t%s\n' "$name" "$d" "${br:-detached}"
  done
  git worktree list --porcelain | awk '/^worktree / { wt = substr($0, 10); n = wt; sub(/.*\//, "", n) }
    n !~ /^agent-/ { next }
    /^branch / { b = $2; sub(/^refs\/heads\//, "", b); print n "\t" wt "\t" b }
    /^detached/ { print n "\t" wt "\tdetached" }'
}

overlap() {
  local hours=12 now name wt br head base last idx changed hit seen=0 f ended list
  local -a skipped=() done_=() other=()
  local -a files=()
  while (($#)); do
    case $1 in
      --hours) [[ $# -ge 2 && $2 =~ ^[0-9]+$ ]] || usage; hours=$2; shift 2 ;;
      -*) die "unknown option: $1" ;;
      *) files+=("$1"); shift ;;
    esac
  done
  cd "$top"
  if ((${#files[@]} == 0)); then
    # shellcheck disable=SC2206
    files=(${OVERLAP_FILES:-})
    ((${#files[@]})) || die "no files given and OVERLAP_FILES in .claude/roles.conf is empty"
  fi
  git fetch --prune origin
  # ⚠ A closed PR counts as ended too: a rebased-over `-v2` leaves the old one closed.
  ended=$(gh pr list --state all --limit 400 --json headRefName,headRefOid,state \
    --jq '.[] | select(.state != "OPEN") | .headRefName, .headRefOid') || die "gh pr list failed"
  now=$(date +%s)
  echo "files: ${files[*]}"
  list=$(candidates) || exit 1
  while IFS=$'\t' read -r name wt br; do
    [[ -d $wt ]] || continue
    [[ $br != '!' ]] || { other+=("$name"); continue; }
    head=$(cd "$wt" && git rev-parse HEAD 2>/dev/null) || head=''
    if grep -qxF -e "$br" -e "${head:-none}" <<< "$ended"; then done_+=("$name"); continue; fi
    idx=$(cd "$wt" && stat -c %Y "$(git rev-parse --git-dir)/index" 2>/dev/null) || idx=0
    last=$(cd "$wt" && git log -1 --format=%ct HEAD 2>/dev/null) || last=0
    ((idx > last)) && last=$idx
    if ((now - last > hours * 3600)); then skipped+=("$name"); continue; fi
    seen=$((seen + 1))
    base=$(cd "$wt" && git merge-base "origin/$MAIN" HEAD 2>/dev/null) || { echo "$name ($br): no merge-base with $MAIN"; continue; }
    # ⚠ Reading must not write: a plain `git diff` refreshes the other clone's index, whose time says whether it is idle.
    changed=$(cd "$wt" && { git -c core.quotePath=false -c diff.autoRefreshIndex=false diff --name-only "$base"; git -c core.quotePath=false ls-files --others --exclude-standard; } | sort -u)
    hit=''
    for f in "${files[@]}"; do
      grep -qxF -- "$f" <<< "$changed" && hit+=" $f"
    done
    if [[ -n $hit ]]; then
      echo "OVERLAP: $name ($br):$hit"
    else
      echo "none:    $name ($br)"
    fi
  done <<< "$list"
  count() { echo "$#${1:+ ($*)}"; }
  echo "looked at $seen worker(s). skipped: PR merged or closed $(count ${done_[@]+"${done_[@]}"}), idle over ${hours}h $(count ${skipped[@]+"${skipped[@]}"}), another origin $(count ${other[@]+"${other[@]}"})"
  ((seen + ${#done_[@]} + ${#skipped[@]})) || die "no other clone (${top%/*/*}/*/${top##*/}) and no agent-* worktree: nothing was compared"
}
[[ ${1:-} == --overlap ]] && { shift; overlap "$@"; exit 0; }

type='' name='' n='' last=Closes role=code queue=parallel
while (($#)); do
  case $1 in
    --type) [[ $# -ge 2 ]] || usage; type=$2; shift 2 ;;
    --name) [[ $# -ge 2 ]] || usage; name=$2; shift 2 ;;
    --role) [[ $# -ge 2 ]] || usage; role=$2; shift 2 ;;
    --queue) [[ $# -ge 2 ]] || usage; queue=$2; shift 2 ;;
    --closes) last=Closes; shift ;;
    --refs) last=Refs; shift ;;
    -h|--help) usage ;;
    -*) die "unknown option: $1" ;;
    *) [[ -z $n ]] || usage; n=$1; shift ;;
  esac
done
[[ $n =~ ^[1-9][0-9]*$ ]] || usage
case $role in
  design) role_line='design. Read-only; the result goes back as an issue or a comment' ;;
  code) role_line='code' ;;
  test) role_line='test' ;;
  docs) role_line='docs' ;;
  *) die "role is design|code|test|docs: $role" ;;
esac
case ${type:-feat} in
  feat|fix|docs|style|refactor|perf|test|chore|ci|build|revert) ;;
  *) die "type must be a Conventional Commits type: $type" ;;
esac

cd "$top"
git fetch --prune origin
main=$(git rev-parse --short "origin/$MAIN")

info=$(gh issue view "$n" --json state,title,labels \
  --jq '[.state, .title, ([.labels[].name] | join(","))] | @tsv') || die "gh issue view $n failed"
IFS=$'\t' read -r state title labels <<< "$info"
[[ $state == OPEN ]] || die "#$n is $state"
body=$(gh issue view "$n" --json body --jq .body)
body=${body//$'\r'/}

if [[ -z $type ]]; then
  if [[ ,$labels, == *,type:bug,* ]]; then type=fix; else type=feat; fi
fi
if [[ -z $name ]]; then
  # "component: make X do Y now" -> make-x-do-y
  name=$(tr '[:upper:]' '[:lower:]' <<< "${title#*: }" | tr -cs 'a-z0-9' ' ' | awk '{for (i = 1; i <= NF && i <= 4; i++) printf "%s%s", (i > 1 ? "-" : ""), $i}')
fi
[[ -n $name ]] || die "could not make a short name. Pass --name"
branch=$type/$n-$name
git check-ref-format --branch "$branch" > /dev/null || die "bad branch name: $branch"

if [[ $role == design ]]; then
  finish_line='- Return the result as an issue or a comment and report each URL on its own line (no PR).'
else
  finish_line="- When the last commit is made, open the PR yourself with \`pr-open.sh\` (進め方の決まり, \"Finishing\"). The PR body's last line is \`$last #$n\`."
fi

cat <<BRIEF
You are a worker. First open \`CLAUDE.md\` in your clone. From the table in it, read 進め方の決まり ("Worker contract"), and the shared rules it points to.

## Job: #$n $title (from $MAIN $main, branch \`$branch\`)

- Role: $role_line.
- Execution queue: $queue (same-named work runs one at a time).
- Read \`gh issue view $n --comments\` before starting. Decisions made after the body are in the comments.
- The dispatcher already holds the claim (issue-claim). ⚠ A worker neither claims nor releases.
$finish_line

### The issue body (copied $(date +%F); the latest is \`gh issue view\`)

> ${body//$'\n'/$'\n'> }

### From the dispatcher

- (add the substance, the checks, and when to report)
BRIEF
