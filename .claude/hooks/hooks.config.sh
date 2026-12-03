#!/bin/sh
# NDF hooks — project settings.
#
# THIS FILE IS YOURS. The framework creates it once and never replaces it, so
# your edits survive every `ndf update`. Put project-specific hook values here.
#
# The hook scripts next to this file (commit-gate.sh, plan-check.sh, ...) are the
# framework's, and it updates them for you — which is how hook fixes reach you at
# all. An edit to one of those is not silently discarded: it makes the next update
# that touches that file stop and ask you, and skipping (the default) keeps your
# edit and costs you the fix. That is why this file exists — put your settings
# here and nothing will ever ask.

# Which top-level directories hold your source and tests.
#
# plan-check.sh gates Write/Edit under these paths: it blocks unless you are on a
# feature branch AND the active feature has a matching task file. Paths outside
# this list are not gated at all.
#
# Format: an extended-regex alternation of top-level directory names. No leading
# ^, no trailing /, no spaces — plan-check.sh adds those.
#
# Add your roots if your layout differs from the default, e.g.:
#   NDF_SOURCE_ROOTS='src|tests|packages|services|apps'
#
# Delete the line (or the file) to fall back to the framework default.
NDF_SOURCE_ROOTS='src|tests|test|__tests__|spec|specs|lib|app|pkg|cmd|internal|crates'
