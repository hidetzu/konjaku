#!/bin/bash
# List what a finished worker left running in the background. Read-only; it stops nothing.
#
#   worker-leftovers.sh <the worker's clone or worktree>
#
# What it looks at: processes in /proc whose cwd is inside that directory, or whose command line contains its
# path (a waiting loop's bash, sleep, make, a long run).
# What it ignores: this script, its ancestors and its descendants.
# Output and exit: nothing and 0 if nothing is left. Otherwise one "pid command" line each, and 1. Misuse is 64.
# ⚠ Stopping them is the worker's job (rules/roles.md, "Before finishing"), and whoever takes the work looks again (pr-handoff § 1). There is no kill here, on purpose.
set -u
export LC_ALL=C

[ $# -eq 1 ] && [ -d "$1" ] || { echo "usage: worker-leftovers.sh <the worker's clone or worktree>" >&2; exit 64; }
wt=$(cd "$1" && pwd -P) || exit 64

ppid_of() { local l; l=$(< "/proc/$1/stat") 2> /dev/null || return 1; l=${l##*) }; set -- $l; echo "$2"; }
self_related() {
  local p=$1 n=0
  while [ -n "$p" ] && [ "$p" -gt 1 ] && [ $n -lt 64 ]; do
    [ "$p" = $$ ] && return 0
    p=$(ppid_of "$p") || return 1
    n=$((n + 1))
  done
  return 1
}
ancestors=" "
p=$$
while [ "$p" -gt 1 ]; do ancestors+="$p "; p=$(ppid_of "$p") || break; done

found=0
for d in /proc/[0-9]*; do
  pid=${d#/proc/}
  [[ $ancestors == *" $pid "* ]] && continue
  hit=0
  c=$(readlink "$d/cwd" 2> /dev/null) || c=''
  [[ $c == "$wt" || $c == "$wt"/* ]] && hit=1
  cmd=$({ tr '\0' ' ' < "$d/cmdline"; } 2> /dev/null) || cmd=''
  [ -n "$cmd" ] || continue
  if [ $hit = 0 ]; then
    [[ $cmd == *"$wt"/* || $cmd == *"$wt "* ]] && hit=1
  fi
  [ $hit = 1 ] || continue
  self_related "$pid" && continue
  echo "$pid ${cmd:0:120}"
  found=1
done
exit $found
