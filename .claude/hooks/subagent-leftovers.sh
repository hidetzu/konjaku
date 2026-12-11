#!/bin/bash
# SubagentStop hook. ⚠ A worker that ends with a process still running in the background is not allowed to end.
# It does not stop anything; it lists what is left and makes the worker stop it itself.
# Reads the hook's JSON on stdin (agent_id, stop_hook_active). Needs `jq`. If anything is missing, it does nothing.
# The repository root is $CLAUDE_PROJECT_DIR.
set -u
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
top=${CLAUDE_PROJECT_DIR:-$(cd "$here/../.." && pwd)}

in=$(cat)
id=$(jq -r '.agent_id // empty' <<< "$in" 2> /dev/null) || exit 0
active=$(jq -r '.stop_hook_active // false' <<< "$in" 2> /dev/null) || active=false
[[ $id =~ ^[A-Za-z0-9]+$ ]] || exit 0

# A worker's worktree is `agent-<id>`.
wt=''
while read -r k v; do
  [ "$k" = worktree ] && [ "${v##*/}" = "agent-$id" ] && wt=$v
done < <(git -C "$top" worktree list --porcelain 2> /dev/null)
[ -n "$wt" ] && [ -d "$wt" ] || exit 0

list=$("$top/.claude/tools/worker-leftovers.sh" "$wt") && exit 0
[ -n "$list" ] || exit 0

# ⚠ Block once. If it is already blocked once (stop_hook_active), only say so; blocking forever would trap the worker.
if [ "$active" = true ]; then
  jq -n --arg l "$list" --arg w "$wt" '{systemMessage: ("The worker in \($w) ended with background processes still running (not stopped):\n\($l)")}'
else
  jq -n --arg l "$list" '{decision: "block", reason: ("Background processes are still running (pid and command):\n\($l)\nStop them as rules/roles.md says (\"Before finishing\") and then finish. This hook stops nothing.")}'
fi
exit 0
