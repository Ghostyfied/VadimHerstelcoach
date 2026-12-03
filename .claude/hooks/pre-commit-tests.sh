#!/usr/bin/env bash
# pre-commit-tests.sh — runs tests before a git commit is allowed.
#
# This is a placeholder. Replace the line below with your project's test
# command. Examples:
#   uv run pytest tests/unit_tests/ -x -q
#   npm test --silent
#   cargo test --quiet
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
# task.
#
# If this gate flakes — fails on a commit whose code is fine, and passes on a
# re-run — fix the flaky test. Do not absorb it as a per-commit tax. A gate that
# cries wolf gets ignored, and then it is not a gate. A flaky commit gate is a
# bug in the project's tests, not a cost of using the framework.

echo "ERROR: .claude/hooks/pre-commit-tests.sh has not been configured." >&2
echo "Edit this script to run your project's tests, then re-commit." >&2
exit 1
