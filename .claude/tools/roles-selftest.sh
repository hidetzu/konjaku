#!/usr/bin/env bash
# Run the roles-layer scripts against a stand-in `gh`, in a throwaway repository.
#
#   .claude/tools/roles-selftest.sh            run every case
#   .claude/tools/roles-selftest.sh --list     name them without running (⚠ loads nothing, touches nothing)
#
# ⚠ Nothing leaves this machine: `gh` is a stand-in that reads and writes files under a temp directory,
#   and the "remote" is a bare repository there. ⚠ The real `gh` is never called (PATH is set so it cannot be).
# ⚠ This shows the scripts REFUSE what they should and ALLOW what they should against the stand-in.
#   ⚠ It does NOT show that a real GitHub answers the way the stand-in does. Of the scripts, only that is unobserved.
# ⚠ Each refusal case is paired with an allowing case on the same input minus the fault, so a script that
#   fails for any reason at all does not pass as "refused for the right reason".
set -u
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)

CASES=(
  claim-takes-a-free-issue
  claim-refused-from-a-second-worktree
  claim-after-release-works-again
  claim-refuses-an-issue-with-the-label-and-no-lock
  pr-body-without-headings-is-refused
  pr-body-with-headings-is-accepted
  pr-open-refuses-an-existing-remote-branch
  pr-open-dry-run-pushes-nothing
  pr-update-refuses-a-rebased-head
  merge-owner-needs-approval
  merge-owner-refuses-a-different-sha
  merge-owner-allows-the-same-sha
  merge-refuses-red-ci
  merge-refuses-pending-ci
  merge-dispatcher-needs-a-verdict
  merge-dispatcher-refuses-fix
  merge-dispatcher-refuses-a-verdict-for-another-sha
  merge-dispatcher-allows-merge-ok-for-the-head
  merge-refuses-a-moved-head
  overlap-names-a-worker-touching-the-file
  overlap-says-none-for-an-untouched-file
  leftovers-lists-a-process-in-the-worktree
  leftovers-silent-when-nothing-runs
)
if [[ ${1-} == --list ]]; then echo "roles-selftest: ${#CASES[@]} cases, none run"; printf '  %s\n' "${CASES[@]}"; exit 0; fi

command -v jq > /dev/null || { echo "roles-selftest: needs jq" >&2; exit 2; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export LC_ALL=C
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
FX=$T/fx; mkdir -p "$FX" "$T/bin"

# ── the stand-in gh: fixtures are JSON files in $FX; mutations append to them ──
cat > "$T/bin/gh" <<'GH'
#!/usr/bin/env bash
FX=${FAKE_GH_FX:?}
jqarg=''; args=("$@"); out=()
for ((i=0;i<${#args[@]};i++)); do
  if [[ ${args[i]} == --jq ]]; then jqarg=${args[i+1]}; ((i++)); else out+=("${args[i]}"); fi
done
set -- "${out[@]}"
show() { if [[ -n $jqarg ]]; then jq -r "$jqarg" < "$1"; else cat "$1"; fi; }
echo "gh $*" >> "$FX/gh.log"
case "$1 $2" in
  "issue view") show "$FX/issue.json" ;;
  "issue edit")
    if [[ " $* " == *" --add-label "* ]]; then jq '.labels += [{"name":"status:in-progress"}]' "$FX/issue.json" > "$FX/i.tmp" && mv "$FX/i.tmp" "$FX/issue.json"; fi
    if [[ " $* " == *" --remove-label "* ]]; then jq '.labels |= map(select(.name != "status:in-progress"))' "$FX/issue.json" > "$FX/i.tmp" && mv "$FX/i.tmp" "$FX/issue.json"; fi ;;
  "issue comment")
    while (($#)); do [[ $1 == --body ]] && body=$2; shift; done
    jq --arg b "$body" '.comments += [{"body":$b,"createdAt":"now"}]' "$FX/issue.json" > "$FX/i.tmp" && mv "$FX/i.tmp" "$FX/issue.json" ;;
  "label list") echo "status:in-progress" ;;
  "label create") ;;
  "pr list") if [[ -f $FX/pr_list.json ]]; then show "$FX/pr_list.json"; else echo '[]' | { [[ -n $jqarg ]] && jq -r "$jqarg" || cat; }; fi ;;
  "pr view") show "$FX/pr.json" ;;
  "pr merge") echo "MERGE $*" >> "$FX/merge.log"; jq '.state="MERGED"' "$FX/pr.json" > "$FX/p.tmp" && mv "$FX/p.tmp" "$FX/pr.json" ;;
  "pr create") echo "CREATE $*" >> "$FX/create.log"; echo "https://example.invalid/o/r/pull/9" ;;
  *) echo "stand-in gh: unhandled: $*" >&2; exit 99 ;;
esac
GH
chmod +x "$T/bin/gh"
export FAKE_GH_FX=$FX PATH="$T/bin:$PATH"

# ── a throwaway repository: bare origin + a clone that carries this repository's scripts ──
git init -q --bare -b main "$T/origin.git"
git clone -q "$T/origin.git" "$T/w" 2> /dev/null
cd "$T/w" || exit 2
git checkout -q -b main
mkdir -p .claude/skills .claude
cp -r "$root/.claude/skills/issue-claim" "$root/.claude/skills/dispatch" "$root/.claude/skills/pr-handoff" .claude/skills/
cp "$root/.claude/roles.conf" .claude/roles.conf
echo base > f.txt; echo other > g.txt
git add -A; git commit -q -m "chore: base"; git push -q origin main
# ⚠ roles.conf is edited by `conf` below; keep the worktree "clean" by ignoring it
echo ".claude/roles.conf" >> .git/info/exclude; git rm -q --cached .claude/roles.conf; git commit -q -m "chore: untrack conf"; git push -q origin main
git switch -q -c dispatcher
CLAIM=.claude/skills/issue-claim/scripts/claim.sh
OPEN=.claude/skills/pr-handoff/scripts/pr-open.sh
MERGE=.claude/skills/pr-handoff/scripts/pr-merge.sh
BRIEF=.claude/skills/dispatch/scripts/brief.sh

issue_free() { echo '{"state":"OPEN","title":"x: do a thing","body":"b","labels":[],"comments":[]}' > "$FX/issue.json"; }
SHA=1111111111111111111111111111111111111111
OTHER=2222222222222222222222222222222222222222
pr_json() { # state, comments-json, checks-json, oid
  jq -n --arg s "${1:-OPEN}" --argjson c "${2:-[]}" --argjson k "${3:-[]}" --arg o "${4:-$SHA}" \
    '{state:$s,headRefName:"feat/5-x",headRefOid:$o,baseRefName:"main",comments:$c,statusCheckRollup:$k}' > "$FX/pr.json"; }
GREEN='[{"name":"ci","status":"COMPLETED","conclusion":"SUCCESS"}]'
RED='[{"name":"ci","status":"COMPLETED","conclusion":"FAILURE"}]'
PEND='[{"name":"ci","status":"IN_PROGRESS","conclusion":""}]'
verdict() { jq -n --arg b "review: $1 $2
details" '[{body:$b}]'; }
conf() { sed -i "s/^MERGE_AUTHORITY=.*/MERGE_AUTHORITY=$1/" .claude/roles.conf; }

pass=0 fail=0 n=0
# expect <case> <0 | "refuse:<words>"> <command...>
#   0               the command must exit 0
#   refuse:<words>  ⚠ the command must exit EXACTLY 1 (what these scripts' `die` uses) AND say <words>.
#                   ⚠ Exit 127 (command not found), 2 (usage) or a refusal for a different reason must not pass:
#                   a refusal case that passes for the wrong reason is worth nothing (it did, once, while writing this).
expect() {
  local name=$1 want=$2; shift 2; n=$((n+1))
  local out rc ok=0; out=$("$@" 2>&1); rc=$?
  if [[ $want == 0 ]]; then ((rc==0)) && ok=1
  else ((rc==1)) && grep -qiE -- "${want#refuse:}" <<< "$out" && ok=1; fi
  if ((ok)); then pass=$((pass+1)); printf '  \033[32mok\033[0m   %s\n' "$name"
  else fail=$((fail+1)); printf '  \033[31mFAIL\033[0m %s (exit %s, wanted %s)\n' "$name" "$rc" "$want"; sed 's/^/        /' <<< "$out" | head -8; fi
}

# ── claim ──
issue_free
expect claim-takes-a-free-issue 0 "$CLAIM" claim 7
git worktree add -q -b second .claude/worktrees/second dispatcher 2> /dev/null
expect claim-refused-from-a-second-worktree "refuse:is held by" bash -c "cd .claude/worktrees/second && $PWD/$CLAIM claim 7"
expect claim-after-release-works-again 0 bash -c "$CLAIM release 7 && cd .claude/worktrees/second && $PWD/$CLAIM claim 7"
( cd .claude/worktrees/second && "$PWD/../../../$CLAIM" release 7 > /dev/null 2>&1 )
echo '{"state":"OPEN","title":"x","body":"b","labels":[{"name":"status:in-progress"}],"comments":[]}' > "$FX/issue.json"
expect claim-refuses-an-issue-with-the-label-and-no-lock "refuse:no local lock" "$CLAIM" claim 8
issue_free

# ── pr body ──
printf '## Testing\nx\n## Risk\nx\n## How to revert\nx\n## Findings\nx\n\nCloses o/r#7\n' > "$T/good.md"
printf '## Testing\nx\n## Risk\nx\n\nCloses o/r#7\n' > "$T/bad.md"
expect pr-body-without-headings-is-refused "refuse:heading .How to revert. is missing" "$OPEN" --check-body "$T/bad.md"
expect pr-body-with-headings-is-accepted 0 "$OPEN" --check-body "$T/good.md"

# ── pr-open ──
echo change >> f.txt; git commit -q -am "feat: a change"; C1=$(git rev-parse HEAD)
git push -q origin "$C1:refs/heads/feat/7-x"
expect pr-open-refuses-an-existing-remote-branch "refuse:already exists on the remote" "$OPEN" "$C1" feat/7-x 7 --body "$T/good.md" --dry-run
git push -q origin ":refs/heads/feat/7-x"
expect pr-open-dry-run-pushes-nothing 0 "$OPEN" "$C1" feat/7-x 7 --body "$T/good.md" --dry-run
n=$((n+1)); if [[ -z $(git ls-remote --heads origin feat/7-x) && ! -f $FX/create.log ]]; then pass=$((pass+1)); echo "  ok   (dry-run left no remote branch and no PR)"; else fail=$((fail+1)); echo "  FAIL dry-run changed the world"; fi
# --update with a head that was rebased (not a descendant of the remote tip)
git push -q origin "$C1:refs/heads/feat/9-y"
git reset -q --hard HEAD~1; echo rebased >> g.txt; git commit -q -am "feat: rebased"; C2=$(git rev-parse HEAD)
expect pr-update-refuses-a-rebased-head "refuse:was rebased" "$OPEN" "$C2" feat/9-y 9 --update --dry-run
git reset -q --hard "$C1"

# ── pr-merge ──
# ⚠ The merging worktree must be clean and fast-forwardable (the script checks, and refuses otherwise).
git reset -q --hard origin/main
conf owner; issue_free
pr_json OPEN '[]' "$GREEN"
expect merge-owner-needs-approval "refuse:pass --owner-approved" "$MERGE" 5 "$SHA" --dry-run
expect merge-owner-refuses-a-different-sha "refuse:owner approved" "$MERGE" 5 "$SHA" --owner-approved "$OTHER" --dry-run
expect merge-owner-allows-the-same-sha 0 "$MERGE" 5 "$SHA" --owner-approved "$SHA" --dry-run
pr_json OPEN '[]' "$RED"
expect merge-refuses-red-ci "refuse:not entirely green" "$MERGE" 5 "$SHA" --owner-approved "$SHA" --dry-run
pr_json OPEN '[]' "$PEND"
expect merge-refuses-pending-ci "refuse:not entirely green" "$MERGE" 5 "$SHA" --owner-approved "$SHA" --dry-run
pr_json OPEN '[]' "$GREEN"
expect merge-refuses-a-moved-head "refuse:head is" "$MERGE" 5 "$OTHER" --owner-approved "$OTHER" --dry-run
conf dispatcher
pr_json OPEN '[]' "$GREEN"
expect merge-dispatcher-needs-a-verdict "refuse:no reviewer verdict" "$MERGE" 5 "$SHA" --dry-run
pr_json OPEN "$(verdict fix "$SHA")" "$GREEN"
expect merge-dispatcher-refuses-fix "refuse:last verdict is fix" "$MERGE" 5 "$SHA" --dry-run
pr_json OPEN "$(verdict merge-ok "$OTHER")" "$GREEN"
expect merge-dispatcher-refuses-a-verdict-for-another-sha "refuse:merge-ok was for" "$MERGE" 5 "$SHA" --dry-run
pr_json OPEN "$(verdict merge-ok "$SHA")" "$GREEN"
expect merge-dispatcher-allows-merge-ok-for-the-head 0 "$MERGE" 5 "$SHA" --dry-run
conf owner

# ── overlap ──
git worktree add -q -b agent-branch .claude/worktrees/agent-x dispatcher 2> /dev/null
( cd .claude/worktrees/agent-x && echo w >> f.txt )
expect overlap-names-a-worker-touching-the-file 0 bash -c "$BRIEF --overlap f.txt | grep -q '^OVERLAP: agent-x'" 
expect overlap-says-none-for-an-untouched-file 0 bash -c "$BRIEF --overlap g.txt | grep -q '^none: *agent-x'"

# ── leftovers ──
L=$root/.claude/tools/worker-leftovers.sh
mkdir -p "$T/wk"; ( cd "$T/wk" && exec -a leftover-sleep sleep 30 ) & sp=$!
sleep 0.3
expect leftovers-lists-a-process-in-the-worktree "refuse:leftover-sleep" "$L" "$T/wk"
kill "$sp" 2> /dev/null; wait "$sp" 2> /dev/null
expect leftovers-silent-when-nothing-runs 0 "$L" "$T/wk"

echo
echo "roles-selftest: $pass passed, $fail failed, of $n run"
((fail == 0))
