#!/bin/sh
# NDF hook — Blocks a commit when the target tree's test suite fails.
#
# Framework-owned — the framework updates this file for you, which is how hook
# fixes reach you at all. Do not edit it: put your settings in
# .claude/hooks/hooks.config.sh instead. An edit here is not silently discarded —
# it makes the next update that touches this file stop and ask you, and skipping
# (the default) keeps your edit and costs you the fix.
#
# Registered in .claude/settings.json.
#
# The gate tests the tree the commit lands in. It recognises a literal `cd` before
# `git commit`; any OTHER directory-changing spelling it cannot resolve makes it
# decline (exit 0) rather than test the session's tree and report that result for a
# commit landing elsewhere. Testing the wrong tree fabricates a guarantee; declining
# merely withholds one.
# A message given to `git commit` is not read as a command: a quoted heredoc body
# that feeds `git commit` or `cat` is dropped, then -m, --message=, -F, --file= and
# the heredoc operator, and directory words count only before the last commit.
# A command made only of cd, grep, cat, head, tail, wc, ls, echo and git status,
# diff, log, show or rev-parse does not run the tests, when it holds no "(", "$",
# "#" or backtick, and runs no git if it writes a file (">"). The body of a quoted
# heredoc counts as text only when nothing before it, and nothing else on its line,
# holds a quote, a backslash or "<". A heredoc ends at a line equal to its whole
# delimiter word, as the shell reads it: <<'EOF'.md ends at EOF.md. A suffix
# holding a quote, as in <<'EOF'"x", is not read: the rest counts as the message.
J=$(cat); CMD=$(printf '%s' "$J" | jq -r '.tool_input.command // empty'); case "$CMD" in *"git commit"*) ;; *) exit 0 ;; esac; RO=$(printf '%s\n' "$CMD" | awk 'h { t=$0; if (s) sub(/^\t+/,"",t); if (t==d) h=0; next } { L=$0; if (match(L,/<<-?[ \t]*(\047[A-Za-z0-9_-]+\047|"[A-Za-z0-9_-]+"|\\[A-Za-z0-9_-]+)/)) { m=substr(L,RSTART,RLENGTH); w=substr(L,1,RSTART-1) " " substr(L,RSTART+RLENGTH); if (!q && substr(L,RSTART+RLENGTH) ~ /^([ \t;&|>]|$)/ && w !~ /[\047"`\\(<]/) { sub(/^<</,"",m); s=(m ~ /^-/); sub(/^-?[ \t]*/,"",m); gsub(/[\047"\\]/,"",m); d=m; h=1; L=w } } if (L ~ /[\047"\\<]/) q=1; if (L ~ /[(`$#]/) b=1; if (L ~ />/) w=1; k=split(L,a,/[;&|]/); for (i=1;i<=k;i++) { t=a[i]; sub(/^[ \t]+/,"",t); if (t ~ /^git[ \t]/) g=1; if (t != "" && t !~ /^(cd|grep|cat|head|tail|wc|ls|echo)([ \t]|$)/ && t !~ /^git (status|diff|log|show|rev-parse)([ \t]|$)/) b=1 } } END { if (NR && !h && !b && !(w && g)) print "read-only" }'); [ "$RO" = read-only ] && exit 0; NB=$(printf '%s\n' "$CMD" | awk 'h { t=$0; if (s) sub(/^\t+/,"",t); if (t==d) h=0; next } { print } match($0,/(^|[^<])<<-?[ \t]*(\047[A-Za-z0-9_-]+\047|"[A-Za-z0-9_-]+"|\\[A-Za-z0-9_-]+)/) { p=substr($0,1,RSTART); r=substr($0,RSTART+RLENGTH); m=substr($0,RSTART,RLENGTH); sub(/^[^<]*<</,"",m); e=(m ~ /^-/); sub(/^-?[ \t]*/,"",m); gsub(/[\047"\\]/,"",m); x=r; sub(/[ \t;&|<>()].*/,"",x); r=substr(r,length(x)+1); if (x ~ /[\047"\\]/) m=m "\n"; m=m x; q=p; gsub(/\\"/,"",q); gsub(/[^"]/,"",q); a=p; gsub(/[^\047]/,"",a); g=p; sub(/.*[;&|]/,"",g); sub(/^[ \t]*/,"",g); n=(r !~ /(^|[^|])\|([^|]|$)/); if (length(a)%2==0 && ((n && p ~ /(^|[^\\])\$\(cat[ \t]*$/) || (length(q)%2==0 && (g ~ /^git commit([ \t]|$)/ || (n && g ~ /^cat([ \t]|$)/))))) { d=m; s=e; h=1 } } END { if (h) print "$(" }'); case "$NB" in *"git commit"*) ;; *) NB=$CMD ;; esac; CWD=$(printf '%s' "$J" | jq -r '.cwd // empty'); [ -n "$CWD" ] || CWD=${CLAUDE_PROJECT_DIR%/}; PRE=${NB%%git commit*}; CDSEG=$(printf '%s' "$PRE" | tr ';&|' '\n\n\n' | sed -e 's/^[[:space:]]*(//' | grep -E '^[[:space:]]*cd([[:space:]]|$)' | tail -1); if [ -n "$CDSEG" ]; then CD=$(printf '%s' "$CDSEG" | sed -e 's/^[[:space:]]*cd[[:space:]]*//' -e 's/[[:space:]]*$//' | tr -d "\"'"); case "$CD" in "") exit 0 ;; *\$*) exit 0 ;; /*) CWD=$CD ;; *) CWD=$CWD/$CD ;; esac; fi; MS=$(printf '%s' "$NB" | tr '\n' ';' | sed -e 's/;/; /g' -e 's/\\\\//g' -e 's/\\"//g' -e "s/'\\\\''//g" -e 's/[[:space:]]--message="[^"]*"/ /g' -e "s/[[:space:]]--message='[^']*'/ /g" -e 's/[[:space:]]--message=[^[:space:];&|(]*/ /g' -e 's/[[:space:]]--file=[^[:space:];&|(]*/ /g' -e 's/[[:space:]]-m[[:space:]]*"[^"]*"/ /g' -e "s/[[:space:]]-m[[:space:]]*'[^']*'/ /g" -e 's/[[:space:]]-m[[:space:]][[:space:]]*[^[:space:];&|(]*/ /g' -e 's/[[:space:]]-F[[:space:]]*[^[:space:];&|(]*/ /g' -e "s/<<-*[[:space:]]*['\"\\\\][A-Za-z0-9_-]*['\"]*/ /g"); NCD=$(printf '%s' "$PRE" | tr ';&|' '\n\n\n' | sed -e 's/^[[:space:]]*(//' | grep -cE '^[[:space:]]*cd([[:space:]]|$)' | tr -d ' '); NCDL=$(printf '%s' "$MS" | sed -e 's/\(.*\)git[^;&|]*commit.*/\1/' | grep -oE '(^|[^A-Za-z0-9_/.-])(cd|pushd|popd|chdir|eval|source)([[:space:]]|[;&|]|$)|--chdir|(^|[[:space:]])(ba|z|da)?sh[[:space:]]+-c|(^|[[:space:]])env[[:space:]]' | wc -l | tr -d ' '); [ "${NCDL:-0}" -le "${NCD:-0}" ] || exit 0; T=$(git -C "$CWD" rev-parse --show-toplevel 2>/dev/null); [ -n "$T" ] || exit 0; [ -f "$T/.claude/hooks/pre-commit-tests.sh" ] || exit 0; UNSAFE=$(printf '%s' "$PRE" | tr ';&|' '\n\n\n' | sed -e 's/^[[:space:]]*(*[[:space:]]*//' -e 's/[[:space:]]*$//' | grep -cvE '^$|^cd( |$)|^git (status|diff|log|show|rev-parse|branch)( |$)'); if [ "$UNSAFE" -eq 0 ]; then NC=$(printf '%s' "$MS" | grep -oE 'git[[:space:]]+commit' | wc -l); if [ "$NC" -eq 1 ]; then CS=${MS#*git commit}; CF=${CS%%[;&|]*}; SK=yes; RAW=$(printf '%s' "${NB#*git commit}" | tr '\n' ' ' | sed -e 's/\\\\//g' -e 's/\\[$`]//g' -e "s/'\\\\''//g" -e "s/[[:space:]]--message='[^']*'/ /g" -e "s/[[:space:]]-m[[:space:]]*'[^']*'/ /g" -e "s/\"\$(cat <<-*[[:space:]]*['\"\\\\][A-Za-z0-9_-]*['\"]*[[:space:]]*)\"/ /" -e 's|"$(git log -1 --format=%[sB] [[:alnum:]._~^/@-]*)"| |'); case "$RAW" in *'$('*|*'`'*) SK=no ;; esac; for tok in $CF; do case "$tok" in --amend|--no-edit|--no-verify|-n|-q|--quiet|-s|--signoff|-S|--allow-empty) ;; *) SK=no ;; esac; done; if [ "$SK" = yes ]; then ST=$(git -C "$T" diff --cached --name-only 2>/dev/null); [ -n "$ST" ] || SK=no; printf '%s\n' "$ST" | grep -qvE '^(\.ndf/|docs/references/|CLAUDE\.project\.md$)' && SK=no; [ "$SK" = yes ] && exit 0; fi; fi; fi; cd "$T" 2>/dev/null || exit 0
# The test run is bounded. Claude Code stops a hook that reaches its "timeout" and
# then lets the tool call proceed, so the gate ends the run and blocks before that
# point. The time allowed comes from "timeout" on this hook's registration in
# .claude/settings.json (600 seconds when it is not set): the tests get that minus a
# margin of one tenth, at most 60 seconds.
HT=$(jq -r '[.hooks.PreToolUse[]?.hooks[]? | select(type == "object") | select((.command | type) == "string" and (.command | contains("commit-gate.sh"))) | if has("timeout") then (.timeout | if type == "number" and . >= 2 then floor else 0 end) else 600 end] | min // 600' "${CLAUDE_PROJECT_DIR%/}/.claude/settings.json" 2>/dev/null)
case "$HT" in ''|*[!0-9]*|?????????*) HT=600 ;; esac
[ "$HT" -ge 2 ] || { echo 'BLOCKED: "timeout" on the commit-gate hook in .claude/settings.json is not a number of seconds the commit gate can work with: it must be 2 or more. Fix the value, or remove it to use the default, then retry.' >&2; exit 2; }
# A running session can keep the "timeout" it had for a while after the file
# changes, so within one session the gate never uses more than it used before.
NEW=$HT; SID=$(printf '%s' "$J" | jq -r '.session_id // empty' 2>/dev/null | tr -cd 'A-Za-z0-9_-')
if [ -n "$SID" ]; then ST="${TMPDIR:-/tmp}/ndf-commit-gate-timeout.$SID"; OLD=$(cat "$ST" 2>/dev/null); case "$OLD" in ''|*[!0-9]*|?????????*) ;; *) [ "$OLD" -ge 2 ] && [ "$OLD" -lt "$HT" ] && HT=$OLD ;; esac; printf '%s\n' "$HT" 2>/dev/null >"$ST"; fi
M=$(( (HT + 9) / 10 )); [ "$M" -le 60 ] || M=60
LIM=$(( HT - M ))
G=$(( M / 2 )); [ "$G" -le 10 ] || G=10
D=$(mktemp -d "${TMPDIR:-/tmp}/ndf-commit-gate.XXXXXX" 2>/dev/null) && [ -d "$D" ] || { echo "BLOCKED: The commit gate could not create a temporary directory under ${TMPDIR:-/tmp}, so it cannot run the tests. Make that directory writable, or point TMPDIR at one that is, then retry." >&2; exit 2; }
# A signal to the gate while the tests run (for example from a test script that
# signals its whole process group) is recorded, so the gate still answers.
SIG=; trap 'SIG=1' TERM INT HUP QUIT USR1 USR2 ALRM
# The timer. At the limit — or if it is itself signalled before the run is over —
# it leaves a marker, then stops the test run and what it started (TERM; KILL for
# the test script itself if it is still there after $G s).
(
  p=; stopping=; me=; sh -c 'echo "$PPID"' >"$D/timer" 2>/dev/null && read -r me <"$D/timer"
  stop() {
    [ -n "$stopping" ] && return 0; stopping=1
    [ -n "$p" ] || p=$(cat "$D/pid" 2>/dev/null); case "$p" in ''|*[!0-9]*) p= ;; esac
    # Without the test script's pid (its temporary directory was removed), stop
    # everything the gate started except this timer.
    k=$(ps -A -o pid= -o ppid= 2>/dev/null | awk -v r="${p:-$$}" -v x="${me:-0}" '$1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ { pp[$1] = $2 } END { for (c in pp) { a = c; for (n = 0; n < 99 && (a in pp) && a != r && a != x; n++) a = pp[a]; if (a == r && c != r) printf "%s ", c } }')
    kill $p $k 2>/dev/null
    n=0; while [ "$n" -lt "$G" ] && [ ! -e "$D/done" ] && kill -0 ${p:-$k} 2>/dev/null; do sleep 1; n=$((n + 1)); done
    [ -e "$D/done" ] || for q in ${p:-$k}; do kill -0 "$q" 2>/dev/null && kill -KILL "$q" 2>/dev/null; done
  }
  trap 'kill "$s" 2>/dev/null; [ -e "$D/done" ] && exit 0; if [ -z "$stopping" ]; then [ -e "$D/expired" ] || true 2>/dev/null >"$D/signalled"; stop; exit 0; fi' TERM HUP USR1 USR2 ALRM
  sleep "$LIM" & s=$!
  i=0; until [ -s "$D/pid" ] || [ -e "$D/done" ] || [ "$i" -ge "$LIM" ]; do sleep 1; i=$((i + 1)); done
  p=$(cat "$D/pid" 2>/dev/null); case "$p" in *[!0-9]*) p= ;; esac
  wait "$s"
  [ -e "$D/done" ] && exit 0
  true 2>/dev/null >"$D/expired"; stop
) </dev/null >/dev/null 2>&1 &
W=$!
# The test run, in the foreground. Its output goes to a file, so the gate waits for
# the test script alone and not for anything the script leaves running. The
# subshell outlives a signal to the whole group and keeps a shell's own notice that
# the script was killed by a signal out of the gate's output.
( trap 'SIG=1' TERM INT HUP QUIT USR1 USR2 ALRM; sh -c 'echo "$$" >"$1" || exit 1; exec bash .claude/hooks/pre-commit-tests.sh' sh "$D/pid" </dev/null >"$D/out" 2>&1; exit $? ) >/dev/null 2>&1
rc=$?
trap '' TERM INT HUP QUIT USR1 USR2 ALRM
true 2>/dev/null >"$D/done"; kill "$W" 2>/dev/null; wait "$W" 2>/dev/null
[ -d "$D" ] || { echo "BLOCKED: The test run removed the commit gate's temporary directory ($D), so the gate has no result and blocked the commit. Make .claude/hooks/pre-commit-tests.sh leave that directory alone, then retry." >&2; exit 2; }
if [ -e "$D/expired" ]; then rc=expired; elif [ -n "$SIG" ] || [ -e "$D/signalled" ]; then rc=signalled; fi
out=$(cat "$D/out" 2>/dev/null)
rm -rf "$D"
printf '%s\n' "$out" | tail -5
[ "$rc" != expired ] || { echo "BLOCKED: The tests did not finish within $LIM seconds, so the commit gate stopped them and blocked the commit. Either make .claude/hooks/pre-commit-tests.sh finish sooner (it runs on every commit), or raise \"timeout\" on the commit-gate hook in .claude/settings.json and start a new session (the gate stops the tests $M seconds before the timeout, which is $HT seconds in this session$([ "$NEW" -gt "$HT" ] && printf '; the %s now in the file applies from a new session' "$NEW"))." >&2; exit 2; }
[ "$rc" != signalled ] || { echo 'BLOCKED: The commit gate was sent a signal while the tests ran, so it has no result and blocked the commit. If .claude/hooks/pre-commit-tests.sh, or something it starts, signals its whole process group (for example `trap "kill 0" EXIT`), make it stop only the processes it started instead (for example `trap '"'"'kill $(jobs -p) 2>/dev/null'"'"' EXIT`), then retry.' >&2; exit 2; }
[ "$rc" = 0 ] || { printf '%s\n' "$out" | tail -5 >&2; echo 'BLOCKED: Tests must pass before committing.' >&2; exit 2; }
exit 0
