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
  claim-refused-from-another-clone-by-the-label
  claim-release-refused-from-another-clone
  pr-body-without-headings-is-refused
  pr-body-with-headings-is-accepted
  pr-body-saying-no-issue-is-accepted
  pr-body-with-a-forgotten-number-is-refused
  pr-body-saying-nothing-of-an-issue-is-refused
  pr-open-refuses-an-existing-remote-branch
  pr-open-dry-run-pushes-nothing
  pr-open-with-no-issue
  pr-open-refuses-a-number-with-a-body-saying-no-issue
  pr-open-refuses-none-with-a-body-naming-an-issue
  pr-update-refuses-a-rebased-head
  pr-update-moves-a-draft
  pr-update-refuses-a-pr-that-is-not-a-draft
  pr-open-creates-a-draft
  pr-open-without-a-base-targets-main
  pr-open-with-a-base-targets-it
  pr-open-refuses-a-base-that-is-not-on-the-remote
  pr-open-refuses-the-base-as-its-own-branch
  pr-open-looks-for-conflicts-with-the-base
  pr-update-refuses-a-pr-with-another-base
  pr-update-refuses-a-base-the-pr-does-not-have
  pr-update-refuses-when-a-second-pr-has-another-base
  pr-update-with-the-prs-own-base
  merge-allows-verdict-and-approval-on-the-head
  merge-dry-run-changes-nothing
  merge-refuses-without-a-verdict
  merge-refuses-a-verdict-for-another-sha
  merge-refuses-fix
  merge-refuses-merge-ok-after-fix
  merge-refuses-merge-ok-after-fix-from-before-the-head
  merge-refuses-an-unreadable-last-verdict
  merge-needs-the-owners-approval
  merge-refuses-an-approval-of-another-sha
  merge-refuses-a-moved-head
  merge-refuses-no-ci
  merge-refuses-only-skipped-ci
  merge-allows-a-skipped-check-beside-a-green-one
  merge-refuses-red-ci
  merge-refuses-pending-ci
  merge-refuses-cancelled-ci
  merge-refuses-when-another-pr-targets-the-branch
  merge-dispatcher-still-needs-merge-ok
  merge-dispatcher-refuses-merge-ok-after-fix
  merge-dispatcher-allows-merge-ok-for-the-head
  merge-refuses-from-the-prs-own-commit
  merge-from-a-detached-clone
  merge-from-a-branch
  merge-takes-out-of-draft-only-after-the-checks
  merge-deletes-the-branch-through-gh-only
  merge-reports-a-branch-that-is-left
  merge-puts-the-draft-back-when-the-merge-fails
  merge-puts-the-draft-back-when-interrupted
  merge-tidies-when-gh-fails-after-merging
  merge-says-unknown-when-the-state-is-unreadable
  merge-without-a-base-refuses-a-pr-into-another-branch
  merge-refuses-a-base-the-pr-does-not-have
  merge-into-another-base-is-allowed
  merge-into-another-base-needs-a-verdict
  merge-into-another-base-needs-the-owners-approval
  merge-into-another-base-refuses-no-ci
  merge-into-another-base-refuses-red-ci
  merge-into-another-base-refuses-an-unfinished-run
  merge-into-another-base-refuses-no-workflow-run
  merge-into-another-base-moves-only-that-base
  merge-into-another-base-squashes-and-deletes-only-the-head
  merge-reports-a-base-that-is-gone
  merge-has-no-option-that-removes-a-workers-checkout
  overlap-names-a-worker-touching-the-file
  overlap-says-none-for-an-untouched-file
  overlap-names-a-clone-with-an-uncommitted-change
  overlap-names-a-clone-with-a-committed-change
  overlap-says-none-for-a-clone-not-touching-the-file
  overlap-reads-a-file-name-outside-ascii
  overlap-does-not-compare-another-repository
  overlap-skips-a-clone-whose-pr-ended
  overlap-names-the-idle-clone-it-skips
  overlap-writes-nothing-in-the-other-clone
  overlap-stops-when-there-is-nobody-to-compare
  leftovers-lists-a-process-in-the-worktree
  leftovers-lists-a-process-in-a-clone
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
  "pr list") f=$FX/pr_list.json; [[ " $* " == *" --base "* ]] && f=$FX/pr_stacked.json
    if [[ -f $f ]]; then show "$f"; else echo '[]' | { [[ -n $jqarg ]] && jq -r "$jqarg" || cat; }; fi ;;
  "run list") if [[ -f $FX/runs.json ]]; then show "$FX/runs.json"; else echo "stand-in gh: no runs.json" >&2; exit 1; fi ;;
  "pr view") [[ ! -f $FX/unreadable ]] || exit 1; show "$FX/pr.json" ;;
  "pr merge") # $FX/mode: "" merges; fail = refused, still OPEN; late = merged, then gh fails; keep = the branch stays; lost = no answer; basegone = the base goes too; term = the caller is stopped
    mode=$(cat "$FX/mode" 2> /dev/null)
    [[ " $* " == *" --match-head-commit $(jq -r .headRefOid "$FX/pr.json") "* ]] || { echo "head mismatch" >&2; exit 1; }
    [[ $mode != fail ]] || exit 1
    [[ $mode != term ]] || { kill -TERM "$PPID"; exit 1; }
    [[ $mode != lost ]] || { touch "$FX/unreadable"; exit 1; }
    export GIT_DIR=$FX/../origin.git
    b=$(jq -r .baseRefName "$FX/pr.json")
    git update-ref "refs/heads/$b" "$(git commit-tree "$b^{tree}" -p "$b" -m merged)"
    [[ $mode != basegone ]] || git update-ref -d "refs/heads/$b"
    [[ " $* " != *" --delete-branch "* || $mode == keep ]] || git update-ref -d "refs/heads/$(jq -r .headRefName "$FX/pr.json")"
    jq '.state="MERGED"' "$FX/pr.json" > "$FX/p.tmp" && mv "$FX/p.tmp" "$FX/pr.json"
    [[ $mode != late ]] || exit 1 ;;
  "pr create") echo "CREATE $*" >> "$FX/create.log"; echo "https://example.invalid/o/r/pull/9" ;;
  "pr ready") if [[ " $* " == *" --undo "* ]]; then d=true; else d=false; fi
    jq --argjson d $d '.isDraft=$d' "$FX/pr.json" > "$FX/p.tmp" && mv "$FX/p.tmp" "$FX/pr.json" ;;
  *) echo "stand-in gh: unhandled: $*" >&2; exit 99 ;;
esac
GH
chmod +x "$T/bin/gh"
export FAKE_GH_FX=$FX PATH="$T/bin:$PATH"
# ⚠ Stop unless the stand-in is what runs and origin is the throwaway one. Looked at before every case, not once.
# ⚠ Should a real gh or a real remote be reached all the same, it has no host, no login and no network protocol to use.
export GH_HOST=example.invalid GH_CONFIG_DIR=$T/no-gh GH_TOKEN=none GIT_ALLOW_PROTOCOL=file
sealed() {
  [[ $(bash -c 'command -v gh') == "$T/bin/gh" ]] || { echo "roles-selftest: gh is not the stand-in. Stopping" >&2; exit 2; }
  [[ -z ${1-} || $(git remote get-url --push origin) == "$T/origin.git" ]] || { echo "roles-selftest: origin is not the throwaway one. Stopping" >&2; exit 2; }
}
sealed

# ── a throwaway repository: bare origin + a clone that carries this repository's scripts ──
git init -q --bare -b main "$T/origin.git"
git clone -q "$T/origin.git" "$T/w" 2> /dev/null
cd "$T/w" || exit 2
sealed origin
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
pr_json() { # state, comments-json, checks-json, oid, base
  jq -n --arg s "${1:-OPEN}" --argjson c "${2:-[]}" --argjson k "${3:-[]}" --arg o "${4:-$SHA}" --arg b "${5:-main}" \
    '{state:$s,headRefName:"feat/5-x",headRefOid:$o,baseRefName:$b,isDraft:true,url:"https://example.invalid/o/r/pull/5",comments:$c,statusCheckRollup:$k}' > "$FX/pr.json"; }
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
  sealed origin
  local out rc ok=0; out=$("$@" 2>&1); rc=$?
  if [[ $want == 0 ]]; then ((rc==0)) && ok=1
  else ((rc==1)) && grep -qiE -- "${want#refuse:}" <<< "$out" && ok=1; fi
  if ((ok)); then pass=$((pass+1)); printf '  \033[32mok\033[0m   %s\n' "$name"
  else fail=$((fail+1)); printf '  \033[31mFAIL\033[0m %s (exit %s, wanted %s)\n' "$name" "$rc" "$want"; sed 's/^/        /' <<< "$out" | head -8; fi
}

# seen <case> <command...>   the command, run on what the case before left behind, must succeed
seen() { expect "$1" 0 "${@:2}"; }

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
heads='## 確かめたこと\nx\n## 心配な所\nx\n## 見つかったこと\nx\n'
printf "$heads## 戻し方\nx\n\nCloses o/r#7\n" > "$T/good.md"
printf "$heads\nCloses o/r#7\n" > "$T/bad.md"
printf "$heads## 戻し方\nx\n\nIssue: なし\n" > "$T/none.md"
printf "$heads## 戻し方\nx\n\nCloses #\n" > "$T/forgot.md"
printf "$heads## 戻し方\nx\n" > "$T/silent.md"
expect pr-body-without-headings-is-refused "refuse:heading .戻し方. is missing" "$OPEN" --check-body "$T/bad.md"
expect pr-body-with-headings-is-accepted 0 "$OPEN" --check-body "$T/good.md"
expect pr-body-saying-no-issue-is-accepted 0 "$OPEN" --check-body "$T/none.md"
expect pr-body-with-a-forgotten-number-is-refused "refuse:the last line must be" "$OPEN" --check-body "$T/forgot.md"
expect pr-body-saying-nothing-of-an-issue-is-refused "refuse:the last line must be" "$OPEN" --check-body "$T/silent.md"

# ── pr-open ──
echo change >> f.txt; git commit -q -am "feat: a change"; C1=$(git rev-parse HEAD)
git push -q origin "$C1:refs/heads/feat/7-x"
expect pr-open-refuses-an-existing-remote-branch "refuse:already exists on the remote" "$OPEN" "$C1" feat/7-x 7 --body "$T/good.md" --dry-run
git push -q origin ":refs/heads/feat/7-x"
expect pr-open-dry-run-pushes-nothing 0 "$OPEN" "$C1" feat/7-x 7 --body "$T/good.md" --dry-run
expect pr-open-with-no-issue 0 "$OPEN" "$C1" feat/7-x none --body "$T/none.md" --dry-run
expect pr-open-refuses-a-number-with-a-body-saying-no-issue "refuse:says there is no issue" "$OPEN" "$C1" feat/7-x 7 --body "$T/none.md" --dry-run
expect pr-open-refuses-none-with-a-body-naming-an-issue "refuse:<issue> is none" "$OPEN" "$C1" feat/7-x none --body "$T/good.md" --dry-run
n=$((n+1)); if [[ -z $(git ls-remote --heads origin feat/7-x) && ! -f $FX/create.log ]]; then pass=$((pass+1)); echo "  ok   (dry-run left no remote branch and no PR)"; else fail=$((fail+1)); echo "  FAIL dry-run changed the world"; fi
# --update with a head that was rebased (not a descendant of the remote tip)
git push -q origin "$C1:refs/heads/feat/9-y"
git reset -q --hard HEAD~1; echo rebased >> g.txt; git commit -q -am "feat: rebased"; C2=$(git rev-parse HEAD)
expect pr-update-refuses-a-rebased-head "refuse:was rebased" "$OPEN" "$C2" feat/9-y 9 --update --dry-run
git reset -q --hard "$C1"
echo more >> f.txt; git commit -q -am "feat: more"; C3=$(git rev-parse HEAD)
echo '[{"number":9,"isDraft":false,"baseRefName":"main"}]' > "$FX/pr_list.json"
expect pr-update-refuses-a-pr-that-is-not-a-draft "refuse:is not a draft" "$OPEN" "$C3" feat/9-y 9 --update
echo '[{"number":9,"isDraft":true,"baseRefName":"main"}]' > "$FX/pr_list.json"
expect pr-update-moves-a-draft 0 "$OPEN" "$C3" feat/9-y 9 --update
"$OPEN" "$C3" feat/8-z 8 --body "$T/good.md" > /dev/null 2>&1
seen pr-open-creates-a-draft grep -q -- '^CREATE pr create .*--draft' "$FX/create.log"

seen pr-open-without-a-base-targets-main grep -q -- '^CREATE pr create .*--base main ' "$FX/create.log"

# ── pr-open into another branch: ⚠ stage/x is one commit beside main, and that commit conflicts with C3 only there ──
S0=$(git rev-parse origin/main)
stage_tree=$(git rev-parse "$S0^{tree}")
S1=$(git commit-tree "$stage_tree" -p "$S0" -m stage)
git push -q origin "$S1:refs/heads/stage/x"
: > "$FX/create.log"
"$OPEN" "$C3" feat/8-s 8 --base stage/x --body "$T/good.md" > /dev/null 2>&1
seen pr-open-with-a-base-targets-it bash -c "[[ \$(grep -c -- '--base stage/x ' '$FX/create.log') == 1 && \$(wc -l < '$FX/create.log') == 1 ]]"
expect pr-open-refuses-a-base-that-is-not-on-the-remote "refuse:no stage/none on the remote" "$OPEN" "$C3" feat/8-n 8 --base stage/none --body "$T/good.md" --dry-run
expect pr-open-refuses-the-base-as-its-own-branch "refuse:is the base itself" "$OPEN" "$C3" stage/x 8 --base stage/x --body "$T/good.md" --dry-run
blob=$(echo staged | git hash-object -w --stdin)
SC=$(git commit-tree "$(git ls-tree "$S0" | sed "s/ blob [0-9a-f]*\tf.txt$/ blob $blob\tf.txt/" | git mktree)" -p "$S0" -m "stage: f")
git push -q origin "$SC:refs/heads/stage/conflict"
# the same commit has no conflict with main (feat/8-z above), so only the base can be what stops it
expect pr-open-looks-for-conflicts-with-the-base "refuse:conflicts with origin/stage/conflict" "$OPEN" "$C3" feat/8-c 8 --base stage/conflict --body "$T/good.md" --dry-run
C4=$(git commit-tree "$C3^{tree}" -p "$C3" -m "feat: again")
one() { jq -n --arg b "$1" '[{number:9,isDraft:true,baseRefName:$b}]' > "$FX/pr_list.json"; }
one stage/x
expect pr-update-refuses-a-pr-with-another-base "refuse:targets stage/x, not main" "$OPEN" "$C4" feat/9-y 9 --update
one main
expect pr-update-refuses-a-base-the-pr-does-not-have "refuse:targets main, not stage/x" "$OPEN" "$C4" feat/9-y 9 --update --base stage/x
echo '[{"number":9,"isDraft":true,"baseRefName":"stage/x"},{"number":8,"isDraft":true,"baseRefName":"main"}]' > "$FX/pr_list.json"
expect pr-update-refuses-when-a-second-pr-has-another-base "refuse:8 targets main, not stage" "$OPEN" "$C4" feat/9-y 9 --update --base stage/x
one stage/x
updated() { "$OPEN" "$C4" feat/9-y 9 --update --base stage/x && [[ $(git ls-remote origin refs/heads/feat/9-y) == "$C4"* ]]; }
expect pr-update-with-the-prs-own-base 0 updated
one main

# ── pr-merge ──
# ⚠ The merging worktree must be clean and fast-forwardable (the script checks, and refuses otherwise).
git reset -q --hard origin/main
conf owner; issue_free
OK=$(verdict merge-ok "$SHA")
CANCEL='[{"name":"ci","status":"COMPLETED","conclusion":"SUCCESS"},{"name":"e2e","status":"COMPLETED","conclusion":"CANCELLED"}]'
SKIP='[{"name":"ci","status":"COMPLETED","conclusion":"SKIPPED"}]'
MIXED='[{"name":"ci","status":"COMPLETED","conclusion":"SUCCESS"},{"name":"e2e","status":"COMPLETED","conclusion":"SKIPPED"}]'
try() { "$MERGE" 5 "$SHA" --owner-approved "$SHA" "$@"; }
: > "$FX/gh.log"

# ⚠ Each refusal below is this allowed case with one thing changed.
pr_json OPEN "$OK" "$GREEN"
expect merge-allows-verdict-and-approval-on-the-head 0 try --dry-run
seen merge-dry-run-changes-nothing bash -c "! grep -qE '^gh pr (ready|merge)' '$FX/gh.log'"
pr_json OPEN '[]' "$GREEN"
expect merge-refuses-without-a-verdict "refuse:no reviewer verdict" try --dry-run
pr_json OPEN "$(verdict merge-ok "$OTHER")" "$GREEN"
expect merge-refuses-a-verdict-for-another-sha "refuse:merge-ok was for" try --dry-run
pr_json OPEN "$(verdict fix "$SHA")" "$GREEN"
expect merge-refuses-fix "refuse:last verdict is fix" try --dry-run
pr_json OPEN "$(verdict merge-ok-after-fix "$SHA")" "$GREEN"
expect merge-refuses-merge-ok-after-fix "refuse:only merge-ok merges" try --dry-run
# The fix was added on top of the commit that got the conditional verdict: real commits, so ancestry can be looked up.
B0=$(git rev-parse origin/main); B1=$(git commit-tree "$B0^{tree}" -p "$B0" -m fix)
git push -q origin "$B1:refs/heads/feat/5-x"
pr_json OPEN "$(verdict merge-ok-after-fix "$B0")" "$GREEN" "$B1"
expect merge-refuses-merge-ok-after-fix-from-before-the-head "refuse:only merge-ok merges" "$MERGE" 5 "$B1" --owner-approved "$B1" --dry-run
pr_json OPEN "$(jq -n --argjson a "$OK" '$a + [{body:"review: fix, see below"}]')" "$GREEN"
expect merge-refuses-an-unreadable-last-verdict "refuse:not in the verdict's shape" try --dry-run
pr_json OPEN "$OK" "$GREEN"
expect merge-needs-the-owners-approval "refuse:pass --owner-approved" "$MERGE" 5 "$SHA" --dry-run
expect merge-refuses-an-approval-of-another-sha "refuse:owner approved" "$MERGE" 5 "$SHA" --owner-approved "$OTHER" --dry-run
expect merge-refuses-a-moved-head "refuse:head is" "$MERGE" 5 "$OTHER" --owner-approved "$SHA" --dry-run
pr_json OPEN "$OK" '[]'
expect merge-refuses-no-ci "refuse:no checks at all" try --dry-run
pr_json OPEN "$OK" "$SKIP"
expect merge-refuses-only-skipped-ci "refuse:was skipped" try --dry-run
pr_json OPEN "$OK" "$MIXED"
expect merge-allows-a-skipped-check-beside-a-green-one 0 try --dry-run
pr_json OPEN "$OK" "$RED"
expect merge-refuses-red-ci "refuse:not entirely green" try --dry-run
pr_json OPEN "$OK" "$PEND"
expect merge-refuses-pending-ci "refuse:not entirely green" try --dry-run
pr_json OPEN "$OK" "$CANCEL"
expect merge-refuses-cancelled-ci "refuse:not entirely green" try --dry-run
pr_json OPEN "$OK" "$GREEN"
echo '[{"number":6}]' > "$FX/pr_stacked.json"
expect merge-refuses-when-another-pr-targets-the-branch "refuse:open PR.s. target" try --dry-run
mv "$FX/pr_stacked.json" "$FX/unused.json"

conf dispatcher
pr_json OPEN '[]' "$GREEN"
expect merge-dispatcher-still-needs-merge-ok "refuse:no reviewer verdict" "$MERGE" 5 "$SHA" --dry-run
pr_json OPEN "$(verdict merge-ok-after-fix "$SHA")" "$GREEN"
expect merge-dispatcher-refuses-merge-ok-after-fix "refuse:only merge-ok merges" "$MERGE" 5 "$SHA" --dry-run
pr_json OPEN "$OK" "$GREEN"
expect merge-dispatcher-allows-merge-ok-for-the-head 0 "$MERGE" 5 "$SHA" --dry-run
conf owner

# ── pr-merge for real, against the stand-in: it moves the throwaway main and deletes the throwaway branch ──
fresh() { # [mode]   an allowed draft PR whose branch is on origin, and an empty log
  git push -q origin "$B1:refs/heads/feat/5-x"; pr_json OPEN "$OK" "$GREEN"; : > "$FX/gh.log"; echo "${1-}" > "$FX/mode"; }
at_main() { [[ $(git rev-parse HEAD) == "$(git --git-dir="$T/origin.git" rev-parse main)" && $(git branch --show-current) == "$1" ]]; }
gone() { [[ -z $(git ls-remote --heads origin feat/5-x) ]]; }
is_draft() { jq -e '.state=="OPEN" and .isDraft' "$FX/pr.json" > /dev/null; }
order() { [[ $(grep -oE '^gh pr (ready|merge)' "$FX/gh.log" | tr '\n' ' ') == "$1" ]]; }

git switch -q --detach "$B1"; fresh
expect merge-refuses-from-the-prs-own-commit "refuse:not on origin/main" try
git switch -q --detach origin/main
both() { "$@" && at_main ""; }
expect merge-from-a-detached-clone 0 both try
seen merge-takes-out-of-draft-only-after-the-checks order "gh pr ready gh pr merge "
through_gh() { gone && grep -q '^gh pr merge .*--delete-branch' "$FX/gh.log" && ! grep -qE 'push[^#]*(--delete|-d )' "$MERGE"; }
seen merge-deletes-the-branch-through-gh-only through_gh
git switch -q dispatcher; fresh
on_branch() { try && at_main dispatcher; }
expect merge-from-a-branch 0 on_branch
fresh keep
left_alone() { local rc=0; try || rc=$?; ! gone || { echo "the branch was removed"; return 9; }; return $rc; }
expect merge-reports-a-branch-that-is-left "refuse:still on the remote" left_alone
fresh fail
back() { local rc=0; try || rc=$?; is_draft || { echo "not a draft any more"; return 9; }; return $rc; }
expect merge-puts-the-draft-back-when-the-merge-fails "refuse:did not become MERGED" back
fresh term
expect merge-puts-the-draft-back-when-interrupted "refuse:interrupted before" back
fresh late
expect merge-tidies-when-gh-fails-after-merging 0 on_branch
fresh lost
expect merge-says-unknown-when-the-state-is-unreadable "refuse:may or may not have merged" try

# ── pr-merge into another branch. ⚠ Each refusal is the allowed case with one thing changed ──
rm -f "$FX/unreadable"; echo > "$FX/mode"
runs() { jq -n --arg s "$1" '[{workflowName:"check",status:"completed"},{workflowName:"other",status:$s}]' > "$FX/runs.json"; }
runs completed
stage() { try --base stage/x "$@"; }
pr_json OPEN "$OK" "$GREEN" "" stage/x
expect merge-into-another-base-is-allowed 0 stage --dry-run
expect merge-without-a-base-refuses-a-pr-into-another-branch "refuse:targets stage/x, not main" try --dry-run
expect merge-into-another-base-needs-the-owners-approval "refuse:pass --owner-approved" "$MERGE" 5 "$SHA" --base stage/x --dry-run
runs in_progress
expect merge-into-another-base-refuses-an-unfinished-run "refuse:CI has not finished" stage --dry-run
echo '[]' > "$FX/runs.json"
expect merge-into-another-base-refuses-no-workflow-run "refuse:no workflow run" stage --dry-run
runs completed
pr_json OPEN '[]' "$GREEN" "" stage/x
expect merge-into-another-base-needs-a-verdict "refuse:no reviewer verdict" stage --dry-run
pr_json OPEN "$OK" '[]' "" stage/x
expect merge-into-another-base-refuses-no-ci "refuse:no checks at all" stage --dry-run
pr_json OPEN "$OK" "$RED" "" stage/x
expect merge-into-another-base-refuses-red-ci "refuse:not entirely green" stage --dry-run
pr_json OPEN "$OK" "$GREEN"
expect merge-refuses-a-base-the-pr-does-not-have "refuse:targets main, not stage/x" stage --dry-run

tip() { git --git-dir="$T/origin.git" rev-parse --verify --quiet "refs/heads/$1"; }
into_stage() { local m s; m=$(tip main) s=$(tip stage/x); stage || return; [[ $(tip main) == "$m" && $(tip stage/x^) == "$s" ]] && at_main dispatcher; }
fresh; pr_json OPEN "$OK" "$GREEN" "" stage/x
expect merge-into-another-base-moves-only-that-base 0 into_stage
squashed() { gone && tip stage/x && grep -q '^gh pr merge 5 --squash .*--delete-branch' "$FX/gh.log"; }
seen merge-into-another-base-squashes-and-deletes-only-the-head squashed
fresh basegone; pr_json OPEN "$OK" "$GREEN" "" stage/x
expect merge-reports-a-base-that-is-gone "refuse:base stage/x was not seen" stage

# ── overlap ──
git worktree add -q -b agent-branch .claude/worktrees/agent-x dispatcher 2> /dev/null
( cd .claude/worktrees/agent-x && echo w >> f.txt )
expect overlap-names-a-worker-touching-the-file 0 bash -c "$BRIEF --overlap f.txt | grep -q '^OVERLAP: agent-x'" 
expect overlap-says-none-for-an-untouched-file 0 bash -c "$BRIEF --overlap g.txt | grep -q '^none: *agent-x'"

# ── one clone per session, side by side: <dir>/<session>/repo. Each has its own .git, so none sees another's worktrees or locks ──
TEAM=$T/team
for s in dispatcher worker-a worker-b worker-idle; do git clone -q "$T/origin.git" "$TEAM/$s/repo" 2> /dev/null; done
( cd "$TEAM/worker-a/repo" && echo w >> f.txt )
( cd "$TEAM/worker-b/repo" && git switch -q -c feat/8-b && echo w >> g.txt && echo w > 名前.txt && git add -A && git commit -q -m "feat: b" && git config core.quotePath true )   # git's default, whatever this machine is set to
( cd "$TEAM/worker-idle/repo" && echo w >> f.txt && GIT_COMMITTER_DATE='2020-01-01T00:00:00Z' git commit -q -am "feat: old" && touch -d 2020-01-01 .git/index )
git init -q "$TEAM/stranger/repo"; ( cd "$TEAM/stranger/repo" && git remote add origin "$T/elsewhere.git" && echo w > f.txt )
in_clone() { local s=$1; shift; ( cd "$TEAM/$s/repo" && "$@" ); }
# prints <pattern> <command...>   the command succeeds and its output has the pattern
prints() { local re=$1 out; shift; out=$("$@") || { echo "$out"; return 9; }; grep -qE -- "$re" <<< "$out" || { echo "$out"; return 9; }; }

expect overlap-names-a-clone-with-an-uncommitted-change 0 prints '^OVERLAP: worker-a .*: f.txt$' in_clone dispatcher "$BRIEF" --overlap f.txt
expect overlap-names-a-clone-with-a-committed-change 0 prints '^OVERLAP: worker-b .*: g.txt$' in_clone dispatcher "$BRIEF" --overlap g.txt
expect overlap-says-none-for-a-clone-not-touching-the-file 0 prints '^none: *worker-b ' in_clone dispatcher "$BRIEF" --overlap f.txt
expect overlap-reads-a-file-name-outside-ascii 0 prints '^OVERLAP: worker-b ' in_clone dispatcher "$BRIEF" --overlap 名前.txt
stranger() { prints 'another origin 1 \(stranger\)' in_clone dispatcher "$BRIEF" --overlap f.txt && ! prints '^(OVERLAP|none): *stranger' in_clone dispatcher "$BRIEF" --overlap f.txt > /dev/null; }
expect overlap-does-not-compare-another-repository 0 stranger
cp "$FX/pr_list.json" "$FX/pr_list.keep"
jq -n --arg o "$(git -C "$TEAM/worker-b/repo" rev-parse HEAD)" '[{headRefName:"x",headRefOid:$o,state:"MERGED"}]' > "$FX/pr_list.json"
expect overlap-skips-a-clone-whose-pr-ended 0 prints 'merged or closed 1 \(worker-b\)' in_clone dispatcher "$BRIEF" --overlap g.txt
mv "$FX/pr_list.keep" "$FX/pr_list.json"
expect overlap-names-the-idle-clone-it-skips 0 prints 'idle over 12h 1 \(worker-idle\)' in_clone dispatcher "$BRIEF" --overlap f.txt
# ⚠ A plain `git diff` rewrites the index when a file's time changed, which would make an idle clone look live.
untouched() { local i=$TEAM/worker-a/repo/.git/index b; touch "$TEAM/worker-a/repo/g.txt"; b=$(stat -c '%i %y' "$i"); prints '^OVERLAP: worker-a ' in_clone dispatcher "$BRIEF" --overlap f.txt && [[ $(stat -c '%i %y' "$i") == "$b" ]]; }
expect overlap-writes-nothing-in-the-other-clone 0 untouched
git clone -q "$T/origin.git" "$T/alone/dispatcher/repo" 2> /dev/null
expect overlap-stops-when-there-is-nobody-to-compare "refuse:nothing was compared" bash -c "cd '$T/alone/dispatcher/repo' && $BRIEF --overlap f.txt"

issue_free
in_clone dispatcher "$CLAIM" claim 7 > /dev/null 2>&1
expect claim-refused-from-another-clone-by-the-label "refuse:no local lock" in_clone worker-a "$CLAIM" claim 7
expect claim-release-refused-from-another-clone "refuse:no local lock" in_clone worker-a "$CLAIM" release 7
in_clone dispatcher "$CLAIM" release 7 > /dev/null 2>&1

rm -f "$FX/unreadable"; pr_json OPEN "$OK" "$GREEN"
expect merge-has-no-option-that-removes-a-workers-checkout "refuse:unknown option: --worker-worktree" try --worker-worktree "$TEAM/worker-a/repo" --dry-run

# ── leftovers ──
L=$root/.claude/tools/worker-leftovers.sh
mkdir -p "$T/wk"; ( cd "$T/wk" && exec -a leftover-sleep sleep 30 ) & sp=$!
sleep 0.3
expect leftovers-lists-a-process-in-the-worktree "refuse:leftover-sleep" "$L" "$T/wk"
kill "$sp" 2> /dev/null; wait "$sp" 2> /dev/null
( cd "$TEAM/worker-a/repo" && exec -a leftover-clone sleep 30 ) & sp=$!
sleep 0.3
expect leftovers-lists-a-process-in-a-clone "refuse:leftover-clone" "$L" "$TEAM/worker-a/repo"
kill "$sp" 2> /dev/null; wait "$sp" 2> /dev/null
expect leftovers-silent-when-nothing-runs 0 "$L" "$T/wk"

echo
echo "roles-selftest: $pass passed, $fail failed, of $n run"
((fail == 0))
