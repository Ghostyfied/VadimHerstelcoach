#!/bin/sh
# NDF — system-description check.
#
# Framework-owned — the framework updates this file for you. Do not edit it.
#
# Checks the system description (.ndf/project/architecture.md, the map, and the
# pages under .ndf/project/architecture/) against the code:
#   - every code citation names a path that exists, and a #symbol it names is in
#     that file;
#   - every page cites at least one existing path and is linked from the map;
#   - every top-level unit under the source roots (one level under each root, or
#     under the single directory a root holds) is cited by the map or a page, or
#     listed under the map's "## Not described";
#   - every map link "architecture/<name>.md" names a page that exists;
#   - every "Decided:" pointer names a feature folder that exists (feature-<slug>),
#     or a migrated legacy record (history/v5-lifted-legacy.md);
#   - the map stays within 200 lines, a page between 15 and 150;
#   - two pages that changed together in each of their last five closes are
#     reported as a merge candidate.
#
# Usage, from anywhere inside the project:
#   sh .claude/ndf/architecture-check.sh                 report everything; never fails
#   sh .claude/ndf/architecture-check.sh --base <ref>    feature close: FAIL on what the
#                                                        close touched (see below)
#   sh .claude/ndf/architecture-check.sh --due --base <ref>
#                                                        print the description files whose
#                                                        citations the diff touches
#
# With --base, the diff is everything that differs from <ref> (committed or not).
# A finding is a FAIL when it is on a description file the diff touched, on a
# citation into a path the diff touched, or on a top-level unit the diff touched;
# every other finding is a note. Exit 0: no FAIL. Exit 1: at least one FAIL.
# Exit 2: the check could not run as asked (bad arguments, or <ref> is not a commit).
#
# A citation is an inline code span holding a repository-relative path whose first
# segment is a top-level entry of the repository (or of <ref>) other than .ndf, optionally ending in
# #symbol: `src/pkg/module.py`, `src/pkg/module.py#build_graph`, `src/pkg/`.
# A root-level file is written `./Makefile`. Line numbers are never cited.

LC_ALL=C; export LC_ALL
BASE=; DUE=
while [ $# -gt 0 ]; do
  case $1 in
    --base) [ $# -ge 2 ] || { echo "architecture-check: --base needs a git ref" >&2; exit 2; }; BASE=$2; shift 2 ;;
    --base=*) BASE=${1#--base=}; shift ;;
    --due) DUE=1; shift ;;
    *) echo "architecture-check: unknown argument '$1' (usage: [--due] [--base <ref>])" >&2; exit 2 ;;
  esac
done
[ -z "$DUE" ] || [ -n "$BASE" ] || { echo "architecture-check: --due needs --base <ref>" >&2; exit 2; }

ROOT=$(git rev-parse --show-toplevel 2>/dev/null); GIT=1
if [ -z "$ROOT" ]; then GIT=; ROOT=${CLAUDE_PROJECT_DIR:-$(pwd)}; fi
cd "$ROOT" 2>/dev/null || { echo "architecture-check: cannot enter the project directory — nothing checked."; exit 0; }
MAP=.ndf/project/architecture.md; PD=.ndf/project/architecture
if [ ! -f "$MAP" ]; then
  [ -n "$DUE" ] || echo "architecture-check: no system map at $MAP — nothing to check."
  exit 0
fi
if [ -n "$BASE" ]; then
  [ -n "$GIT" ] || { echo "architecture-check: --base needs a git repository" >&2; exit 2; }
  git rev-parse --verify --quiet "$BASE^{commit}" >/dev/null || { echo "architecture-check: '$BASE' is not a commit in this repository" >&2; exit 2; }
fi

T=$(mktemp -d "${TMPDIR:-/tmp}/ndf-arch-check.XXXXXX" 2>/dev/null) || { T=${TMPDIR:-/tmp}/ndf-arch-check.$$; mkdir "$T" || exit 2; }
trap 'rm -rf "$T"' EXIT INT TERM HUP
TAB=$(printf '\t')
: >"$T/out"

# The description files: the map, then every page.
printf '%s\n' "$MAP" >"$T/files"
for f in "$PD"/*.md; do [ -f "$f" ] && printf '%s\n' "$f" >>"$T/files"; done

# The diff: paths that differ from BASE, plus description files not yet tracked.
: >"$T/diff"; : >"$T/touched"
if [ -n "$BASE" ]; then
  git -c core.quotepath=off diff --no-renames --name-only "$BASE" -- >"$T/diff" 2>/dev/null
  git -c core.quotepath=off ls-files --others --exclude-standard -- "$MAP" "$PD" >>"$T/diff" 2>/dev/null
  sort -u "$T/diff" -o "$T/diff"
  grep -E '^\.ndf/project/architecture(\.md|/[^/]*\.md)$' "$T/diff" >"$T/touched"
fi

# Top-level names a citation may start with: what exists now, and what BASE had.
ls -A >"$T/top" 2>/dev/null
[ -z "$BASE" ] || git -c core.quotepath=off ls-tree --name-only "$BASE" >>"$T/top" 2>/dev/null
sort -u "$T/top" -o "$T/top"

# One pass over the description files. Records (tab-separated):
#   C file line span      a citation         N file line prefix   a "Not described" entry
#   D file line slug      a Decided pointer  L file count         line count
#   S file                the map has "## Not described"
while IFS= read -r f; do
  awk -v F="$f" -v MAPF="$MAP" -v TOPF="$T/top" '
    BEGIN { while ((getline t < TOPF) > 0) top[t] = 1; close(TOPF) }
    { line = $0; sub(/\r$/, "", line) }
    fence == "" && line ~ /^ ? ? ?(```|~~~)/ {
      s = line; sub(/^ */, "", s); c = substr(s, 1, 1); n = 0
      while (substr(s, n + 1, 1) == c) n++
      fence = c; flen = n; next
    }
    fence != "" {
      s = line; sub(/^ */, "", s); n = 0
      while (substr(s, n + 1, 1) == fence) n++
      rest = substr(s, n + 1); gsub(/[ \t]/, "", rest)
      if (n >= flen && rest == "") fence = ""
      next
    }
    line ~ /^ ? ? ?##?([ \t]|$)/ {
      h = line; sub(/^ *#+/, "", h); gsub(/[ \t]/, "", h); h = tolower(h)
      innd = (F == MAPF && h == "notdescribed"); if (innd) print "S" "\t" F
      if (F == MAPF && (h == "lifteddecisions(cross-feature)" || h == "liftedresolvedquestions(cross-feature)")) print "R" "\t" F
    }
    {
      if (match(line, /^[ \t>*_-]*Decided:[*_]*[ \t]*[^ \t]+/)) {
        d = substr(line, RSTART, RLENGTH); sub(/^[ \t>*_-]*Decided:[*_]*[ \t]*/, "", d)
        print "D" "\t" F "\t" NR "\t" d
      }
      if (F == MAPF) {
        s = line
        # a link to a page: "architecture/<name>.md" not preceded by another path segment
        while (match(s, /(^|[^A-Za-z0-9._\/-]|\.\/|\.ndf\/project\/)architecture\/[A-Za-z0-9._-]+\.md/)) {
          k = substr(s, RSTART, RLENGTH); sub(/^.*architecture\//, "", k)
          print "K" "\t" F "\t" NR "\t" k; s = substr(s, RSTART + RLENGTH)
        }
      }
      n = split(line, p, "`")
      for (i = 2; i < n; i += 2) {
        s = p[i]; if (s == "") continue
        if (s !~ /^(\.\/)?[A-Za-z0-9_.@+-]+(\/[A-Za-z0-9_.@+-]+)*\/?(#[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*)?$/) continue
        q = s; sub(/#.*/, "", q)
        if (innd) { sub(/^\.\//, "", q); sub(/\/$/, "", q); if (q != "") print "N" "\t" F "\t" NR "\t" q; continue }
        if (substr(q, 1, 2) == "./") { print "C" "\t" F "\t" NR "\t" s; continue }
        if (index(q, "/") == 0) continue
        first = q; sub(/\/.*/, "", first)
        # .ndf/ holds the project records, which move between active/ and archive/: not a code pointer
        if ((first in top) && first != ".ndf") print "C" "\t" F "\t" NR "\t" s
      }
    }
    END { print "L" "\t" F "\t" NR }
  ' "$f" >>"$T/recs"
done <"$T/files"

# under A B: path A is B or lies under B.
under() { case $1 in "$2"|"$2"/*) return 0 ;; esac; return 1; }
listed() { grep -qxF -- "$1" "$2"; }
fail() { printf 'FAIL\t%s\t%s\n' "$1" "$2" >>"$T/out"; }
note() { printf 'note\t%s\t%s\n' "$1" "$2" >>"$T/out"; }
emit() { if [ "$1" = 1 ]; then fail "$2" "$3"; else note "$2" "$3"; fi; }
# touches_diff P: some diff path is P, lies under P, or P lies under it.
touches_diff() {
  while IFS= read -r d; do under "$d" "$1" && return 0; under "$1" "$d" && return 0; done <"$T/diff"
  return 1
}

# Citations.
: >"$T/valid"; : >"$T/due"
grep "^C$TAB" "$T/recs" >"$T/cites" 2>/dev/null
while IFS="$TAB" read -r k f ln s; do
  p=${s%%#*}; sym=; case $s in *"#"*) sym=${s#*#} ;; esac
  p=${p#./}; dir=; case $p in */) dir=1; p=${p%/} ;; esac
  hard=0; listed "$f" "$T/touched" && hard=1
  if [ -s "$T/diff" ] && touches_diff "$p"; then hard=1; printf '%s\n' "$f" >>"$T/due"; fi
  if [ ! -e "$p" ] || { [ -n "$dir" ] && [ ! -d "$p" ]; }; then
    emit "$hard" "$f:$ln" "\`$s\` — no such path"; continue
  fi
  if [ -n "$sym" ]; then
    if [ -d "$p" ]; then emit "$hard" "$f:$ln" "\`$s\` — a directory citation cannot name a symbol"; continue; fi
    miss=
    for seg in $(printf '%s' "$sym" | tr '.' ' '); do
      grep -qE "(^|[^A-Za-z0-9_])$seg([^A-Za-z0-9_]|$)" "$p" 2>/dev/null || { miss=$seg; break; }
    done
    if [ -n "$miss" ]; then emit "$hard" "$f:$ln" "\`$s\` — symbol \`$miss\` not found in $p"; continue; fi
  fi
  printf '%s\t%s\n' "$f" "$p" >>"$T/valid"
done <"$T/cites"

# Pages: each cites an existing path and is linked from the map.
while IFS= read -r f; do
  [ "$f" = "$MAP" ] && continue
  hard=0; listed "$f" "$T/touched" && hard=1
  cut -f1 "$T/valid" | grep -qxF -- "$f" || emit "$hard" "$f" "cites no existing path"
  name=${f#.ndf/project/}
  grep -qF -- "$name" "$MAP" || { listed "$MAP" "$T/touched" && hard=1; emit "$hard" "$f" "not linked from the map (it names no \"$name\")"; }
done <"$T/files"

# Retired content in the project layer (it can come back with a merge of a branch older than the migration).
grep -q "^R$TAB" "$T/recs" && {
  hard=0; listed "$MAP" "$T/touched" && hard=1
  emit "$hard" "$MAP" "has a lifted-decisions section — move it to .ndf/project/history/v5-lifted-legacy.md, or state each fact on its page"; }
[ -e .ndf/project/current-state.md ] && note ".ndf/project/current-state.md" "a project-level current-state file — its content belongs on the pages; move it to .ndf/project/history/"

# The map's "## Not described" section exists.
grep -q "^S$TAB" "$T/recs" || { hard=0; listed "$MAP" "$T/touched" && hard=1; emit "$hard" "$MAP" "no \"## Not described\" section"; }

# Top-level units under the source roots: each cited, or listed under "Not described".
if [ -n "$GIT" ]; then
  CFG=.claude/hooks/hooks.config.sh; SR=
  if [ -r "$CFG" ] && sh -n "$CFG" 2>/dev/null; then SR=$( (. "./$CFG" >/dev/null 2>&1; printf '%s' "${NDF_SOURCE_ROOTS:-}") ); fi
  [ -n "$SR" ] || SR='src|tests|test|__tests__|spec|specs|lib|app|pkg|cmd|internal|crates'
  cut -f2 "$T/valid" >"$T/cover"
  grep "^N$TAB" "$T/recs" | cut -f4 >"$T/nd" 2>/dev/null
  : >"$T/units"
  for r in $(printf '%s' "$SR" | tr '|' ' '); do
    case $r in *[!A-Za-z0-9_.@+-]*|'') continue ;; esac
    [ -d "$r" ] || continue
    # A root holding a single directory and nothing else (a src/<package>/ layout)
    # is descended into, until a level holds more than one entry.
    git -c core.quotepath=off ls-files -- "$r" 2>/dev/null | awk -v R="$r" '
      { f[++n] = $0 }
      END {
        p = R
        while (1) {
          k = 0; split("", seen); only = ""; deeper = 1
          for (i = 1; i <= n; i++) {
            if (index(f[i], p "/") != 1) continue
            rest = substr(f[i], length(p) + 2); e = rest; sub(/\/.*/, "", e)
            if (!(e in seen)) { seen[e] = 1; k++; only = e }
            if (index(rest, "/") == 0) deeper = 0
          }
          if (k == 1 && deeper) { p = p "/" only; continue }
          for (e in seen) print p "/" e
          break
        }
      }' >>"$T/units"
  done
  sort -u "$T/units" -o "$T/units"
  while IFS= read -r u; do
    ok=
    while IFS= read -r c; do under "$c" "$u" && { ok=1; break; }; under "$u" "$c" && { ok=1; break; }; done <"$T/cover"
    [ -n "$ok" ] || while IFS= read -r n; do under "$u" "$n" && { ok=1; break; }; done <"$T/nd"
    [ -n "$ok" ] && continue
    hard=0
    while IFS= read -r d; do under "$d" "$u" && { hard=1; break; }; done <"$T/diff"
    [ "$hard" = 1 ] && printf '%s\n' "$MAP" >>"$T/due"
    emit "$hard" "$MAP" "\`$u\` is not cited by the map or any page, and not listed under \"## Not described\""
  done <"$T/units"
fi

# Decided pointers name a feature folder, or a migrated legacy record, that exists.
grep "^D$TAB" "$T/recs" 2>/dev/null | while IFS="$TAB" read -r k f ln tok; do
  hard=0; listed "$f" "$T/touched" && hard=1
  case $tok in
    feature-?*) slug=${tok#feature-}
      [ -d ".ndf/active/$slug" ] || [ -d ".ndf/archive/$slug" ] || emit "$hard" "$f:$ln" "Decided: $tok — no folder .ndf/active/$slug or .ndf/archive/$slug" ;;
    history/v5-lifted-legacy*.md)
      [ -f ".ndf/project/$tok" ] || emit "$hard" "$f:$ln" "Decided: $tok — no file .ndf/project/$tok" ;;
    *) emit "$hard" "$f:$ln" "Decided: $tok — names neither a feature (feature-<slug>) nor history/v5-lifted-legacy.md" ;;
  esac
done

# Map links name pages that exist.
grep "^K$TAB" "$T/recs" 2>/dev/null | while IFS="$TAB" read -r k f ln page; do
  [ -f "$PD/$page" ] && continue
  hard=0; listed "$MAP" "$T/touched" && hard=1
  emit "$hard" "$MAP:$ln" "links architecture/$page, which does not exist"
done

# Budgets, in lines.
grep "^L$TAB" "$T/recs" | while IFS="$TAB" read -r k f n; do
  hard=0; listed "$f" "$T/touched" && hard=1
  if [ "$f" = "$MAP" ]; then
    [ "$n" -le 200 ] || emit "$hard" "$f" "$n lines — the map's ceiling is 200"
  else
    [ "$n" -le 150 ] || emit "$hard" "$f" "$n lines — over the page ceiling of 150; split it along its H2 sections"
    [ "$n" -ge 15 ] || emit "$hard" "$f" "$n lines — under the page floor of 15; fold it into its map entry"
  fi
done

# Co-change, reported only: pages that changed together in each of the last five
# feature or amendment closes that touched either one (a phase close is part of its
# feature's close, not an independent one).
if [ -n "$GIT" ]; then
  RE='\]\[meta\] (feature-close|amendment-[0-9]+-close)'
  : >"$T/pc"
  while IFS= read -r f; do
    [ "$f" = "$MAP" ] && continue
    git log -E --grep="$RE" --format=%H -n 5 -- "$f" 2>/dev/null >"$T/c1"
    [ "$(wc -l <"$T/c1" | tr -d ' ')" = 5 ] || continue
    while IFS= read -r c; do printf '%s\t%s\n' "$f" "$c" >>"$T/pc"; done <"$T/c1"
  done <"$T/files"
  if [ -s "$T/pc" ]; then
    : >"$T/ct"
    cut -f2 "$T/pc" | sort -u | while IFS= read -r c; do
      git -c core.quotepath=off show --name-only --format= "$c" -- "$PD" 2>/dev/null | while IFS= read -r g; do printf '%s\t%s\n' "$c" "$g"; done
    done >"$T/ct"
    awk -F'\t' -v PC="$T/pc" '
      { t[$1 "\t" $2] = 1 }
      END {
        while ((getline l < PC) > 0) { split(l, a, "\t"); pg[a[1]] = 1; n[a[1]]++; cs[a[1], n[a[1]]] = a[2] }
        for (p in pg) for (q in pg) if (p < q) {
          ok = 1
          for (i = 1; i <= 5 && ok; i++) { if (!((cs[p, i] "\t" q) in t)) ok = 0; if (!((cs[q, i] "\t" p) in t)) ok = 0 }
          if (ok) print p "\t" q
        }
      }' "$T/ct" | sort | while IFS="$TAB" read -r p q; do
      note "$p" "changed together with $q in each of the last 5 closes that touched either — merge candidate"
    done
  fi
fi

if [ -n "$DUE" ]; then
  sort -u "$T/due"
  exit 0
fi
sort -t "$TAB" -k1,1 -k2,2 -k3,3 "$T/out" | awk -F'\t' '{ printf "%-4s  %s: %s\n", $1, $2, $3 }'
nf=$(grep -c "^FAIL$TAB" "$T/out"); nn=$(grep -c "^note$TAB" "$T/out")
echo "architecture-check: $nf FAIL, $nn noted"
[ "$nf" = 0 ]
