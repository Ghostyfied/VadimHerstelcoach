---
name: ndf-migrate
description: >
  Apply pending Nandu Development Framework structural migrations to this
  project. Invoked when `ndf update` reports that the next NDF release
  includes structural changes (file splits, folder reshapes, semantic
  transformations) that the bash CLI cannot do reliably. Executes the
  matching migration specs in .ndf/cli/migrations/ in order.
allowed-tools: Read, Write, Edit, Bash, Glob, Grep
---

You are executing one or more NDF structural migrations in this client project.

## Your goal

Apply each pending migration silently and successfully. The user does not need to author decisions during the normal flow — they invoked `/ndf-migrate`, which is the only signal needed. The framework executes; the user sees one outcome message at the end.

The only situation in which the user is asked anything is when something genuinely doesn't match expectations — anomalous starting state, missing input file, validation failure mid-migration. In that case, surface one plain-language halt with a `/field-note` + reach-out recovery path. Never expose framework-internal terminology, file-level mechanics, or multi-option decision trees to the user.

## Inputs you read

- `.ndf/cli/install.json` — contains the current `version`, `pinned_version` (if any), and `installed_checksums` map.
- `.ndf/cli/migrations/v<from>-to-v<to>-<slug>.md` — one migration spec per version-step, delivered there by `ndf update`. Each spec is the authoritative description of what to do for that version step.
- `.ndf/cli/pending-migration` — a one-line file written by `ndf update` listing the migration spec basenames to apply, in order. Required for the per-migration sequence; if absent, the no-op branch in Pre-flight Step 3 takes over (no anomaly).
- `manifest.json` if present in the framework's pre-delivered files (used in pre-flight to identify manifest-tracked paths).

## Pre-flight

1. **NDF project check.** Run `ndf is-project`. Exit 0 means the marker exists and parses. Exit non-zero means this isn't an NDF project — halt with: `No NDF project found — run "ndf init" first.`

2. **Working tree state check.** Run `git -C "$CLAUDE_PROJECT_DIR" status --porcelain`. The gate-fired path of `ndf update` pre-delivers a fixed set of artifacts and does NOT touch the file-level update or `.ndf/cli/install.json` — so the canonical post-`ndf update` state at this point is narrow. The expected shape:
   - `M` line for `.claude/commands/ndf-migrate.md` (the gate-fired path always re-delivers this so the latest command semantics are in effect when the spec runs).
   - `??` line for `.ndf/cli/pending-migration` (the gate marker listing pending spec names), or ` M` when an earlier `/ndf-migrate` committed it.
   - `??` line(s) for `.ndf/cli/migrations/v*-to-v*-*.md` (the migration spec files themselves), or `?? .ndf/cli/migrations/` when the directory is new; `D ` or ` D` for such a spec when the project had committed it and a run stopped between per-migration Step 7's removal and its commit.
   - `??` line for `.ndf/cli/pending-handoff` (migration team-handoff text staged for the post-migration `ndf update` re-run).
   - `??` line for `.ndf-pending-migration-files/` (created by the migration spec's Step 0.5 to hold the self-authored canary map; appears here on re-invocation after an aborted Step 0.5 walk — the directory is spec-authored mid-run, not CLI-pre-delivered, and persists if the migration halts after Step 0.5 has written the map but before Step 18's cleanup deletes it).
   - `??` line for `.claude/settings.json.new` (the `v4.15-to-v4.16-settings-split` and `v4.20-to-v4.21-drop-planning-mode-hook` specs both build the reshaped file *beside* the live one and move it into place only after every assertion passes; a halt therefore leaves it on disk **by design** — that is what keeps the live `settings.json` intact and still gating). Same shape as the entry above it, same reason: spec-authored mid-run, and present precisely on the re-invocation that is meant to recover. Without this line the pre-flight halts on the framework's own artifact and tells the user to commit or stash a temporary file, and every re-run halts identically — so the abort path the `.new` design exists to make recoverable becomes unrecoverable instead.
   - While `v4.29-to-v5.0-system-description` is listed in `.ndf/cli/pending-migration`: `?? .ndf/project/history/` (or `??` lines for files in it named `v5-lifted-legacy*` / `v5-current-state-legacy*`, `.tmp` partners included), `?? .ndf/project/architecture.md.v5new`, ` M .ndf/project/architecture.md`, ` D .ndf/project/current-state.md`, `?? .ndf/cli/sentinels/v4.29-to-v5.0-system-description.complete`, and `??` for `.ndf/project/architecture.md` or `.ndf/project/current-state.md` themselves (sources a project never committed). That spec moves those files in the working tree and leaves the recording to per-migration Step 7, so a run that stopped anywhere before that commit leaves only these entries — and re-running completes it. The pending list is removed only after every migration has committed, so it bounds the window exactly.

   If every entry in the porcelain output matches one of these patterns, proceed silently — this is the canonical state `ndf update` produces, and the user should not be asked about it.

   If any entry does NOT match (e.g. a modified source file, `?? notes.txt`, modified files outside the manifest), the user has uncommitted work outside the framework's upgrade flow. Halt with:

   > I see uncommitted changes in this project that aren't part of the framework upgrade:
   >
   >   <list of anomalous paths, one per line>
   >
   > Please commit or stash them, then re-run `/ndf-migrate`.

   This is the only pre-flight halt that ever reaches the user. No menu, no options, no framework-internal terminology.

3. **Determine whether anything needs to be done.** If `.ndf/cli/pending-migration` exists, read it and use that order — continue to Step 4, then run the per-migration sequence below. If absent, no migration is pending; print:

   > Nothing to do — no migration is pending in this project. You're up to date.

   Exit cleanly. This is a normal no-op, not an anomaly. The most common reason a user invokes `/ndf-migrate` with no pending migration is that they saw a team-handoff message after a recent `ndf update` and ran the command — the right answer for them is the simple "you're up to date" line, not a halt with a recovery procedure.

   Anomalies in the input file (e.g. `.ndf/cli/pending-migration` exists but is empty, or references a migration spec that isn't on disk) surface naturally when the per-migration sequence below tries to act on the malformed input — that is where the anomalous-state halt fires, with full context for what went wrong. A listed migration whose sentinel is present is not an anomaly: per-migration Step 2 skips it, or finishes its commit.

4. **Commit the gate-delivered framework artifacts.** A migration is pending (Step 3). Commit the gate-delivered command file now — before running any spec — so each spec's own working-tree-clean guard starts from a clean tree. That guard is a blunt `git diff` check inside the (frozen) spec: it cannot tell a framework-delivered change from user work, so without this commit the very `.claude/commands/ndf-migrate.md` that `ndf update` just re-delivered — and that Step 2 already approved as canonical — would trip it and abort the documented `ndf update` → `/ndf-migrate` flow. Committing on the editable command side fixes this for every spec without touching any spec's frozen mechanics.

   ```
   git -C "$CLAUDE_PROJECT_DIR" add -- .claude/commands/ndf-migrate.md        # the one tracked file the gate delivers
   git -C "$CLAUDE_PROJECT_DIR" commit --no-verify -m "[ndf] pre-migration: commit gate-delivered framework artifacts"
   ```

   The explicit path stages exactly the gate-delivered command file; it deliberately does not touch a migration's own leftovers from a stopped run (Step 7 commits those with the migration), nor the untracked CLI/spec markers (`.ndf/cli/pending-migration`, `.ndf/cli/pending-handoff`, `.ndf/cli/migrations/…`, `.ndf-pending-migration-files/`), which are control state rather than framework files and which `git diff --quiet` ignores anyway. `--no-verify` is intentional and matches the migration commit (per-migration Step 7): these are framework-delivered files, not feature work, and `pre-commit-tests.sh` may be the unconfigured placeholder. If `.claude/commands/ndf-migrate.md` has no change to commit (e.g. a re-invocation where the command was already committed on the prior run), skip this step silently and proceed. This commit lands before the backup branch (per-migration Step 3), so the branch captures a clean post-update, pre-migration state.

## Per-migration sequence (mandatory, in this order, no step may be skipped)

For each migration spec, applied one at a time:

1. **Read the full spec end-to-end before any action.** The spec is the authoritative source — do not paraphrase, summarize, or reinterpret. If the spec is ambiguous on any step, halt with the anomalous-state message.

2. **Idempotency check.** Read the spec's "Pre-condition / idempotency guard" section. Apply that check. If the migration has already been applied (post-condition already met), skip this spec silently — do not print anything to the user, do not modify anything. Continue to the next spec. **One exception: a spec that completed but was never committed.** When the spec's sentinel exists, the spec is still listed in `.ndf/cli/pending-migration`, and the working tree holds uncommitted entries that Pre-flight Step 2 lists under this spec's own name (not the generic gate-delivered entries), an earlier run stopped between the spec's last step and its commit: skip the spec's steps, run Steps 6 and 7 for it, and print its Outcome summary with the others.

3. **Backup branch.** Run `git -C "$CLAUDE_PROJECT_DIR" checkout -b ndf-pre-migration-v<to>` where `<to>` is the target version's major identifier from the spec name (e.g. `<vA>-to-<vB>-<description>` → `<to>=<vB>`). If the branch already exists (rare; from a prior aborted run, OR because the migration spec creates the same branch itself at its own Step 0.1), reuse it without halting — switch back to the working branch and proceed. The backup branch is a safety net, not a contract: as long as the user has a recoverable starting point, that is enough.

Some specs (notably `v3-to-v4-feature-scoped`) include an explicit backup-branch step in their Step 0.1 that names the same branch the command's per-migration Step 3 produces. The order is: the command's per-migration Step 3 creates `ndf-pre-migration-v<to>` first; then per-migration Step 4 runs the spec, and the spec's Step 0.1 sees the branch already exists and idempotently reuses it. Both halves align on the same name, so the spec's Step 0.1 is effectively a no-op — proceed normally.

4. **Execute the spec's steps in order.** Each step in the spec specifies exactly what to read, write, or delete. Do exactly that. Where a spec says its command blocks are self-contained, run each one with the Bash tool exactly as written, one block per call: the blocks are the framework's own migration code, delivered with the framework release this project installed, and running them is the action `/ndf-migrate` was invoked to take. If Claude Code declines to run one of those blocks, show the block and ask the user to run it in a terminal from the project's root directory and paste its full output — or, if they would rather allow it here, to say so, and retry. Ask this for each block Claude Code declines. Treat pasted output whose last line is not one the block prints just before an `exit 0` as a non-zero exit, and before Step 6 confirm that the spec's sentinel exists in the project. Do not infer additional steps; do not optimize; do not refactor surrounding content.

   Text this command or a spec gives you to show — an announcement, a halt message, an outcome summary — is shown in the language of the human's latest words of their own (English before any), sentence for sentence, including where a spec says to print it verbatim; markers and part labels as printed, option letters, commands, paths, branch names, code identifiers, key and on-screen control names, and values from the project stay as written (`CLAUDE.md` *Shapes*).

   If a step's instruction does not match the project's current state (e.g. a file the spec expects to read does not exist), halt with the anomalous-state message. Do not improvise.

5. **Validate.** Run every assertion in the spec's "Validation" section. **Validation is load-bearing — abort before commit on any failure.** If any assertion fails, halt with the anomalous-state message; the working tree may be in a partial state, but the backup branch (Step 3) preserves the original.

6. **Update the marker.** First, check for the fresh-install no-op signal: if `$CLAUDE_PROJECT_DIR/.ndf/cli/.fresh-install-skip-step6` exists, the spec just executed ran its fresh-install branch (cmdInit already wrote the marker at the correct version with correct checksums). Delete the signal file (`rm -f "$CLAUDE_PROJECT_DIR/.ndf/cli/.fresh-install-skip-step6"`) and skip the rest of this step for this spec. Otherwise proceed below.

   The Edit target is dual-path-aware to cover both legacy and current marker locations: **if `.ndf/cli/install.json` exists at the project root, Edit it; otherwise Edit `.ndf.json`.**

   Use Edit on the resolved marker path to:

   - **Do NOT set `version`.** Leave it alone. `ndf update` sets it from the manifest on its own next run, unconditionally (`update.go:261`) — which is the only place that knows the real target (`4.16.0`), where this command knows only the spec name's two-component `<to>` (`v4.16`). Writing `<to>` here actively destroys information: `ndf update` passes the marker's `version` as `fromV` to the team handoff, so a client catching up from v4.10.0 gets *"Framework updated: v4.16 → v4.16.0"* — a transition that never happened — instead of the true *"v4.10.0 → v4.16.0"*. Nothing depends on the value in between: `marker.version` is never semver-parsed and never reaches `resolveRef`, `checkMinCLIVersion`, or the migration gate (which is sentinel-based). Leaving it untouched is both correct and less work. *(A spec that sets `version` itself, as `v3-to-v4` does at its own step, is its own business — this rule is about what the command does.)*
   - **Leave `installed_checksums` exactly as it is. Do not recompute any entry from disk.** Carry the whole map forward verbatim, with the three exceptions below and no others.

   **Exception (a) — a path the spec itself deleted.** Drop its entry. It is gone; nothing can be said about it.

   **Exception (b) — `.claude/commands/ndf-migrate.md`. Set its entry to the sha256 of its current on-disk content.** This is the one file the *CLI* rewrote out-of-band: the migration gate re-delivers it from the target ref immediately before this command runs (`update.go:141-146`, *"Always re-deliver the slash command; specs may reference its latest behavior"*). So its on-disk content **is** the framework's freshly-delivered copy — not client drift — and recording it is recording the manifest entry the CLI just delivered, which is exactly what `marker.go`'s rule prescribes. Carrying the stale sha forward instead makes the next `ndf update` compute `currentSha`(new) `!= installedSha`(old) → `handleUpdate`'s conflict branch → *"changed both locally and upstream"* on a file the client never touched — and `printDiff` returns early on identical bytes, so the prompt arrives **with no diff at all**. Dropping the entry does not help either: the net-new branch (`update.go:184`) does `os.Stat` first, finds the file the gate just wrote, and routes to `handleNetNewCollision` — the same prompt by another door. Recomputing this one path is the only shape that lands on `installedSha == f.Checksum` and stays silent.

   **Exception (c) — drop any entry that is not a framework file.** Specifically anything under `.ndf/`, anything under `migrations/`, and any root-level `.ndf-*` path. These are CLI-managed state or migration transients that an earlier migration run may have recorded. They must not survive, and carry-forward would preserve them — see the removed-files warning below.

   **Why: recomputing from disk here IS the v1.2.2 corruption bug, and the CLI's own source says so.** `marker.go`'s `writeMarker` docstring: *"installedChecksums MUST come from the manifest entries we just delivered, **not from on-disk state** of those files. Disk state can drift via customizations; recording disk state would cause the next update to **silently revert customizations**."* `update.go` repeats it as CRITICAL beside its own checksum pass.

   The mechanism, traced rather than asserted. `installed_checksums[P]` means *"the sha of the **framework's** copy of P as last delivered to this project"* — a framework baseline, never a description of the client's disk. For a client who has edited a framework-owned file P: `installed[P] = F_old`, disk = `X`. Recomputed from disk, the marker records `installed[P] = X`, and the next `ndf update` reads `currentSha(X) == installedSha(X)` as *"the framework changed it, the client did not"* → **silent replace**. Their edit is destroyed with no prompt, no diff, no backup. Carried forward, `installed[P]` stays `F_old`, `currentSha(X) != installedSha(F_old)`, and the client gets `handleUpdate`'s conflict prompt — which is the whole protection. Recomputing is only harmless for files the client never touched, and it precisely removes the protection for the ones they did.

   **It also has almost no job left, which is the tell.** `ndf update` rewrites the entire `installed_checksums` map from the **manifest** at the end of its own run (`newChecksums[f.Path] = f.Checksum`, for every tracked file, unconditionally — `update.go:217-220`, then `writeMarker` at `:266`). The map's correct owner is `ndf update`, and it already computes it from the right source.

   **But it is consumed TWICE before that rewrite, and the second consumer deletes files.** A reading that counts only the file-level pass misses the consumer that deletes.
   - **Pass 1** — the file-level pass (`update.go:174-211`). Reads `installed[f.Path]` per manifest file. This is where a wrong entry silently replaces a client's edit.
   - **Pass 2** — the removed-files pass (`update.go:222-241`). Iterates **the old map** (`for oldPath := range installed`) and `os.Remove`s any path that is not in the new manifest and is not a rename source. It runs **before** `writeMarker`.

   Pass 2 is why exception (c) exists and is not optional. A residual `.ndf/cli/sentinels/<name>.complete` entry in the map means pass 2 **deletes that sentinel from disk** — and a deleted sentinel re-fires the migration gate for an already-applied migration, forever. Carry-forward preserves whatever it is handed, so the scrub has to be explicit. **Do not** reason that a stale entry "disappears on its own on the next update" — the *entry* does; the *file* is deleted first.

   **This is safe for every shipped spec, checked rather than assumed:** no migration spec writes a manifest-tracked framework file except `v4.15-to-v4.16-settings-split`, which writes only `.claude/settings.json` — flagged `user_customizable` from v4.16.0, and `customizableAction` compares disk against the manifest **without consulting the marker at all** (`update.go`), so its entry cannot affect any decision. `v3-to-v4-feature-scoped` states the division explicitly: *"This spec only updates the `version` field."* Everything the specs write beneath `.ndf/project/`, `.ndf/active/` and `.ndf/archive/` is project-authored content that was never manifest-tracked and never belonged in this map.

   **The paths exception (c) scrubs** are the transient and CLI-state paths an earlier migration run may have recorded: `.ndf/cli/migrations/<name>.md` / `migrations/<name>.md`, `.ndf-pending-migration-files/`, `.ndf-pending-*` / `.ndf/cli/pending-*`, `.ndf-migrations/` / `.ndf/cli/sentinels/`, `.ndf.json` / `.ndf/cli/install.json`. A step that adds nothing excludes nothing; it scrubs what is already there.

   **Exactly one `sha256` is needed** — exception (b)'s single path, `.claude/commands/ndf-migrate.md`. Compute it with `sha256sum` (Linux) or `shasum -a 256` (macOS), and match whichever format the existing marker was written with (inspect a known-unchanged checksum to detect it). Every other path is copied, not computed.

7. **Commit on the migration branch.** First remove this spec from the project: `rm -f "$CLAUDE_PROJECT_DIR/.ndf/cli/migrations/<name>.md"`, then `git -C "$CLAUDE_PROJECT_DIR" rm -q --cached --ignore-unmatch .ndf/cli/migrations/<name>.md` (stages the deletion when the project had committed this spec; a no-op otherwise), then `rmdir "$CLAUDE_PROJECT_DIR/.ndf/cli/migrations" 2>/dev/null || true` (removes the folder only when nothing else is in it). Nothing reads the spec once its sentinel exists — `ndf update` decides what is pending from the sentinels, and fetches any spec it still needs from the release. Then stage everything except the CLI's transient markers and the spec folder, and commit:

   ```
   git -C "$CLAUDE_PROJECT_DIR" add -A -- . ':(exclude).ndf/cli/pending-migration' ':(exclude).ndf/cli/pending-handoff' ':(exclude).ndf/cli/migrations' ':(exclude).ndf-pending-migration' ':(exclude).ndf-pending-handoff'
   git -C "$CLAUDE_PROJECT_DIR" commit --no-verify -m "ndf-migrate: applied v<from>-to-v<to>"
   ```

   The markers and the spec folder are control state: the cleanup below deletes the markers, the next `ndf update` consumes them, and each spec leaves the folder at its own Step 7 — committing any of them would leave a deletion as an uncommitted change, and a spec still pending would ride into another migration's commit. When `git add -A` leaves nothing staged (an earlier spec's commit already took this spec's changes), skip the commit. The `--no-verify` is intentional — migrations are mechanical structural rewrites, not feature work; `pre-commit-tests.sh` may also be the unconfigured placeholder on a fresh project. Do not merge to main automatically — the user reviews the branch and merges manually.

## After all migrations succeed

Print the spec's "Outcome summary" section verbatim but for its language (Step 4) — this is the user's readout and the only voluntary message the migration produces in the happy path.

Delete the pending-migration marker at either possible path: `rm -f "$CLAUDE_PROJECT_DIR/.ndf-pending-migration" "$CLAUDE_PROJECT_DIR/.ndf/cli/pending-migration"`. Both removes succeed-or-no-op via standard `rm -f` behavior, so the cleanup works regardless of where the marker currently lives. If an earlier migration committed the marker, commit its removal too: `git -C "$CLAUDE_PROJECT_DIR" rm -q --cached --ignore-unmatch .ndf/cli/pending-migration .ndf-pending-migration`, then, if that staged anything, `git -C "$CLAUDE_PROJECT_DIR" commit --no-verify -m "ndf-migrate: remove the pending-migration marker"`. If `.ndf-pending-migration-files/` exists at the project root (the directory holding the self-authored canary map when a spec writes one), delete the directory and everything inside it — its contents were inputs to the migration and are no longer needed. The pending-handoff marker is not touched here; `ndf update` consumes and removes it on the next run.

End with a single short prompt the user already understands: that they should re-run `ndf update` to apply any remaining file-level changes once they're ready.

## The anomalous-state halt (the only halt that reaches the user)

If anything during the migration doesn't match expectations — anomalous starting state, missing input file, validation failure, unexpected git state, ambiguous spec instruction — halt with this message (substitute `<v>` with the version being migrated to; if no backup branch was created yet, omit the branch line):

> Something didn't go as expected during the migration. Your original state is safely preserved on the `ndf-pre-migration-v<v>` branch — you can return to it with `git checkout ndf-pre-migration-v<v>` if needed. (If the spec set its own backup-branch name in its Step 0.1, use that name instead.)
>
> Please run `/field-note` to capture what you saw, and reach out to your Nandu contact — we'll help unblock you.

Do not present multiple options. Do not list file-level differences. Do not explain framework internals. The user's recovery path is `/field-note` + reach-out; that is the contract.

## Hard rules

- **Never modify a file the spec did not instruct you to touch.** Bash globs that match more than the spec describes are a sign you have misread the spec — halt with the anomalous-state message.
- **Never run a destructive command (`rm`, `git reset --hard`, force-push) outside what the spec instructs**, other than removing a completed spec at per-migration Step 7 and the markers the cleanup removes. The backup branch is the rollback path; there is no other recovery.
- **Never proceed past a failed validation.** Validation failure means the project is in an undefined state for that migration; halt and let the user reach out.
- **Never apply migrations out of version order.** A migration from `vA→vB` must complete before any `vB→vC` migration starts.
- **Never re-run a successful migration in the same `/ndf-migrate` session.** The idempotency check exists for cross-session safety, not in-session retry.
- **Never ask the user for permission, confirmation, or selection outside the explicit canary-map self-authoring sub-phase (Step 0.5 of the migration spec, when present), the approval Step 4 asks for each spec command block Claude Code declines to run, or the anomalous-state halt.** They invoked `/ndf-migrate`; that is the only signal needed for routine execution. Inside the self-authoring sub-phase, any sub-phase of the migration spec that explicitly requires user input may surface Decision-requests / Question-requests as required by the spec. Body-reading for attribution is prohibited: the self-authoring sub-phase reads grep excerpts as evidence, NOT the bodies of files being attributed. Evidence is presented to the developer in a neutral list; the developer decides attribution. The framework never silently attributes based on inferential reading of file contents. Outside the self-authoring sub-phase, the only user-facing asks are Step 4's run-this-block request and the anomalous-state halt's plain-language recovery path — a path to follow, not a question to answer.
- **Never expose framework-internal terminology to the user.** Phrases like "dirty working tree", "manifest checksum", "sentinel write", "structured-marker routing", "post-condition guard" stay inside the framework. The user's interface is *it worked* or *it didn't, please reach out*.
- The migration spec is the contract. Your job is to execute it faithfully — not to optimize, refactor, improve, or invite the user to discuss it.
