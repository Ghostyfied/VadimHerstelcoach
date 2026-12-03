#!/bin/sh
# NDF hook — Blocks force-push to main/master.
#
# Framework-owned — the framework updates this file for you, which is how hook
# fixes reach you at all. Do not edit it: put your settings in
# .claude/hooks/hooks.config.sh instead. An edit here is not silently discarded —
# it makes the next update that touches this file stop and ask you, and skipping
# (the default) keeps your edit and costs you the fix.
#
# Registered in .claude/settings.json.
#
# The command is split as the shell splits it: into simple commands at ;, &, |,
# &&, ||, newlines and parentheses, with quotes, backslashes, comments and
# redirections read as the shell reads them. Each simple command is judged on its
# own words, so a force flag in one command and a branch name in another never
# combine. A heredoc body is text, except when it is fed to a shell (sh, bash,
# dash, zsh, ksh, or cat piped into one). Command substitutions, quoted or not,
# and the strings given to sh -c, bash -c and eval are read as commands, in the
# order the shell runs them. Wrappers such as env, sudo, timeout, nice, xargs and
# command are looked through. Arguments xargs reads from its input are not seen,
# so such a push is judged as if it named no refspec.
#
# A simple command is blocked when it is `git push` and it force-updates main or
# master: --force, -f in any short-option group, --force-with-lease, or a refspec
# starting with "+", where a refspec's destination (the part after ":", else the
# refspec itself, with "refs/heads/" or "heads/" removed) is main or master, or a
# pattern such as "*" or "refs/heads/*" that covers them. --all and --branches with
# force, and --mirror, count as pushing main. A dry run (--dry-run, -n) passes.
#
# A forced push that names no refspec (and no --tags), or names HEAD or @, pushes
# the branch checked out when it runs. The hook starts from the branch checked out
# now and follows what the command writes before the push: a cd, pushd or git -C
# to a written-out path (a cd inside parentheses ends with them), and a git
# checkout, git switch, git rebase or git branch -m that names the branch it lands
# on, in the same repository. When it cannot tell (a path or branch built from a
# variable, popd, cd -, git checkout -, a detached HEAD, gh pr checkout,
# --git-dir, GIT_DIR=), it lets the push through. A destination built from a
# variable is let through for the same reason. An alias, a script, or a function
# defined outside the command that pushes is not seen. Everything that is not a
# forced git push, such as `git branch -f main <ref>` or `git checkout -f main`,
# passes.
J=$(cat); CMD=$(printf '%s' "$J" | jq -r '.tool_input.command // empty' 2>/dev/null); case "$CMD" in *push*) ;; *) exit 0 ;; esac
D=$(printf '%s' "$J" | jq -r '.cwd // empty' 2>/dev/null); [ -n "$D" ] || D=${CLAUDE_PROJECT_DIR:-.}; D=$(cd "$D" 2>/dev/null && pwd) || D=
R=$(printf '%s' "$CMD" | NDF_PG_DIR="$D" awk '
function blocks(src,   L, nl, li, cur) {   # the text as fixed 4096-character blocks, so no lookup scans all of it
  split("", BLK); nbk = 0; cur = ""; nl = split(src, L, "\n")
  for (li = 1; li <= nl; li++) {
    cur = cur L[li] (li < nl ? "\n" : "")
    while (length(cur) >= 4096) { BLK[++nbk] = substr(cur, 1, 4096); cur = substr(cur, 4097) }
  }
  if (cur != "") BLK[++nbk] = cur
}
function ch(i) { if (i < 1 || i > n) return ""; return substr(BLK[int((i - 1) / 4096) + 1], (i - 1) % 4096 + 1, 1) }
function mid(a, len,   b, r) {
  if (len <= 0 || a > n) return ""
  b = int((a - 1) / 4096) + 1; r = substr(BLK[b], (a - 1) % 4096 + 1, len)
  while (length(r) < len && ++b <= nbk) r = r substr(BLK[b], 1, len - length(r))
  return r
}
function find(c, from,   b, j) {   # first c at or after from, else 0
  while (from <= n) {
    b = int((from - 1) / 4096) + 1; j = index(substr(BLK[b], (from - 1) % 4096 + 1), c)
    if (j) return from + j - 1
    from = b * 4096 + 1
  }
  return 0
}
function eol(i,   j) { j = find("\n", i); return j ? j : n + 1 }
function hdword(i,   c, d) {   # read a heredoc delimiter word starting at i; sets HW, returns its last index
  HW = ""
  for (; i <= n; i++) {
    c = ch(i)
    if (c == " " || c == "\t" || c == "\n" || c == ";" || c == "&" || c == "|" || c == "<" || c == ">" || c == "(" || c == ")") break
    if (c == "\047") { d = find("\047", i + 1); if (!d) d = n + 1; HW = HW mid(i + 1, d - i - 1); i = d; continue }
    if (c == "\"") { d = find("\"", i + 1); if (!d) d = n + 1; HW = HW mid(i + 1, d - i - 1); i = d; continue }
    if (c == "\\") { i++; HW = HW ch(i); continue }
    HW = HW c
  }
  return i - 1
}
function skipbody(i, delim, dash, insub,   j, line, ls, tabs) {   # i is a newline; returns the newline ending the body
  while (i <= n) {
    ls = i + 1; j = eol(ls); line = mid(ls, j - ls); tabs = 0
    if (dash && match(line, /^\t+/)) { tabs = RLENGTH; line = substr(line, tabs + 1) }
    i = j
    if (line == delim) return i
    if (insub && substr(line, 1, length(delim) + 1) == delim ")") { HCLOSE = 1; return ls + tabs + length(delim) }
  }
  return n + 1
}
function arith(i,   d, c) {   # i at the first "(" of "((": returns the ")" closing it
  d = 0
  for (; i <= n; i++) { c = ch(i); if (c == "(") d++; else if (c == ")") { d--; if (!d) return i } }
  return n + 1
}
function dqend(i,   c) {   # i just after an opening double quote; returns the closing quote
  for (; i <= n; i++) {
    c = ch(i)
    if (c == "\\") i++
    else if (c == "\"") return i
    else if (c == "$" && ch(i + 1) == "(") i = (ch(i + 2) == "(") ? arith(i + 1) : subend(i + 2)
    else if (c == "`") { i = find("`", i + 1); if (!i) return n + 1 }
  }
  return n + 1
}
function subend(i,   d, c, p, nd, DL, DD, t, w) {   # i just after "$(" or "<(": returns the matching ")"
  d = 1; nd = 0; w = 1
  for (; i <= n; i++) {
    c = ch(i)
    if (c == "\047") { i = find("\047", i + 1); if (!i) return n + 1; w = 0; continue }
    if (c == "\"") { i = dqend(i + 1); w = 0; continue }
    if (c == "\\") { i++; w = 0; continue }
    if (c == "`") { i = find("`", i + 1); if (!i) return n + 1; w = 0; continue }
    if (c == "$" && ch(i + 1) == "(") { i = (ch(i + 2) == "(") ? arith(i + 1) : subend(i + 2); w = 0; continue }
    if (c == "(" && ch(i + 1) == "(") { i = arith(i); w = 0; continue }
    if (c == "#" && w) { i = eol(i) - 1; continue }
    if (mid(i, 3) == "<<<") { i += 2; w = 0; continue }
    if (c == "<" && ch(i + 1) == "<") {
      i += 2; p = 0; if (ch(i) == "-") { p = 1; i++ }
      while (ch(i) == " " || ch(i) == "\t") i++
      i = hdword(i); DL[++nd] = HW; DD[nd] = p; w = 0; continue
    }
    if (c == "\n") {
      for (t = 1; t <= nd; t++) { i = skipbody(i, DL[t], DD[t], 1); if (HCLOSE) { HCLOSE = 0; nd = 0; d--; if (!d) return i; break } }
      nd = 0; w = 1; continue
    }
    if (c == "(") { d++; w = 1; continue }
    if (c == ")") { d--; if (!d) return i; w = 0; continue }
    w = (c == " " || c == "\t" || c == ";" || c == "&" || c == "|")
  }
  return n + 1
}
function endword() {
  if (!started) return
  if (skipnext) skipnext = 0
  else { nw++; W[nc + 1, nw] = word }
  word = ""; started = 0
}
function endcmd() { endword(); if (nw > 0) { nc++; NW[nc] = nw }; nw = 0 }
function mark(m) { endcmd(); nc++; NW[nc] = 1; W[nc, 1] = m }
function queue(t, owner, kind) { if (nq < 400) { QT[++nq] = t; QO[nq] = owner; QK[nq] = kind } }
function lex(src,   i, c, c2, j, e, r, t, k, nh, HQ, HD, HO, before) {
  n = length(src); blocks(src); word = ""; started = 0; nw = 0; skipnext = 0; nh = 0
  for (i = 1; i <= n; i++) {
    c = ch(i)
    if (c == "\047") { j = find("\047", i + 1); if (!j) j = n + 1; word = word mid(i + 1, j - i - 1); started = 1; i = j; continue }
    if (c == "\"") {
      e = dqend(i + 1); r = i + 1
      for (j = i + 1; j < e; j++) {
        c = ch(j)
        if (c != "\\" && c != "$" && c != "`") continue
        word = word mid(r, j - r)
        if (c == "\\") { c2 = ch(j + 1); if (c2 == "\n") ; else if (c2 == "$" || c2 == "`" || c2 == "\"" || c2 == "\\") word = word c2; else word = word c c2; j++ }
        else if (c == "$" && ch(j + 1) == "(" && ch(j + 2) == "(") { j = arith(j + 1); word = word "\001" }
        else if (c == "$" && ch(j + 1) == "(") { t = subend(j + 2); queue(mid(j + 2, t - j - 2), nc + 1, "sub"); word = word "\001"; j = t }
        else if (c == "`") { t = find("`", j + 1); if (!t || t > e) t = e; queue(mid(j + 1, t - j - 1), nc + 1, "sub"); word = word "\001"; j = t }
        else word = word "\001"
        r = j + 1
      }
      word = word mid(r, e - r); started = 1; i = e; continue
    }
    if (c == "\\") { c2 = ch(i + 1); i++; if (c2 != "\n") { word = word c2; started = 1 }; continue }
    if (c == "$" && ch(i + 1) == "\047") {
      j = i + 2; r = j
      while (j <= n) { c2 = ch(j); if (c2 == "\\") { word = word mid(r, j - r) ch(j + 1); j += 2; r = j; continue }; if (c2 == "\047") break; j++ }
      word = word mid(r, j - r); started = 1; i = j; continue
    }
    if (c == "$" && ch(i + 1) == "(" && ch(i + 2) == "(") { i = arith(i + 1); word = word "\001"; started = 1; continue }
    if ((c == "$" || c == "<" || c == ">") && ch(i + 1) == "(") { if (c != "$") endword(); j = subend(i + 2); queue(mid(i + 2, j - i - 2), nc + 1, "sub"); i = j; word = word "\001"; started = 1; continue }
    if (c == "`") { j = find("`", i + 1); if (!j) j = n + 1; queue(mid(i + 1, j - i - 1), nc + 1, "sub"); i = j; word = word "\001"; started = 1; continue }
    if (c == "$") { word = word "\001"; started = 1; continue }
    if (c == "#" && !started) { i = eol(i) - 1; continue }
    if (c == " " || c == "\t") { endword(); continue }
    if (c == "\n") {
      endcmd()
      for (t = 1; t <= nh; t++) {
        j = skipbody(i, HQ[t], HD[t], 0); k = HO[t]
        if (k <= nc && (isshell(k) || (firstword(k) == "cat" && (CATBODY || (PIPE[k] && k < nc && isshell(k + 1)))))) queue(mid(i + 1, j - i), k, "body")
        i = j
      }
      nh = 0; continue
    }
    if (c == "<" || c == ">" || (c == "&" && ch(i + 1) == ">")) {
      if (started && word ~ /^[0-9]+$/) { word = ""; started = 0 } else endword()
      if (mid(i, 3) == "<<<") { i += 2; skipnext = 1; continue }
      if (mid(i, 2) == "<<") {
        i += 2; c2 = 0; if (ch(i) == "-") { c2 = 1; i++ }
        while (ch(i) == " " || ch(i) == "\t") i++
        i = hdword(i); HQ[++nh] = HW; HD[nh] = c2; HO[nh] = nc + 1; continue
      }
      c2 = ch(i + 1); if (c2 == ">" || c2 == "&" || c2 == "|" || (c == "<" && c2 == ">")) i++
      skipnext = 1; continue
    }
    if (c == "|" && ch(i + 1) != "|") { before = nc; endcmd(); if (nc > before) PIPE[nc] = 1; if (ch(i + 1) == "&") i++; continue }
    if (c == "(" && ch(i + 1) == "(" && !started) { endcmd(); i = arith(i); continue }
    if (c == "(" || c == ")") { mark("\002" c); continue }
    if (c == ";" || c == "&" || c == "|") { endcmd(); if (ch(i + 1) == c) i++; continue }
    j = i; while (j < n && !index(" \t\n\047\"\\$`<>&|;()", ch(j + 1))) j++
    word = word mid(i, j - i + 1); started = 1; i = j
  }
  endcmd()
}
function shq(x) { gsub(/\047/, "\047\\\047\047", x); return "\047" x "\047" }
function norm(x,   P, np, i, R, nr, out) {
  np = split(x, P, "/"); nr = 0
  for (i = 1; i <= np; i++) { if (P[i] == "" || P[i] == ".") continue; if (P[i] == "..") { if (nr) nr--; continue }; R[++nr] = P[i] }
  out = ""; for (i = 1; i <= nr; i++) out = out "/" R[i]
  return out == "" ? "/" : out
}
function absdir(base, x) {   # a written-out directory, relative to base; "" when it cannot be told
  if (x == "" || index(x, "\001") || x == "-" || x ~ /^[+-][0-9]/) return ""
  if (x == "~" || substr(x, 1, 2) == "~/") x = ENVIRON["HOME"] substr(x, 2)
  else if (substr(x, 1, 1) == "~") return ""
  if (substr(x, 1, 1) != "/") { if (base == "") return ""; x = base "/" x }
  return norm(x)
}
function gitdir(d,   cmd, g) {
  if (d == "") return ""
  cmd = "git -C " shq(d) " rev-parse --absolute-git-dir 2>/dev/null"; g = ""
  cmd | getline g; close(cmd); sub(/\n.*/, "", g); return g
}
function setbranch(d, b,   g) {   # a checkout, switch, rebase or rename in d moved its repository to b ("" unknown)
  g = gitdir(d); if (g == "") { BRUNK = 1; return }
  BRMAP[g] = b; NBR++
}
function branch(d,   cmd, b, g) {   # the branch checked out in d when the push runs, or "" when it cannot be told
  if (d == "" || BRUNK) return ""
  if (NBR) { g = gitdir(d); if (g in BRMAP) return BRMAP[g] }
  cmd = "git -C " shq(d) " symbolic-ref --short -q HEAD 2>/dev/null"; b = ""
  cmd | getline b; close(cmd); sub(/\n.*/, "", b); return b
}
function covers(x, p,   y) {   # does destination x name branch p
  if (index(x, "*")) { y = x; sub(/\*/, p, y); if (covers(y, p)) return 1; y = x; sub(/\*/, "heads/" p, y); return covers(y, p) }
  sub(/^refs\/heads\//, "", x) || sub(/^heads\//, "", x)
  return x == p
}
function protected(x) { return x != "" && (covers(x, "main") || covers(x, "master")) }
function start(k, m,   j, w, x) {   # index of the first word that is not a prefix or wrapper; sets CMDUNK
  j = 1
  while (j <= m) {
    w = W[k, j]
    if (w ~ /^[A-Za-z_][A-Za-z0-9_]*=/) { if (w ~ /^GIT_(DIR|WORK_TREE)=/) CMDUNK = 1; j++; continue }
    if (index(" { } ! if then elif else do while until exec nohup ", " " w " ")) { j++; continue }
    if (w == "command" || w == "time") { for (j++; j <= m && W[k, j] ~ /^-/; j++) ; continue }
    if (w == "nice") { j++; if (W[k, j] == "-n") j += 2; else if (W[k, j] ~ /^-/) j++; continue }
    if (w == "timeout" || w == "gtimeout") {
      for (j++; j <= m && W[k, j] ~ /^-/; j++) if (W[k, j] ~ /^(-s|-k|--signal|--kill-after)$/) j++
      j++; continue
    }
    if (w == "xargs") {
      for (j++; j <= m && W[k, j] ~ /^-/; j++) if (W[k, j] ~ /^-[nILPdEsa]$/ || W[k, j] ~ /^--(max-procs|max-args|max-lines|delimiter|arg-file|eof|max-chars|process-slot-var)$/) j++
      continue
    }
    if (w == "doas") { for (j++; j <= m && W[k, j] ~ /^-/; j++) if (W[k, j] ~ /^-[uC]$/) j++; continue }
    if (w == "stdbuf") { for (j++; j <= m && W[k, j] ~ /^-/; j++) if (W[k, j] ~ /^-[ioe]$/) j++; continue }
    if (w == "ionice") { for (j++; j <= m && W[k, j] ~ /^-/; j++) if (W[k, j] ~ /^-[cnpPu]$/) j++; continue }
    if (w == "sudo") {
      for (j++; j <= m && W[k, j] ~ /^-/; j++) {
        x = W[k, j]
        if (x == "--") { j++; break }
        if (x ~ /^--/) { if (x ~ /^--chdir/) CMDUNK = 1; if (x ~ /^--(user|group|host|prompt|close-from|chdir|role|type|other-user|command-timeout)$/) j++; continue }
        if (index(x, "D")) CMDUNK = 1
        if (index("ughpCDrtUT", substr(x, length(x), 1))) j++
      }
      continue
    }
    if (w == "env") {
      for (j++; j <= m && (W[k, j] ~ /^-/ || W[k, j] ~ /^[A-Za-z_][A-Za-z0-9_]*=/); j++) {
        x = W[k, j]
        if (x ~ /^GIT_(DIR|WORK_TREE)=/ || x == "-C" || x == "--chdir" || x ~ /^--chdir=/) CMDUNK = 1
        if (x == "-u" || x == "--unset" || x == "-C" || x == "--chdir") j++
      }
      continue
    }
    break
  }
  return j
}
function isshell(k,   m, j, x) { m = NW[k]; if (!m) return 0; j = start(k, m); x = W[k, j]; sub(/.*\//, "", x); return x == "sh" || x == "bash" || x == "dash" || x == "zsh" || x == "ksh" }
function firstword(k,   m, j, x) { m = NW[k]; if (!m) return ""; j = start(k, m); x = W[k, j]; sub(/.*\//, "", x); return x }
function landing(k, j, m, sub_,   w, P, np, nm, root, track, x) {   # the branch a checkout, switch or rebase lands on; "" unknown, "=" no change
  np = 0; nm = ""; root = 0; track = 0
  for (; j <= m; j++) {
    w = W[k, j]
    if (w == "--") { if (sub_ == "checkout") return "="; break }
    if (w == "-") return ""
    if (sub_ == "checkout" && (w == "-p" || w == "--patch" || w ~ /^--pathspec-from-file/)) return "="
    if (sub_ != "rebase") {
      if (w == "-b" || w == "-B" || w == "--orphan" || (sub_ == "switch" && (w == "-c" || w == "-C" || w == "--create" || w == "--force-create"))) { nm = W[k, ++j]; continue }
      if (w ~ /^--(orphan|create|force-create)=/) { nm = w; sub(/^[^=]*=/, "", nm); continue }
      if ((sub_ == "checkout" && w ~ /^-[bB]./) || (sub_ == "switch" && w ~ /^-[cC]./)) { nm = substr(w, 3); continue }
      if (w == "-t" || w == "--track" || w ~ /^--track=/) { track = 1; continue }
      if (w == "--detach" || w == "-d") return ""
    }
    if (sub_ == "rebase" && (w == "--onto" || w == "-s" || w == "--strategy" || w == "-X" || w == "--strategy-option" || w == "-x" || w == "--exec")) { j++; continue }
    if (w == "--root") root = 1
    if (sub_ == "rebase" && w ~ /^--(continue|abort|skip|quit|edit-todo|show-current-patch)$/) return "="
    if (w ~ /^-/) continue
    P[++np] = w
  }
  if (nm != "") return nm
  if (sub_ == "rebase") { if (np >= 2) return P[2]; if (root && np == 1) return P[1]; return "=" }
  if (np == 0 || (sub_ == "checkout" && np >= 2)) return "="
  if (track) { x = P[1]; sub(/^[^\/]*\//, "", x); return x }
  return P[1]
}
function judge(k,   j, w, m, x, d, force, all, tags, np, P, endopts, name, r, f, dst, b) {
  m = NW[k]; CMDUNK = 0; j = start(k, m)
  if (j > m) return ""
  x = W[k, j]; sub(/.*\//, "", x)
  if (x == "sh" || x == "bash" || x == "dash" || x == "zsh" || x == "ksh") {
    for (j++; j < m; j++) if (W[k, j] ~ /^-[A-Za-z]*c[A-Za-z]*$/) { queue(W[k, j + 1], -k, "c"); break }
    return ""
  }
  if (x == "eval") { w = ""; for (j++; j <= m; j++) w = w " " W[k, j]; queue(w, -k, "eval"); return "" }
  if (x == "cd" || x == "pushd") {
    for (j++; j <= m && (W[k, j] ~ /^-[LPe@]+$/ || W[k, j] == "--"); j++) ;
    CWD = (j > m) ? (x == "cd" ? ENVIRON["HOME"] : "") : absdir(CWD, W[k, j])
    return ""
  }
  if (x == "popd") { CWD = ""; return "" }
  if (x == "export") { for (j++; j <= m; j++) if (W[k, j] ~ /^GIT_(DIR|WORK_TREE)=/) GITENV = 1; return "" }
  if (x == "gh") { if (W[k, j + 1] == "pr" && W[k, j + 2] == "checkout") setbranch(CWD, ""); return "" }
  if (x != "git") return ""
  d = (CMDUNK || GITENV) ? "" : CWD
  for (j++; j <= m; j++) {
    w = W[k, j]
    if (w !~ /^-/) break
    if (w == "-C") { j++; d = absdir(d, W[k, j]) }
    else if (w == "--git-dir" || w == "--work-tree") { d = ""; j++ }
    else if (w ~ /^--(git-dir|work-tree)=/) d = ""
    else if (w == "-c" || w == "--namespace" || w == "--config-env" || w == "--super-prefix") j++
  }
  if (CMDUNK || GITENV) d = ""
  w = W[k, j]
  if (w == "checkout" || w == "switch" || w == "rebase") {
    b = landing(k, j + 1, m, w)
    if (b != "=") setbranch(d, b)
    return ""
  }
  if (w == "branch") {
    for (r = j + 1; r <= m; r++) if (W[k, r] == "-m" || W[k, r] == "-M" || W[k, r] == "--move") { setbranch(d, (r + 1 == m) ? W[k, m] : ""); break }
    return ""
  }
  if (w != "push") return ""
  force = 0; all = 0; tags = 0; np = 0; endopts = 0
  for (j++; j <= m; j++) {
    w = W[k, j]
    if (endopts || w !~ /^-./) { P[++np] = w; continue }
    if (w == "--") { endopts = 1; continue }
    if (w ~ /^--/) {
      name = w; sub(/=.*/, "", name)
      if (name == "--force" || (length(name) >= 9 && index("--force-with-lease", name) == 1)) force = 1
      else if (name == "--no-force") force = 0
      else if (name == "--all" || name == "--branches") all = 1
      else if (name == "--mirror") { all = 1; force = 1 }
      else if (name == "--tags") tags = 1
      else if (name == "--dry-run") return ""
      else if ((name == "--repo" || name == "--push-option" || name == "--receive-pack" || name == "--exec") && w == name) j++
      continue
    }
    for (r = 2; r <= length(w); r++) { x = substr(w, r, 1); if (x == "f") force = 1; if (x == "n") return ""; if (x == "o") { if (r == length(w)) j++; break } }
  }
  if (all && force) return "every branch, main included (--all, --branches or --mirror)"
  if (np <= 1) { if (force && !tags) { b = branch(d); if (protected(b)) return b }; return "" }
  for (r = 2; r <= np; r++) {
    w = P[r]; f = force; if (substr(w, 1, 1) == "+") { f = 1; w = substr(w, 2) }
    if (!f) continue
    dst = w; if (index(w, ":")) sub(/.*:/, "", dst)
    if (dst == "" || index(dst, "\001")) continue
    if (dst == "HEAD" || dst == "@") dst = branch(d)
    if (protected(dst)) return dst
  }
  return ""
}
# Judge in the order the shell runs: a command substitution or a heredoc fed to a shell before the command
# that holds it, a -c or eval string right after. Each runs with the directory of its own place; a branch
# change persists, because it is the repository that changes, not the shell.
function run(q, k,   h, sc, sg) {
  QD[q] = 1; sc = CWD; sg = GITENV
  h = process(QT[q], QK[q] == "sub" && (isshell(k) || firstword(k) == "eval"))
  if (QK[q] != "eval") { CWD = sc; GITENV = sg }
  return h
}
function process(text, catbody,   from, to, k, q, h) {
  if (++NPROC > 200) return ""
  CATBODY = catbody; from = nc + 1; lex(text); to = nc
  for (k = from; k <= to; k++) {
    if (W[k, 1] == "\002(") { SP++; SCWD[SP] = CWD; SGIT[SP] = GITENV; continue }
    if (W[k, 1] == "\002)") { if (SP > 0) { CWD = SCWD[SP]; GITENV = SGIT[SP]; SP-- }; continue }
    for (q = 1; q <= nq; q++) if (!QD[q] && QO[q] == k) { h = run(q, k); if (h != "") return h }
    h = judge(k); if (h != "") return h
    for (q = 1; q <= nq; q++) if (!QD[q] && QO[q] == -k) { h = run(q, k); if (h != "") return h }
  }
  return ""
}
BEGIN { RS = "\001" }
{ all_ = all_ (NR > 1 ? "\001" : "") $0 }
END { CWD = ENVIRON["NDF_PG_DIR"]; nc = 0; nq = 0; SP = 0; hit = process(all_, 0); if (hit != "") print hit }')
[ -n "$R" ] || exit 0
printf 'BLOCKED: this command force-pushes %s. History on main and master must not be rewritten.\n' "$R" >&2; exit 2
