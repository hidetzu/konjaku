#!/usr/bin/env bash
# Push a commit and open a DRAFT PR (from your own working clone).
#
#   pr-open.sh <sha> <branch> <issue> [--base B] [--title T] [--label L]... --body <file> [--dry-run]
#   pr-open.sh <sha> <branch> <issue> --update [--base B] [--dry-run]
#   pr-open.sh --template             print a PR body skeleton (the required headings and the last line)
#   pr-open.sh --check-body <file>    only check that a body has the required shape (exit 1 if not)
#
#   <sha>     the commit to open as a PR
#   <branch>  the branch to create on the remote. ⚠ Stops if it already exists: this never force-pushes
#   <issue>   the issue whose labels carry over (`status:*` does not), or `none` for a PR with no issue
#   --base    the branch the PR targets. Without it, only the default branch. ⚠ It must exist on the remote, and with
#             --update it must be what the open PR targets
#   --body    the PR body file. ⚠ Nothing happens unless the headings and the last line are right
#   --update  after a "fix" verdict, a worker adds commits on top of the PR's head. If the remote tip is an
#             ancestor of <sha>, this fast-forwards the branch and opens no new PR. ⚠ If not (rebased), or if the PR
#             is not a draft, it stops. After a rebase:
#             open `<branch>-v2` as a new PR and close the old one
#   --dry-run runs the read-only parts (fetch, merge-tree, gh issue view) and only prints push and PR creation
#
# Order: fetch -> look at the remote <branch> -> merge-tree against origin/<base> (stop on a conflict)
# -> push -> gh pr create (not with --update) -> print the PR number.
# ⚠ The PR is a draft. Only pr-merge.sh takes it out of draft, right before the merge.
# git is called one command at a time, never `git -C` or compound.
set -euo pipefail

die() { echo "pr-open: $*" >&2; exit 1; }
usage() { sed -n '2,23p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }

top=$(git rev-parse --show-toplevel)
conf=$top/.claude/roles.conf
[[ -f $conf ]] && . "$conf"
MAIN=${DEFAULT_BRANCH:-main}
HEADINGS=${PR_REQUIRED_HEADINGS:-確かめたこと,心配な所,見つかったこと,戻し方}

NO_ISSUE='Issue: なし'   # the last line of a PR that belongs to no issue

# check_body <file>: print what is missing, one line each; return 1 if anything is.
check_body() {
  local f=$1 err=0 i=0 h s found last
  local -a heads=() want=()
  IFS=, read -ra want <<< "$HEADINGS"
  mapfile -t heads < <(sed -n 's/^## \(.*[^[:space:]]\)[[:space:]]*$/\1/p' "$f")
  # In the defined order, searching forward. Other headings in between are fine.
  for s in "${want[@]}"; do
    found=0
    while ((i < ${#heads[@]})); do
      h=${heads[i]}; i=$((i + 1))
      [[ $h == "$s" ]] && { found=1; break; }
    done
    if ((!found)); then
      if printf '%s\n' "${heads[@]}" | grep -qxF -- "$s"; then
        echo "body: heading \"$s\" is out of order (required order: $HEADINGS)"
      else
        echo "body: heading \"$s\" is missing (write it as ## $s)"
      fi
      err=1; break
    fi
  done
  last=$(awk 'NF { l = $0 } END { print l }' "$f")
  local re='^(Closes|Refs) ([A-Za-z0-9._-]+/[A-Za-z0-9._-]+)?#[1-9][0-9]*([[:space:]].*)?$'
  if [[ $last != "$NO_ISSUE" && ! $last =~ $re ]]; then
    echo "body: the last line must be \"Closes #N\", \"Refs #N\" or, with no issue, \"$NO_ISSUE\" (it is \"$last\")"
    err=1
  fi
  return $err
}

# check_issue <file> <issue>: a number and "no issue" must not be mixed, so a forgotten number is not read as "none".
check_issue() {
  local last; last=$(awk 'NF { l = $0 } END { print l }' "$1")
  if [[ $2 == none && $last != "$NO_ISSUE" ]]; then
    echo "body: <issue> is none, so the last line must be \"$NO_ISSUE\" (it is \"$last\")"; return 1
  elif [[ $2 != none && $last == "$NO_ISSUE" ]]; then
    echo "body: the last line says there is no issue, but <issue> is $2"; return 1
  fi
}

cmd_template() {
  local s
  IFS=, read -ra want <<< "$HEADINGS"
  for s in "${want[@]}"; do printf '## %s\n\n\n' "$s"; done
  echo "Closes #N"
}

case ${1-} in
  --template)   cmd_template; exit ;;
  --check-body) [[ -f ${2-} ]] || die "--check-body <file> needs a file"
                if out=$(check_body "$2"); then echo "body: right shape"; exit 0; else echo "$out" >&2; exit 1; fi ;;
esac

dry=0 update=0 title='' body='' base=$MAIN
labels_extra=()
pos=()
while (($#)); do
  case $1 in
    --dry-run) dry=1; shift ;;
    --update) update=1; shift ;;
    --base) [[ $# -ge 2 ]] || usage; base=$2; shift 2 ;;
    --title) [[ $# -ge 2 ]] || usage; title=$2; shift 2 ;;
    --label) [[ $# -ge 2 ]] || usage; labels_extra+=("$2"); shift 2 ;;
    --body) [[ $# -ge 2 ]] || usage; body=$2; shift 2 ;;
    -h|--help) usage ;;
    -*) die "unknown option: $1" ;;
    *) pos+=("$1"); shift ;;
  esac
done
[[ ${#pos[@]} -eq 3 ]] || usage
sha=${pos[0]} branch=${pos[1]} issue=${pos[2]}
[[ $issue == none || $issue =~ ^[1-9][0-9]*$ ]] || die "give an issue number, or none: $issue"
if ((update)); then
  [[ -z $body && -z $title && ${#labels_extra[@]} -eq 0 ]] || die "--update opens no PR, so --body, --title and --label are not allowed"
else
  [[ -n $body ]] || die "--body <file> is required"
  [[ -f $body ]] || die "no such body file: $body"
  if ! out=$(check_body "$body" && check_issue "$body" "$issue"); then
    echo "$out" >&2
    die "the body is not in the required shape, so no PR (pr-open.sh --template prints a skeleton)"
  fi
fi
[[ $branch != "$MAIN" && $branch != */"$MAIN" ]] || die "never push to $MAIN"
git check-ref-format --branch "$branch" > /dev/null || die "bad branch name: $branch"
git check-ref-format --branch "$base" > /dev/null || die "bad --base: $base"
[[ $branch != "$base" ]] || die "$branch is the base itself. A PR needs a branch of its own; never push to the base"

# Anything that changes the world only prints under --dry-run.
run() {
  if ((dry)); then printf '+ %q' "$1"; shift; printf ' %q' "$@"; echo; else "$@"; fi
}

cd "$top"

full=$(git rev-parse --verify --quiet "$sha^{commit}") || die "no such commit: $sha"

((update)) || [[ $issue == none ]] || grep -q "#$issue\b" "$body" || echo "pr-open: note: the body does not mention #$issue (fine for an earlier stage of a staged issue)" >&2

git fetch --prune origin

[[ $base == "$MAIN" || -n $(git ls-remote --heads origin "refs/heads/$base") ]] || die "no $base on the remote, so nothing can target it"

remote=$(git ls-remote --heads origin "refs/heads/$branch")
remote=${remote%%$'\t'*}
if ((update)); then
  [[ -n $remote ]] || die "no $branch on the remote. Drop --update to open a PR"
  [[ $remote != "$full" ]] || die "the remote $branch is already $sha"
  git merge-base --is-ancestor "$remote" "$full" \
    || die "$sha is not on top of the remote $branch (${remote:0:12}); it was rebased. Never force-push: open $branch-v2 as a new PR and close the old one"
elif [[ -n $remote ]]; then
  if git merge-base --is-ancestor "$remote" "$full"; then
    die "$branch already exists on the remote and $sha sits on top of it: use --update to push to the current PR"
  fi
  die "$branch already exists on the remote. Never force-push: use a new branch such as $branch-v2 and close the old PR"
fi

# merge-tree exits 1 on a conflict and lists the files.
if ! mt=$(git merge-tree --write-tree --name-only "origin/$base" "$full"); then
  echo "$mt" >&2
  die "conflicts with origin/$base. Rebase onto $base (new commits, new branch)"
fi
behind=$(git rev-list --count "$full..origin/$base")
((behind == 0)) || echo "pr-open: for reference: $sha is $behind commit(s) behind origin/$base (no conflict)" >&2

if ((update)); then
  # ⚠ Look before pushing, so a closed PR's branch never gets a push.
  # ⚠ One branch can have several open PRs, and a push moves them all: each must be a draft and target the base.
  info=$(gh pr list --head "$branch" --state open --json number,isDraft,baseRefName --jq '.[] | [.number, .isDraft, .baseRefName] | @tsv')
  [[ -n $info ]] || die "no open PR for $branch. Not pushing"
  while IFS=$'\t' read -r pr draft target; do
    [[ $target == "$base" ]] || die "#$pr targets $target, not $base (--base says which). Not pushing"
    [[ $draft == true ]] || die "#$pr is not a draft, and pushing to it needs its own permission (進め方の決まり, コミットと push). Ask first. Not pushing"
  done <<< "$info"
  run git push origin "$full:refs/heads/$branch"
  echo "PR #$pr  head $full (--update; no PR was opened)"
  exit 0
fi

# Carry the issue's labels over, minus status:*.
labels=()
[[ $issue == none ]] || mapfile -t labels < <(gh issue view "$issue" --json labels --jq '.labels[].name | select(startswith("status:") | not)')
labels+=("${labels_extra[@]}")
label_args=()
for l in "${labels[@]}"; do label_args+=(--label "$l"); done

[[ -n $title ]] || title=$(git log -1 --format=%s "$full")

run git push origin "$full:refs/heads/$branch"

if ((dry)); then
  run gh pr create --draft --base "$base" --head "$branch" --title "$title" --body-file "$body" "${label_args[@]}"
  echo "pr-open: --dry-run, so no PR was opened (labels: ${labels[*]:-none})"
  exit 0
fi

url=$(gh pr create --draft --base "$base" --head "$branch" --title "$title" --body-file "$body" "${label_args[@]}")
echo "$url"
num=${url##*/}
[[ $num =~ ^[0-9]+$ ]] || die "could not read the PR number from: $url"
echo "PR #$num  head $full"
