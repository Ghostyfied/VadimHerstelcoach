#!/usr/bin/env bash
# pre-commit-tests.sh — runs the fast tests before a git commit is allowed.
#
# The framework's commit gate (.claude/hooks/commit-gate.sh) calls this script
# and blocks the commit if it returns a non-zero exit code.
#
# The gate runs this script from the root of the tree being committed, and the
# command must test that directory's files. A runner inside a container, a VM
# or a remote host must be pointed at this checkout — otherwise the gate tests
# another tree and can report a pass for code it never read.
#
# Keep this fast. It runs on every commit, so its cost is paid many times per
# task. Put only the cheap tier here (unit tests); /implement runs the full
# verification commands from CLAUDE.project.md itself, once per task.
#
# If this gate flakes — fails on a commit whose code is fine, and passes on a
# re-run — fix the flaky test. Do not absorb it as a per-commit tax.

# ── The fast-test command ────────────────────────────────────────────────────
# Empty for now: the project has no stack yet (CLAUDE.project.md is still the
# template). Once /planning Setup has chosen one, put the command here as an
# array, one word per element. Examples:
#   FAST_TESTS=(npm run test:unit --silent)
#   FAST_TESTS=(uv run pytest tests/unit -x -q)
#   FAST_TESTS=(cargo test --lib --quiet)
#   FAST_TESTS=(go test -short ./...)
FAST_TESTS=()

if [ "${#FAST_TESTS[@]}" -gt 0 ]; then
  exec "${FAST_TESTS[@]}"
fi

# ── No command set ───────────────────────────────────────────────────────────
# Pass only while the tree holds nothing to test. As soon as a source root or a
# package manifest appears, block: a gate with no test command must not report
# a pass for code it never ran.
roots='src|tests|test|__tests__|spec|specs|lib|app|pkg|cmd|internal|crates'
if [ -r .claude/hooks/hooks.config.sh ]; then
  roots=$( . ./.claude/hooks/hooks.config.sh >/dev/null 2>&1; printf '%s' "${NDF_SOURCE_ROOTS:-$roots}" )
fi
manifests='package\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml|build\.gradle(\.kts)?|Gemfile|composer\.json|pubspec\.yaml|Package\.swift'

found=$(git ls-files --cached --others --exclude-standard \
  | grep -E "^((${roots})/|(${manifests})\$)" | head -5)

if [ -z "$found" ]; then
  echo "pre-commit-tests: no source, tests or package manifest in this tree yet — nothing to run."
  exit 0
fi

{
  echo "ERROR: this tree now holds code, but .claude/hooks/pre-commit-tests.sh has no test command."
  echo "Set FAST_TESTS in that script to the project's fast tests, then re-commit. Found:"
  printf '  %s\n' $found
} >&2
exit 1
