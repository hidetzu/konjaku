#!/usr/bin/env bash
# Draft the instruction for a worker, or check whether workers overlap (from the dispatcher's worktree).
#
#   brief.sh <issue> [--role design|code|test|docs] [--queue NAME] [--type T] [--name SHORT] [--closes | --refs]
#   brief.sh --overlap [--hours H] [FILE...]
#
#   --role    the worker's role (rules/roles.md). Default: code
#   --queue   the execution queue's name (rules/roles.md). Default: parallel. Same-named work runs one at a time
#   --type    Conventional Commits type for the branch. Default: fix for a `type:bug` issue, else feat
#   --name    the branch's short name. Default: the first 4 words of the title
#   --closes | --refs   the PR's last line (`Closes #N` or `Refs #N`). Default: Closes. Use --refs mid-way through a staged issue
#
# Prints: what to read, the default branch's SHA, the branch, the role, then the issue's title and body.
# The dispatcher adds the substance under "From the dispatcher" and hands it to an Agent. Writes nothing (fetch only).
#
# --overlap: do the live workers (`git worktree list`, `.claude/worktrees/agent-*`) change the given files?
# With no files, it reads OVERLAP_FILES in .claude/roles.conf. For each worker it compares against the merge-base
# with the default branch, and includes uncommitted changes and new files. ⚠ It skips a worker whose branch or HEAD is
# the head of a merged or closed PR, and one idle for more than --hours (default 12), and says how many it skipped.
set -euo pipefail

die() { echo "brief: $*" >&2; exit 1; }
usage() { sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

top=$(git rev-parse --show-toplevel)
conf=$top/.claude/roles.conf
[[ -f $conf ]] && . "$conf"
MAIN=${DEFAULT_BRANCH:-main}

overlap() {
  local hours=12 now wt br head base last idx changed hit skipped=0 done_=0 seen=0 f ended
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
  while read -r wt br; do
    [[ ${wt##*/} == agent-* ]] || continue
    [[ -d $wt ]] || continue
    head=$(cd "$wt" && git rev-parse HEAD 2>/dev/null) || head=''
    if grep -qxF -e "$br" -e "${head:-none}" <<< "$ended"; then done_=$((done_ + 1)); continue; fi
    idx=$(cd "$wt" && stat -c %Y "$(git rev-parse --git-dir)/index" 2>/dev/null) || idx=0
    last=$(cd "$wt" && git log -1 --format=%ct HEAD 2>/dev/null) || last=0
    ((idx > last)) && last=$idx
    if ((now - last > hours * 3600)); then skipped=$((skipped + 1)); continue; fi
    seen=$((seen + 1))
    base=$(cd "$wt" && git merge-base "origin/$MAIN" HEAD 2>/dev/null) || { echo "${wt##*/} ($br): no merge-base with $MAIN"; continue; }
    changed=$(cd "$wt" && { git diff --name-only "$base"; git ls-files --others --exclude-standard; } | sort -u)
    hit=''
    for f in "${files[@]}"; do
      grep -qxF -- "$f" <<< "$changed" && hit+=" $f"
    done
    if [[ -n $hit ]]; then
      echo "OVERLAP: ${wt##*/} ($br):$hit"
    else
      echo "none:    ${wt##*/} ($br)"
    fi
  done < <(git worktree list --porcelain | awk '/^worktree / { wt = substr($0, 10) }
    /^branch / { b = $2; sub(/^refs\/heads\//, "", b); print wt, b }
    /^detached/ { print wt, "detached" }')
  echo "looked at $seen worker(s). skipped: PR merged or closed $done_, idle over ${hours}h $skipped"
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
  finish_line="- When the last commit is made, open the PR yourself with \`pr-open.sh\` (rules/roles.md, \"Finishing\"). The PR body's last line is \`$last #$n\`."
fi

cat <<BRIEF
You are a worker. Read \`.claude/rules/roles.md\` first.

## Job: #$n $title (from $MAIN $main, branch \`$branch\`)

- Role: $role_line. What differs by role is in \`rules/roles.md\`.
- Execution queue: $queue (same-named work runs one at a time).
- Read \`gh issue view $n --comments\` before starting. Decisions made after the body are in the comments.
- The dispatcher already holds the claim (issue-claim). ⚠ A worker neither claims nor releases.
$finish_line

### The issue body (copied $(date +%F); the latest is \`gh issue view\`)

> ${body//$'\n'/$'\n'> }

### From the dispatcher

- (add the substance, the checks, and when to report)
BRIEF
