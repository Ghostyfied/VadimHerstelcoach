# Nandu Development Framework — Methodology

This is your guide to using the Nandu Development Framework (NDF) on a project. It covers what to do at setup, how the workflow operates day-to-day, and what each piece of the framework is for.

This file does not explain *why* the framework is shaped the way it is — for that, contact Nandu. It explains *what to do* and *what each component does*.

---

## First-time machine setup (joining an existing NDF project)

If your team is already on NDF (you're cloning a project, not creating one), three steps:

```bash
# 1) Install the CLI (one-time per machine)
curl -fsSL https://raw.githubusercontent.com/nandu-org/nandu-dev-framework-cli/main/install.sh | bash

# 2) Set your tokens (one-time per machine — interactive prompt with hidden input)
ndf login

# 3) Verify your local project is current
cd <project>
ndf update
```

`ndf login` prompts for two GitHub PATs (framework and field-notes) and saves them to `~/.config/nandu/config.json` (mode 0600). Your team distributes the PAT values via whatever secure mechanism you use — password manager share, encrypted vault, internal secret store. The framework is agnostic to the sharing mechanism.

Each NDF release declares a minimum CLI version (see `manifest.json` → `min_cli_version`); running an older CLI against a newer manifest produces a "CLI too old" message. On CLI v2.3.0+, run `ndf self-update` for channel-specific update instructions — the command detects your install channel and prints the matching command. On CLI v2.2.0 or earlier (where `ndf self-update` doesn't exist yet), re-install via your original install channel: Homebrew users `brew upgrade nandu-org/tap/ndf`, Scoop users `scoop update ndf`, or re-run the `install.sh` / `install.ps1` one-liner from the README. Check your installed version with `ndf version`.

The project's `fieldnotes_repo` lives in `.ndf/cli/install.json` (committed in the project repo), so cloning the project gives you the right value automatically. You don't need to set it yourself.

If `ndf update` reports drift or asks you about diffs, your local copy is out of sync with the framework version on `main` — see *Updates* below. If the next release includes a v3→v4 migration, see the v3→v4 note in that section.

Use `ndf config show` at any time to verify your resolved credentials and the project's `fieldnotes_repo`. PATs are masked in the output.

Before your first session, read *Session settings: model, effort, context* below.

---

## First-time project setup

After running `ndf init`, two files need configuration before the framework is functional. Each will fail loudly if you skip it. (A third file — `CLAUDE.project.md` — is filled in by Setup on your first `/planning` invocation, so you don't need to hand-edit it before invoking the workflow; the manual path is available if you prefer to populate it ahead of time.)

**1. Configure `.claude/hooks/pre-commit-tests.sh`** — the script the framework calls before each `git commit`.

The shipped version errors immediately. Replace its body with the command for your fast tests — the ones cheap enough to run on every commit:

```bash
#!/usr/bin/env bash
exec <fast-test-cmd>   # e.g., npm run test:unit --silent, cargo test --lib --quiet, go test -short ./...
```

The hook blocks any commit if this script returns non-zero. Tests must pass before commits land. **Configure this before your first `/planning`** — Setup commits the foundation documents, and the unconfigured hook will reject those commits and surface a decision-request asking you to fix the script. `ndf update` never overwrites your configured script — it's flagged customizable, so your version is preserved (and noted in the update summary) even though the framework tracks the file.

The gate runs this script from the root of the tree being committed — the worktree, when you commit from one — and the command must test that directory's files. If your test runner lives in a container, a VM or on a remote host, point it at this checkout; otherwise the gate tests another tree and can report a pass for code it never read.

Keep this script fast — it runs on every commit, so its cost is paid many times per task; `/implement` runs your full verification commands itself, once per task, before the task closes. If the script ever flakes — fails on a commit whose code is fine, passes on a re-run — fix the flaky test rather than living with it; a gate that fires at random is one people learn to ignore.

**The test run has a time limit: 540 seconds by default.** A run still going at that point is stopped, and the commit is blocked with a message saying so. Claude Code stops a hook that reaches its `timeout` (600 seconds unless set) and then lets the commit proceed, so the gate ends the run and blocks before that point. If your commit-time tests need longer, raise `timeout` on the commit-gate hook in `.claude/settings.json`:

```json
{ "type": "command", "command": "sh \"$CLAUDE_PROJECT_DIR/.claude/hooks/commit-gate.sh\"", "timeout": 960 }
```

The tests get that value minus a margin of one tenth, at most 60 seconds — 900 seconds here. After raising it, start a new session: Claude Code can keep the old value for a while after the file changes, so within a session the gate never uses more time than it already used, and the raised value applies from the next session. Keep the commit-gate hook registered in `.claude/settings.json`: that is the only place the gate reads its `timeout` from.

When the gate stops a run, it stops the test script and the processes the script started on this machine that respond to TERM. Tests running inside a container, a VM or on another host keep running unless your script stops them when it receives TERM. Don't let the script signal its whole process group (for example `trap 'kill 0' EXIT`): the gate is in that group, so it blocks the commit when that happens, even when the tests pass. Stop only the processes the script started — for example `trap 'kill $(jobs -p) 2>/dev/null' EXIT`.

**2. Extend `.claude/settings.json`** — the permissions allow-list for your stack.

The shipped `permissions.allow` contains universal defaults (generic shell utilities, git read-only commands, and `Bash(curl*api.github.com*)` for `/field-note`). It does NOT include entries for your project's test runner, linter, type checker, or package manager — add those now, or Claude Code will pause for permission approval on every verification call.

```json
"allow": [
  "Bash(<test-runner>*)",
  "Bash(<linter>*)",
  "Bash(<type-checker>*)",
  "Bash(<package-manager>*)"
]
```

Examples by stack (pick the shape that matches yours):
- Python+uv: `Bash(uv run pytest*)`, `Bash(uv run ruff*)`, `Bash(uv run mypy*)`, `Bash(uv pip*)`, `Bash(uv sync*)`
- Node: `Bash(npm test*)`, `Bash(npm run lint*)`, `Bash(npx tsc*)`
- Rust: `Bash(cargo test*)`, `Bash(cargo clippy*)`, `Bash(cargo check*)`

The framework default already includes `Bash(curl*api.github.com*)` in the allow-list — this is what `/field-note` uses to push submissions via the GitHub Contents API. Don't remove it unless you've also disabled `/field-note`.

**The framework ships `PreToolUse` hooks** (commit-gate, push-guard, plan-check). `.claude/settings.json` registers them; each hook's logic lives in its own file under `.claude/hooks/`. The plan-check hook blocks `Write` and `Edit` operations on source/test directories unless a matching task file exists in the active feature's folder AND the current branch is a recognised feature branch — or the branch is a `fix/<slug>` branch, which `/fast-lane` works on without a task file. It sees those two tools only: a file written through the Bash tool (a redirection, `sed -i`, a script) is not checked, and plan-before-code applies to it all the same. If your project needs that enforced, do it in a git hook or in CI.

**To change what plan-check gates, edit `.claude/hooks/hooks.config.sh` — never the hook scripts themselves.** The default set covers common stack roots (`src`, `tests`, `lib`, `app`, …). If your source or test directories live outside it, set `NDF_SOURCE_ROOTS` in `hooks.config.sh`:

```sh
NDF_SOURCE_ROOTS='src|tests|packages|services'
```

Otherwise plan-check won't gate writes to those paths. `hooks.config.sh` is yours: the framework creates it once and never replaces it, so your edits survive every update, and it is never something you get asked about. The hook scripts beside it are the framework's, and it updates them for you — which is how hook fixes reach you at all. Edit one directly and you opt yourself out of that: the next update that touches it stops and asks you, and skipping (the default answer) keeps your edit and quietly costs you the fix. That is the trap this release exists to remove — so keep your settings in `hooks.config.sh`, where nothing will ever ask. If `hooks.config.sh` has a syntax error, plan-check blocks writes and says so; fix the file, or delete it to fall back to the defaults.

After these two files are configured, the framework is operational. Skip either and the workflow will break in obvious ways. (CLAUDE.project.md is established by Setup on your first `/planning` — you can either fill it in beforehand if you prefer the manual path, or let the guided interview do it.)

### Greenfield vs. brownfield Setup

Setup runs the first time you invoke `/planning` and establishes the project layer (`.ndf/project/project.md`, `CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`). It takes one of two paths.

**Greenfield (new project).** Setup walks the four-step interview end-to-end in cognitive dependency order. You answer; the agent drafts; you confirm each step. After the four steps land, Setup is a silent no-op on every subsequent `/planning` invocation.

**Brownfield (existing project adopting NDF).** Setup runs a scan-and-confirm hybrid. The agent inspects package files, test scripts, lint configs, and existing docs to draft candidate foundation documents, then walks each section through a per-section Decision-request: Accept the draft as-is, Override with your own content, or Skip and fill in later. It ends by drafting the system map (`.ndf/project/architecture.md`) from your top-level source directories, confirmed with you the same way — see *The system description*.

Setup is a one-time, one-developer operation in either path. If your team has parallel branches when adopting NDF, designate one developer to run Setup first; the others pull main once it merges. `/planning` has a sister-branch coordination check that surfaces in-flight Setup commits on other branches.

---

## The workflow

Two commands, run in order:

```
/planning   →   /implement
```

You don't write code outside this loop. There is no ad-hoc path. There are two exceptions: the hotfix protocol (production emergencies only — see `/implement` for the protocol), and `/fast-lane`, which you type to change a value and leave the code as it is (see `/fast-lane` below).

If you ask Claude for implementation work without first running `/planning`, the framework instructs Claude to refuse and tell you to run `/planning` — or, when all you want changed is a value, to type `/fast-lane` yourself.

Work is organized by **feature**. A feature is one user-visible capability shipped end-to-end on its own branch. `/planning` creates a feature folder under `.ndf/active/<slug>/` holding the feature's spec, design, tasks, decisions, open-questions, and current-state. Project-wide artifacts live alongside in `.ndf/project/`. Multiple features can be in flight in parallel, each owned by one developer.

The process is **scale-adaptive**. For S-size work (under 10 minutes AND 1-2 files), `/planning` is one clarify exchange, a 3-line spec, one-sentence design, and one task entry — under 5 minutes total. For L-size work it's deeper. The stages always happen; they just collapse to their minimum for small work.

---

## Session settings: model, effort, context

**Model and effort level.** Run your Claude Code session on the Opus family (`/model opus`; Fable where your plan has it) at effort `high` (`/effort`): current models start one level lower, and `high` is the level the framework's own implementer runs at. The framework's agents — the reviewers, the implementer, the acceptance verifier and the cold reader — each pin their own model family and effort level in `.claude/agents/`. Within a family an agent follows your session's exact model, and an effort level set in the environment (`CLAUDE_CODE_EFFORT_LEVEL`) applies to the agents too; otherwise your session's `/model` and `/effort` govern the main session only. Where `sonnet` does not resolve to the current Sonnet (Amazon Bedrock, Google Cloud, Microsoft Foundry, Claude Platform on AWS, or a Claude Code that has not picked it up yet), point the alias at a current Sonnet with `ANTHROPIC_DEFAULT_SONNET_MODEL`, or set `model: opus` on `planning-quality` in its agent file (that file then diff-prompts on later updates). An older Sonnet may not support effort levels at all; the framework is exercised on the Anthropic API.

**Prompt cache.** Add `"promptCacheTtl": "1h"` to your project's `.claude/settings.json` (Claude Code 2.1.243 or later; new projects get it from `ndf init`). On an API key, a cloud provider or usage credits the conversation then keeps its cache for an hour instead of five minutes, so a wait longer than five minutes — a full test run, a pause between your answers — does not pay to rebuild it; cache writes cost more at one hour. On a subscription within its included usage nothing changes.

**Context is yours to watch.** The agent never stops on a guess about its own context usage, and a chained `/implement` run does not pause between tasks. Set up a context-usage statusline in Claude Code and keep an eye on it: at about 40% stop starting new work; at about 60% finish the step you are on, commit, and `/clear` — in a chained `/implement` run that means asking the agent to stop after the current task (it stops once that task has fully closed, including its per-task squash when squashing is on) and resuming with `/implement`. `/clear` between features regardless, and when the agent starts repeating itself or losing the thread; `/compact` mid-task when the accumulated state has to survive.

---

## Commands

### `/planning` — plan before code

Covers the full pre-implementation lifecycle: Setup → Clarify → Specify → Research → Design → Tasks. Stage-aware — checks what already exists in the active feature's folder (and the project layer) and routes to the right stage rather than starting from scratch.

`/planning` does three kinds of work:

- **Feature-create.** New feature from scratch. The agent creates the active feature folder (`.ndf/active/<slug>/`) and walks all five stages, scaled to size.
- **Feature-amend.** A shipped feature needs follow-up work — invoke `/planning` and name the shipped feature to start (e.g., "amend the billing feature to add X"). The folder moves from `.ndf/archive/` back to `.ndf/active/` for the duration (a feature not yet shipped is amended where it is); amendment artifacts land under `amendments/a<NN>-<slug>/`. See *Amendments — reopen pattern* below for full mechanics.
- **Setup.** First-time project setup. Establishes the project layer (`.ndf/project/project.md`, `CLAUDE.project.md`, `.ndf/project/conventions.md`, `.ndf/project/testing.md`). Runs at the first `/planning` invocation; silent no-op afterward. Greenfield walks the full interview; brownfield runs scan-and-confirm (see *First-time project setup* above).

The agent's mode classification (announced at the start of each invocation) gives finer-grained detail within feature-create and feature-amend — see *`/planning` modes* below.

**Pacing — one question, not a stop at every stage.** When the goal is clear at the outset, `/planning` asks once, up front, whether to run the stages through in a single pass or walk them stage by stage. Choose run-through and the agent proceeds on its own judgment and brings you the finished plan to review at the end — stopping earlier only if a real decision comes up or a quality check flags something. Choose to walk it, or leave the goal ambiguous, and it paces the stages with you as before. Either way you get a final review of the complete plan before `/implement`.

**Research is a standard stage.** Planning runs the research stage by default — validating best practices and checking unfamiliar dependencies or patterns before committing to a design — rather than treating it as optional. It collapses only when the change is genuinely trivial and unambiguous. When it runs, what it found that the design will rely on — measurements, probe results, readings of a library's source, your answers to its questions — is written into the spec under *Research findings*, each with its source, and committed; your rulings go to `decisions.md` as you give them. A planning session you pause or clear during or after research picks up from the spec.

**Earlier records about the code you change are looked up.** When a plan changes existing code, the spec's *Impact analysis* also names what it searched for and lists the feature's decisions and open questions that mention it, each with what the plan does with it: keeps to it, replaces it with a new decision, resolves it, or leaves it open. When there are none, it says `None`. In `/planning`, a design, a revision or a plan correction that starts touching other code adds its records the same way before it is reviewed. A plan correction, or a revision after the final plan review, that would replace an earlier decision asks you first.

`CLAUDE.project.md` is loaded into every LLM call's system prompt; the other three project-layer files are load-on-demand. Keep `CLAUDE.project.md` tight.

If the project layer is incomplete when `/implement` is invoked (foundation documents missing or template placeholders unresolved), `/implement` halts and tells you to run `/planning` first. The hotfix protocol is exempted.

**Outputs.** Project-layer artifacts (established by Setup) live in `.ndf/project/`:
- `project.md` — what the project is, who owns it, what success looks like; also carries `## Open questions (cross-feature)` for the rare genuinely cross-feature OQ
- `architecture.md` — the system map: what the system is made of, how the parts connect, where state lives, how it is deployed. Read it first. One page per part lives under `architecture/`; see *The system description*
- `roadmap.md` (optional) — the forward look: features planned but not yet opened. Feature status lives in the feature folders — see *Active vs. archive folders*
- `conventions.md` — project conventions
- `testing.md` — testing guide (taxonomy + framework-trust list)
- `history/` — earlier project-level records that a framework migration moved aside

Feature-layer artifacts (per `/planning` feature-create run) live in `.ndf/active/<slug>/`:
- `feature.md`, `spec.md`, `design.md`, `tasks.md` — the planning chain (phased features replace feature-root `spec.md` and `design.md` with a single `cross-phase.md`; see *Phased features* below)
- `decisions.md` / `decisions-archive.md` — decisions for this feature
- `open-questions.md` / `open-questions-resolved.md` — open questions for this feature
- `current-state.md` — implementation state for this feature
- `meta.yml` — feature metadata

In `/planning`, after every write to a planning artifact — other than a change that touches only the parked list described under *Parked findings* — the `planning-quality` reviewer fires to check internal consistency, completeness, and cross-artifact coherence within the active feature's folder plus the project layer; during an `/implement` task it runs at the task's review and close-out and on each plan correction. Cross-feature drift surfaces as warnings during design. When a design or a correction also goes to the design reviewers, all of them review it together and the agent answers every finding in one pass; then `planning-quality` looks again, together with each reviewer whose finding that pass fixed, and a design or security reviewer that still flags after that second look comes to you; `planning-quality`'s own blocking findings are fixed and reviewed again until none remains. When `planning-quality` finds a fact stated in several places that no longer agree, its finding lists every place it saw, and the agent corrects them together before the next review.

**Claims about your system are grounded, not guessed.** (Its sibling for *why* questions is *Asking why something is the way it is*, under **Working with features**.) During Clarify, when the agent asserts a hard fact about your system — that a data structure (a table, field, or type) exists, doesn't, or has a given shape — it grounds the claim in the authoritative source it read, or surfaces it as a hypothesis for you to confirm rather than stating a guess as fact. A confidently-worded claim you're asked to confirm is this discipline working, not indecision. (Cross-phase and cross-feature dependency claims get the same treatment — see *Phased features*.)

**Load-bearing behaviour is grounded, not guessed — your own system's included.** The same discipline covers how an external library or API *actually behaves*, **and how your own project actually behaves** — what a component really renders, what a service really returns, whether a code path is really reached. During Research, when a plan is about to pin such a behaviour — the kind of assumption that, if wrong, forces a rewrite mid-implementation — and reading the source can't settle it, the agent runs a quick throwaway check against the real thing and cites what it observed, rather than trusting the docs or its own familiarity. Assumptions about your own system are the easier ones to get wrong, because they feel known. What one of your pages shows — a size, a colour, a spacing — is always checked on the running page, never read off the code that produces it; if the agent can't render the page itself, it asks you to measure the value in your browser's inspector before the plan relies on it.

When it genuinely can't check at planning time — the behaviour needs infrastructure, a credential, or a live service that isn't up yet — it marks the assumption `VERIFY-AT-IMPLEMENT`. You'll then see that assumption **checked against the real thing at the start of the task that depends on it**, before any code is written against it; if it turns out to be false, the plan gets corrected first. The mark means "couldn't check yet", never "didn't bother". Apart from that one measurement, you don't do anything for any of this — it just means the plan's load-bearing assumptions have been confronted with reality rather than shipped as guesses.

Occasionally a check declared on one task turns out to need something a later task builds — the page it renders, the route that drives it. When that surfaces mid-implementation and the agent can cleanly identify which task builds the missing piece, it moves that check onto that task, tells you in a short note, and closes the current task; the later task then can't close without running the check. Nothing for you to do — the note is so the move is visible, not a question, and if you'd rather it had been verified in place, say so and that lands as a follow-up. When the receiving task isn't clean to identify, the agent asks you instead.

**Phasing.** At Stage 5 (Tasks), for L-sized features with natural staging, `/planning` will surface a Decision-request asking whether to phase the work inside the feature. Each phase runs on its own branch under the feature (see *Phased features* below for the branch shape); phase merges to the feature's integration branch are tagged. Most features don't need phasing.

**Permission mode.** Auto Mode works for both `/planning` and `/implement`. It auto-approves routine tool calls but never skips a Question, a Decision-request, or a stage review — so `/planning` keeps you in the loop in any mode (its stage gates, the planning-quality gates, and the blocking final plan review do that, not the permission mode). Auto Mode is the recommended posture for `/implement`.

After each stage's planning-quality review passes, `/planning` commits the writes autonomously. Setup commits are scoped per foundation artifact (`[plan][foundation] project` / `project-md` / `conventions` / `testing`). Feature-stage commits use feature-derived prefixes (`[plan][specify] <slug>`, `[plan][design] <slug>`, `[plan][tasks] <slug>`, and `[plan][research] <slug>` when research wrote its findings). Legacy features carry `<NNN>-<slug>` in those prefixes. Multiple commits per stage on the revise path is normal.

### `/implement` — implementation with review gates

Implements one feature (or one amendment), **chaining through the task queue automatically**. You invoke `/implement` once; the main agent runs the per-task loop and advances to the next task on PASS. The loop continues until the queue is exhausted or a halt condition surfaces (the agent will tell you why and ask). An instruction such as "run it without questions" does not skip a stop: a halt, a question or decision request, or an approval still stops the run and waits for you. You do not invoke `/implement` per task.

**Test runs.** Each task checks its work with the tests it touches. Before the task closes, `/implement` runs your full verification commands once on the task's final code; if they fail, it fixes the failure, has the fix reviewed and runs them again, or stops and tells you. At feature close the full suite runs again unless it has already passed on the same code.

**Feature ship.** When the last task closes, `/implement` automatically runs feature-close: it moves the folder to `.ndf/archive/` and commits the close, presents your merge/PR options, posts a close summary in chat, and on a local merge tags `feature-<slug>-complete` (legacy features tag as `feature-<NNN>-<slug>-complete`). There is no separate ship command. Once a feature or amendment branch has merged, it is deleted on origin and locally — by `/implement` after a local merge; on the pull-request path by whoever merges it (or the host's delete-on-merge setting), with each developer removing their local copy, and every other clone running `git fetch --prune`. Phase branches are deleted at the feature's close. The merge commit and the tag carry the history.

**Closed but not merged yet.** If you open a pull request or keep the branch, the feature is closed but not tagged; the close summary says so. Ask `/planning` for more work on that branch and it reopens the feature there instead of starting an amendment. The tag is placed once the branch is merged: by you on the merge commit, or by `/planning` the next time it amends the feature from the branch it was merged into. For an amendment, tag the merge yourself — the close summary gives the command. If the merge conflicts on the feature's folder because your base still holds its planning-time copy under `.ndf/active/`, keep the `.ndf/archive/` side.

`/implement` works from a feature-derived branch:
- `feature/<slug>` — feature-create work (a flat feature, or a phased feature until `/implement` first runs on it). Legacy features: `feature/<NNN>-<slug>`.
- `feature/<slug>/integration` — a phased feature's integration branch: phases are cut from it and merge back into it.
- `feature/<slug>/phase-<phase-slug>` — per-phase work inside a phased feature. Phased features created under v4.2–v4.5.0 keep their `feature/<slug>/phase-M-<phase-slug>` shape (legacy phased feature on a legacy feature: `feature/<NNN>-<slug>/phase-M-<phase-slug>`).
- `feature/<slug>-amendment-<NN>` — amendment work on a feature, usually a shipped one. Legacy: `feature/<NNN>-<slug>-amendment-<NN>`.
- `hotfix/<slug>` — production emergencies (see hotfix protocol).

Each task follows red-green-refactor:

1. Read existing patterns in the codebase
2. Write a failing test from the acceptance criteria
3. Write the minimum code to pass
4. Refactor
5. Run verification (your test/lint/typecheck commands)
6. Commit with `[<slug>][task-N]` prefix (or `[<slug>/<phase-slug>][task-N]` inside a phased feature). Legacy phased features keep `[<slug>/phase-M][task-N]`; legacy features use `<NNN>-<slug>` in place of `<slug>`.

After each task's commit, reviewers fan out against the diff. The reviewer set depends on what the diff touches and what the task declared — never on how big the task is (see *Task classes* below).

**Three commit shapes per task:**

```
[<slug>][task-N] <short description>            ← red-green-refactor
[<slug>][task-N][fix] <reviewer>: <one-line>    ← reviewer fixes that touch code or need a re-review, and the fix when the full test run at task close fails
[<slug>][task-N][meta] close-out                ← Status flips, decisions, current-state, wording-only fixes
```

A **wording-only fix** is a reviewer finding answered entirely by editing a comment, a docstring, or record text — nothing executable, no test. Those ride into the close-out commit rather than getting a `[fix]` commit of their own.

When a task's review shows the plan itself was wrong and the agent corrects it, the corrected planning files land in a `[meta]` commit of their own, before the fix code: `[<slug>][task-N][meta] correction`.

Legacy features carry `<NNN>-<slug>` in place of `<slug>` in these prefixes.

**One close commit per ship.** When a feature ships, everything the close writes — the final record updates and, when the folder moves, the move to `.ndf/archive/` — lands in one commit: `[<slug>][meta] feature-close`, or `[<slug>][meta] amendment-<NN>-close` when an amendment ships.

**One commit per task (optional).** By default you'll see a few commits per task — the code change, any reviewer auto-fixes, and a close-out commit that updates the framework's tracking files. If your team reviews commit-by-commit and would rather see a single commit per task, turn on squashing:

1. Add to `CLAUDE.project.md`:
   ```
   ## Commit style
   Squash per-task commits: on
   ```
2. Allow the one git command the squash needs beyond the defaults — add `Bash(git reset --soft:*)` to the `allow` list in `.claude/settings.json` (the same list you extend during setup; `--soft` only re-labels commits, it never discards work).

With it on, `/implement` collapses each task into one `[<slug>][task-N]` commit on the branch — you'll see one commit per task instead of several. How the task is built and reviewed is unchanged. One thing to expect: while it's on, a task that touched code runs your commit script (`.claude/hooks/pre-commit-tests.sh`) once more (at implement time; a docs-only task runs none, and it never affects reviewers or the final result). It squashes only unpushed local history, so push the branch once the feature (or phase) is done, as usual. A task whose branch picked up someone else's commits while it was being closed (a pull brought them in) is left as separate commits, and so is a task whose plan you corrected through `/planning` after its code was committed. A plan correction the agent makes during the task's review folds into the task's one commit. The close commit at ship stays a commit of its own. Leave it off — the default — to keep the three commit shapes above.

**Amendment ship — tier-1 wrap-up.** When an amendment's last task closes, the agent appends a 1-3 sentence summary of what the amendment changed to the feature's amendment changelog. For flat features, that lands in `spec.md` under `## Changes since v1.0`. For phased features (v4.6+), it lands in `cross-phase.md` under `## Spec` → `### Changes since v1.0`. (Pre-v4.6 phased features on stale branches still use `spec.md`.) This is async — committed in the amendment's close commit; no user input required. The main spec body is never modified.

**Direct vs. dispatched.** For isolated `/implement` calls at S or M size (one invocation, intent to `/clear` after), the agent works in the main session directly. For tasks inside an active feature chain or for L-sized isolated work, the agent dispatches to a `task-implementer` subagent — except the tasks of a docs-only feature that writes or redraws the whole system description (*The system description*, below), when they write only the description, the lines that point at it, and `.ndf/project/history/v5-lifted-legacy.md` (where cross-feature decision sections found back in `architecture.md` move); those the agent runs itself. Both are correct; you don't choose.

### `/fast-lane` — change a value without a plan

For a change that alters a value and leaves the code as it is, however your project loads its settings: an amount (a page size, a timeout, rows per batch, a retry count), a wording (a label, a message, a log line) or a style — how something looks, such as a colour or a width, never the layout of source code. Type the command with the change — `/fast-lane set the default page size to 50`. Only you open the lane; Claude never takes it on its own.

Start on the branch the change belongs on, with no uncommitted changes to tracked files; otherwise the lane halts and asks you to commit or set them aside first. Claude works on a `fix/<slug>` branch. It makes the change, corrects the tests that state the old value and the lines in your plan files and documentation that describe it, runs the existing tests that exercise the changed files plus lint and type check, and commits once: `[fast-lane] <what changed>`. It writes no spec, design, task file, feature folder or new test, and runs no reviewer. It then lists each change with its kind (amount, wording, appearance); for a wording, where it is shown and its entries in other languages, which it leaves as they are; the tests and lines it corrected; and the places that read a changed amount. Then it asks what to do with the branch: merge it into the branch you started from (and push that branch when it tracks one on origin), open a pull request, keep it, or discard it. Read the list before you answer: the lane does not judge whether a new amount is a good one. Nor can it always see a security meaning: an amount whose effect on sign-in, sessions or access Claude does not recognise passes — plan such a change with `/planning`.

The lane stops when the change is more than a value: code or structure changed; the value is a switch or an identifier (a feature flag, a mode, a status code, a stored status, an exit code, a rate another device must match, a text that code, a script or a monitor compares (your own tests that state it are corrected instead), a style that hides or disables something; a harmless switch such as a log level stops too); a reviewer or security check applies (a session lifetime or another value that sets how a security surface behaves — sign-in, sessions, credentials, access between users, the handling of user input — wherever it is held; an amount written where a query is built or stored data is read, written or deleted); a decision record names what changed; or a test fails for another reason than stating the old value. Nothing is committed: Claude returns to the branch you started from with the change you asked for in your working tree, removes the `fix/<slug>` branch and names the reason — plan that change with `/planning`. When something outside the repository reads the value (a partner's integration, a dashboard), the lane cannot see it: plan that change too.

### `/field-note` — capture methodology observations

Use whenever you (or the user) notice friction with the framework — a stage that doesn't fit, a reviewer that misses something, a rule that feels wrong, or something that worked surprisingly well.

The command drafts a structured submission from your project's context (which command was running, which mode — feature-create, feature-amend, feature-reopen, or one of the other modes — what stage, which reviewers fired, what the output was), shows you the draft, and files it to your project's private field-notes repo on GitHub. Asking for the note is enough — there's no separate "submit?" approval step; the draft is shown for the record, then filed. When the agent notices friction with the framework itself, it files a note only when a framework change could have prevented or eased it and it would hit other projects too, and tells you when it does. If the friction turns out to be specific to your project or a one-time slip, or the agent isn't sure, you get a single line in chat instead, and no note. You can always ask for a note it didn't file. Nandu triages submissions and reaches out on your usual channel if they need clarification.

The submission template is fixed — frontmatter (client, project, framework_version, slug, submitted_at) + structured body (what happened / where in the framework / observed / expected / why it matters / project context). This structure is what makes triage fast on the Nandu side; don't improvise the format.

`/field-note` requires two values to be configured: a GitHub PAT with write access to the field-notes repo (`fieldnotes_pat`, per-developer, set via `ndf login`), and the repo path (`fieldnotes_repo`, per-project, set via `ndf init --fieldnotes-repo=<owner/repo>` or `ndf config set fieldnotes-repo <owner/repo>` so coworkers pick it up automatically when they clone). Both come from Nandu during onboarding via your team's secure credential channel. If either is missing, the command prints a clear "not configured" message and stops. (The framework PAT used by `ndf init` and `ndf update` is a separate token, not required by `/field-note`.)

If the GitHub push fails (network unreachable, PAT revoked, etc.), the submission is queued locally at `~/.config/nandu/field-notes-queue/<timestamp>.json`. The next successful `/field-note` invocation drains the queue before drafting a new submission.

### `/ndf-migrate` — apply structural migrations

You normally don't run this directly. When `ndf update` reports that the next NDF release includes a structural migration, it tells you to run `/ndf-migrate`. The command reads the migration spec from `.ndf/cli/migrations/`, where `ndf update` placed it, executes it on a backup branch, validates the result, and updates `.ndf/cli/install.json`. You invoke it once; the migration runs silently end-to-end unless your project shape requires a one-line decision from you (e.g., the v3→v4 migration asks whether to collapse multiple v3 phases into a single feature with phases inside, or treat each as its own feature). Otherwise you get one outcome message at the end.

**v3→v4 migration.** When you first update past v4.0.0, the migration moves planning artifacts from `docs/plan/` into the v4 layout (`.ndf/project/` + `.ndf/active/` + `.ndf/archive/`). It touches a lot of files, so you may want to run `/ndf-migrate` in Default mode and inspect the result before continuing — though any permission mode works. The migration is opt-in at the framework level; clients that need to stay on v3.x can pin (`ndf update --version=3.x.y`).

After `/ndf-migrate` succeeds, re-run `ndf update` to apply any remaining file-level changes.

### The system description

`.ndf/project/architecture.md` is the map of your system, and `.ndf/project/architecture/<name>.md` holds one page per part — what it does, its contracts with its neighbours, what it guarantees, and where it lives in the code. They describe what is shipped now, and they are the first thing to read about the system. Setup drafts the map on an existing codebase; on a new one, the first feature's design writes it. The map's `## Not described` section lists the paths the description leaves out on purpose, such as generated, vendored or fixture code.

You don't maintain them by hand. Each design names the pages its feature changes, in its `## Description` section. When the feature closes, `/implement` brings those pages — and any page about code the feature changed — up to date from the code, has them checked against the code, and runs `.claude/ndf/architecture-check.sh`. A wrong statement is corrected from the code without asking you and checked again, up to three rounds; you are asked only when the code itself does not settle what a page says. A statement corrected on the last round and not checked again is listed in the close summary and recorded in the feature's open questions. The close summary lists the pages it wrote and the check's output; anything the check notes on a page the close didn't touch is reported there and left for later.

To write the whole description at once on an existing codebase, or to redraw how it divides your system into parts, plan a docs-only feature with `/planning` — for example, "write the system description from the code". If your map is longer than 200 lines, `/planning` and `/implement` tell you at the start, and a feature whose finish has to update the map stops until it is rewritten. When the branch features merge into already has a map within the limit that your branch has not taken in, they tell you to merge it in instead.

---

## Reviewers

Nine subagents in `.claude/agents/`. The first six are reviewers; the last three are the implementation worker, the acceptance verifier, and a pre-send legibility check. Each pins its own model family and effort level in its definition file; *Session settings* above says what your session settings do and do not change.

- **`planning-quality`** — Reviews writes to the active feature's folder (`.ndf/active/<slug>/*.md`) and the project layer (`.ndf/project/*.md`, `CLAUDE.project.md`) for consistency, completeness, and cross-artifact coherence. Returns PASS, CONCERNS (with severity), or DECISION-CONFLICT. Severity decides what happens next: CRITICAL and HIGH stop the run until they are fixed, MEDIUM and LOW are parked and cleared at feature close and each time an amendment ships; a parked MEDIUM about a task is also picked up just before that task is built (see *Parked findings*).
- **`simplicity-challenger`** — Asks: is there a simpler way? Flags over-engineering, premature abstraction, and unnecessary indirection.
- **`plan-guardian`** — Asks: does this fit the design and the bigger picture? Flags integration problems, deviation from architecture, and scope creep.
- **`security-reviewer`** — Reviews changes for security implications (authentication, credentials, data isolation, data-access surfaces). Also reviews a `/planning` Stage 4 design when the design itself raises a security question — there it assesses the approach's posture rather than a diff. Both altitudes: the design review catches the shape, the diff review catches the instance. You don't decide when it fires; the agent screens for it.
- **`test-quality-gate`** — Reviews tests after every implementation step that touches code or tests, for meaningfulness, coverage of critical paths, edge cases, and external-API mock cite presence. Honors the project's `.ndf/project/testing.md` Framework-trust list, with a non-negotiable security carve-out: tests covering security-sensitive code paths stay in scope regardless of Framework-trust.
- **`stack-canon-reviewer`** — Reviews `/planning` Stage 4 designs that build on third-party libraries' documented patterns; cross-references current library docs against the chosen approach.
- **`task-implementer`** — Not a reviewer. The code-writing agent that `/implement` dispatches per task.
- **`acceptance-verifier`** — Not a reviewer. When an acceptance criterion is judged against a ground truth a test can't capture (a mockup, a live system's behaviour, an external contract), the main agent dispatches it to run the declared verification against that reference and report whether the result matches. It does not fix.
- **`cold-reader`** — Not a reviewer. Before the agent shows you a decision request or an approval it has written or filled in, it checks the message reads clearly to someone who wasn't in this session — so an ask you pick up while juggling parallel sessions still stands on its own. It also checks you could *act* on it: that each option says how it would be carried out, that any command written out for you has its placeholders filled in, and that a decision about how something looks arrives with the picture — or says why it can't. It runs before you see the ask; there's nothing for you to do.

**Findings carry a severity.** `plan-guardian`, `simplicity-challenger` and `test-quality-gate` tag each finding CRITICAL, HIGH, MEDIUM or LOW. A LOW is noted and left as it is — no fix and no second review. In `/implement`, anything higher gets one fix and a re-check, and if the reviewer still flags something above LOW the work stops for you. `security-reviewer`'s findings get the fix and re-check whatever their level, and any that remain stop the work for you; a disagreement between `plan-guardian` and `simplicity-challenger` over anything above LOW still comes to you. When, in a task's review in `/implement`, the agent believes one of those three reviewers is wrong about a MEDIUM, it sends the reviewer its evidence with the re-check instead of a fix; the reviewer withdraws the finding or flags it again, and a second flag stops the work for you. A CRITICAL or HIGH, or a security finding, that the agent believes is wrong comes to you directly, as does any disagreement between reviewers; a `planning-quality` MEDIUM is still parked, and a finding that shows the plan itself is wrong is handled as a plan correction, as described below.

---

## TENSIONs

When `simplicity-challenger` and `plan-guardian` disagree on the same change, that is a TENSION. It is not a bug to fix; it is a real tradeoff that needs a decision.

When a TENSION surfaces:
1. Both reviewers' positions are presented.
2. Neither wins automatically.
3. You (the human) make the call.
4. The decision is logged in the feature's `decisions.md` with rationale.

If you find yourself routinely siding with one reviewer over the other, that's information — `/field-note` it.

---

## Working with features

### Feature ownership and identifiers

For a flat (unphased) feature, one developer owns it end-to-end: the owner runs `/planning` or `/implement` for that feature. Multiple flat features can be in flight in parallel — each with its own single owner on its own branch.

For a phased feature, the feature owner runs `/planning` end-to-end and populates `meta.yml`'s `phases:` array — `owner:` and `branch:` fields are left null at planning time and filled in when developers pick up each phase (or the feature owner may pre-assign owners if the team capacity is known). Each per-phase owner then runs `/implement` on their phase branch. Multiple developers can work different phases of the same feature in parallel; same-phase parallel work (two developers on the same phase) is single-owner.

A feature's identifier is its slug. At feature-create, you provide the slug (e.g., `billing-export`); the framework cuts `feature/<slug>` and creates `.ndf/active/<slug>/`. There's no number to track or coordinate. Pick a kebab-case slug that doesn't start with `<digits>-` (e.g., `billing` not `004-billing`) — slugs starting with digits are rejected at validation.

Features created under v4.0–v4.4 keep their `<NNN>-<slug>` shape — existing folders, branches, and tags are not renamed. Both shapes coexist in the same project; the framework recognises either. Slugs can change in rare circumstances; in legacy features, the number remains the stable identifier.

Ownership transitions at stage boundaries. The most common is planner→implementer: dev A finishes `/planning` Stage 5; dev B picks up `/implement`. Update the owner field in the feature's `meta.yml` at the handoff (the top-level `owner:` for flat features; the per-phase `owner:` in `phases:` for phased features).

### Active vs. archive folders

While a feature is being worked, its folder lives at `.ndf/active/<slug>/`. When the feature is closed, the folder moves to `.ndf/archive/<slug>/`; it has shipped once that is merged into your base branch (tagged `feature-<slug>-complete`). The framework handles the move at close. Legacy features (v4.0–v4.4) keep their `<NNN>-<slug>` folder and tag shape unchanged.

These two folders are the project's feature status: `.ndf/active/` lists the features opened but not yet shipped, and each one's `meta.yml` says where it stands; `.ndf/archive/` lists what shipped (on a feature's own branch, the closed feature itself, not yet merged). Both show only what has been merged into the branch you are on — a colleague's feature still on its own branch is one of the `origin/feature/*` branches. `roadmap.md` holds only the forward look; features don't write it, and you change it when you change the plan. A `## Frozen: …` section in an older roadmap is a past snapshot and is no longer updated.

**Amendments — reopen pattern.** To start an amendment, invoke `/planning` and name the shipped feature you want to amend (e.g., "amend the billing-integration feature to add X"). The agent auto-detects feature-amend mode, moves the folder back from `.ndf/archive/` to `.ndf/active/` for the duration of the amendment, cuts the amendment branch, and walks the stages. When the amendment ships, the folder moves back to archive. An amendment can also be opened on a feature that has not shipped yet: its folder stays in `.ndf/active/` throughout, and shipping the amendment marks only the amendment as shipped. Such a feature closes normally once its own work is done; if an amendment is still open, or shipped on its branch but not merged into the branch you close on, the close stops and names it with what clears it (it reads the amendment's folder and branches; an amendment merged into another line and deleted there surfaces at the later merge of the two lines). The amendment runs on branch `feature/<slug>-amendment-<NN>` (legacy: `feature/<NNN>-<slug>-amendment-<NN>`). Amendment artifacts (spec, design, tasks for the delta) land in `amendments/a<NN>-<slug>/` inside the feature folder.

### Asking why something is the way it is

When you ask why the system is shaped as it is — what was decided, deferred, deliberately removed, already rejected, or what a guard is there for — the agent answers from the planning records and names the file and entry it read. If it can't find one, it tells you what it read and puts the answer as a hypothesis for you to confirm; for a claim that something was *never* intended, it won't guess at all. This happens whenever such a claim comes up; you don't invoke anything. (Same discipline as *Claims about your system are grounded* under `/planning`, one question-type over.)

Expect it to read `.ndf/archive/` when the question is about behaviour that already shipped — that is where shipped features are explained. And if the records and the code disagree, you get both, plus which one the answer rests on.

### Phased features

Most features are unphased. For L-sized features with hard sequential dependencies, `/planning` Stage 5 surfaces a Decision-request asking whether to phase the work. If you accept, `/planning` produces the feature-level `cross-phase.md` (one file at the feature root carrying whole-feature scope, AC, shared interfaces, and cross-phase architecture) and populates a `phases:` array in `meta.yml` that names each phase. There is no feature-level `tasks.md` — tasks belong to phases. Per-phase folders are created when you run `/planning` for that phase. The closing summary lists the phases from the array and tells you to run `/planning` again for each phase when you're ready to start it. Plan each phase just before you implement it — not all phases up front.

**Cross-phase and cross-feature dependency claims are cited or flagged.** When the agent claims one phase or feature depends on another, it cites the source that establishes the link — or, if it can't find one, surfaces the claim as an unverified hypothesis for you to confirm rather than asserting it as fact. (Hard claims about your system's data structures get the same treatment — see *Claims about your system are grounded* under `/planning`.)

When you create a new phase via per-phase `/planning`, pick a kebab-case phase slug. The framework creates the folder `.ndf/active/<slug>/phase-<phase-slug>/` and cuts the branch `feature/<slug>/phase-<phase-slug>`. Phased features created before v4.5.1 keep their `phase-M-<phase-slug>/` folder and `feature/<slug>/phase-M-<phase-slug>` branch unchanged. `/planning phase 2` works as a shorthand for the 2nd phase in your feature's phases list regardless of shape.

Each phase runs on its own branch. The first time you run `/implement` on a phased feature, it renames the feature branch `feature/<slug>` to `feature/<slug>/integration` and pushes it to your remote, because git can't keep a branch named `feature/<slug>` next to the phase branches under it. You'll see a one-line note. If you have already pushed `feature/<slug>`, it asks first, since the rename also replaces the branch on your remote. After that, every other clone runs `git fetch --prune`; a clone that also has `feature/<slug>` switches by running `/implement` there.

When you invoke `/implement` on a phased feature from the feature branch (`feature/<slug>`, or `feature/<slug>/integration` once a phase has started), the agent surfaces a Decision-request asking which phase to pick up. If the phase you pick depends on an upstream phase that hasn't shipped, the agent halts and names the missing dependency — typically you switch to that phase first.

At phase close, you'll see a merge-strategy Decision-request (squash / fast-forward / no-ff). Once every phase has merged into the integration branch, run `/implement` there and it goes straight to feature-close; the feature ships normally.

**When a phased feature keeps growing.** Some phases ship, the rest are no longer the plan, and every new piece of work arrives as another amendment. A feature like that can be closed as built:
- **Phases not built yet.** Ask `/planning` to drop each phase that won't be built — a planned one, or one whose branch has nothing built on it. Name it and say why. If the work is still wanted, it goes on the roadmap's upcoming list as a feature of its own. A dropped phase isn't brought back; wanted work is planned again as a new phase or feature.
- **A phase in progress that won't be finished.** Ask `/planning` to take its unstarted tasks out — it makes that correction on the phase's own branch — then run `/implement` on that branch to close the phase on what is built. If the branch is gone (its work was merged straight into your base branch), `/planning` re-creates it from the integration branch first; this also covers a phase that was finished but never closed.
- **The close.** Once no phase is left open, `/implement` on the integration branch closes the feature normally. If you don't have an integration branch, create `feature/<slug>/integration` from the branch that holds the shipped phases and push it; the close merges back into that branch.
- **After the close.** The system description carries the feature's current state; its spec and amendments stay as the record of what was planned. New work starts as new features: each one user-visible capability, with exit criteria that don't lean on another feature still in progress.

A feature where nothing shipped is discarded, not closed: `/planning` describes the steps.

### Picking up a feature

When you take over a feature from another developer, return to your own work after a break, or join a project that's already running:

1. List `.ndf/active/` and, after `git fetch --prune`, the `origin/feature/*` branches — the features in flight; the feature's `meta.yml` gives its status and owner.
2. Read the system map `.ndf/project/architecture.md` and the pages of the parts the feature touches.
3. Read the feature's `current-state.md` — most recent distillation.
4. Skim the most recent ~5 entries each in the feature's `decisions.md` and `open-questions.md`, and `.ndf/project/project.md`'s `## Open questions (cross-feature)` section.
5. Read `tasks.md` — current task list and Status markers.
6. Skim recent git log on the feature branch.

For new joiners (not at project start), prepend: read the system map `.ndf/project/architecture.md` (and the pages for the parts you'll work on), then `.ndf/project/project.md`, then `CLAUDE.md` (universal framework rules; imports `CLAUDE.project.md` for your Stack / Key rules / Verification commands), then `.ndf/project/roadmap.md` (if it exists), ending with this `METHODOLOGY.md`. An upfront read-through before picking up work.

For feature handoffs within an ongoing project, a quick read-through of the feature's recent decisions and current-state is typically enough.

### Picking up a phase

When you take over a phase inside a phased feature (or return to a phase after a break):

1. List `.ndf/active/` — confirm the active feature.
2. Read the feature's `feature.md` and feature-level `cross-phase.md` — the cross-phase context this phase plugs into.
3. Read the phase's own `phase-<phase-slug>/spec.md`, `phase-<phase-slug>/design.md` (note the `**Depends on:**` line), and `phase-<phase-slug>/tasks.md` (under `.ndf/active/<slug>/`) — your scope and task queue. Legacy phased features keep their `phase-M-<phase-slug>/` folder name.
4. Read the feature's `decisions.md` — including any cross-phase decisions that affect this phase.
5. Read `meta.yml` — confirm your phase's owner and dependencies.
6. Run `/implement` on the phase branch. If the branch doesn't exist yet, `/implement` cuts it on first task. If the phase folder's spec/design/tasks aren't filled in yet, run `/planning` first to plan the phase.

### Same-day collision in decisions or open-questions

If two developers append to the same feature's `decisions.md` or `open-questions.md` on different branches on the same day, agents resolve overlap by appending a sequence letter to the second-merging entry (`[YYYY-MM-DD]` gains a sequence letter — `[YYYY-MM-DD][a]`, then `[YYYY-MM-DD][b]`).

### Parked planning branches

When you finish `/planning` Stage 5 for feature B before feature A is done implementing, and feature B's work overlaps feature A's surface, keep feature B's branch parked with the planning artifacts committed locally. When feature A merges, rebase feature B's branch onto updated main, re-read the relevant feature-A decisions and architecture changes, and then implementation is cleared to start.

### Hotfix protocol

For production emergencies that can't wait for `/planning`. Not for routine bug fixes — those go through `/planning` at S size and take under 5 minutes end-to-end. The hotfix protocol exists for the case where production is down or actively losing data and the fix needs to land before any planning artifact is written.

Branch: `hotfix/<slug>` (slug = short descriptive name of the fix). Cut from main.

Folder: `.ndf/active/hotfix-<slug>/` with a single `tasks.md` capturing the one-task fix. A single-file folder is acceptable; `spec.md` and `design.md` are not required at hotfix entry.

Reduced reviewer set: hotfix work runs through `task-implementer` and `test-quality-gate` only.

Once the fix ships to production, you have 24 hours to write the retroactive plan. At minimum, that's a complete `tasks.md` entry; add `spec.md` and `design.md` if the underlying cause warrants them (e.g., the fix exposed a design gap or touched cross-feature surface). Past 24 hours without a retroactive plan, the work is considered abandoned-undocumented — the next non-hotfix `/implement` call halts until the plan lands.

After retroactive planning lands, the hotfix folder moves to `.ndf/archive/hotfix-<slug>/` — same archive shape as a shipped feature.

---

## How `/planning` and `/implement` adapt

Several automatic checkpoints surface things to you when conditions warrant. The agent runs them; depending on the check you'll see a decision-request (it needs your input) or a non-blocking surface-note (it's flagging something but proceeding) in chat.

### Task classes — the effort forecast

Review effort scales with **risk, not size**. A one-line change to a login redirect draws security review, declared at plan time; a large mechanical rename gets the test gate and nothing else.

Each task in your plan carries a class, and the Stage 5 plan review shows them as a table so you can see the shape of the work before implementation starts:

| Task | Class | Reviewers |
|---|---|---|
| 1 — add grid `sortable` attribute | C1 | tqg |
| 2 — validate the redirect target | C1 +security | tqg, sr |

**C1** mechanical · **C2** behavioral · **C3** architectural, with `+security` appended when security review applies. The class is a label for you to read — nothing in the framework decides anything based on it.

**What you do with it.** Nothing, usually. If a task looks over- or under-reviewed, say so:

- **Add a reviewer** — just ask. Always granted, no ceremony.
- **Remove a reviewer** — the agent will ask you to confirm, naming the actual risk rather than the class label ("this skips security review on a task that changes the function deciding whether a redirect target is safe"), so you are deciding about the thing and not the label. Security waivers always get the full decision-request. Your choice is logged in the feature's `decisions.md`.

A waiver covers what was *known when you gave it*. If the real change turns out to touch the thing you waived, the agent adds the reviewer back and tells you which waiver it overrode — you can waive again on the new facts. You will see this as a **▸ Notify**; no reply is wanted.

At the end of a task you'll see a `Cost:` line in `tasks.md`, and at a phase close a short totals note. That is recorded actuals, not an estimate.

### When the plan turns out to be wrong mid-build

Correcting a plan while implementing it is normal and is **in scope** for `/implement` — it does not always mean a trip back to `/planning`. What you see depends on what is actually wrong:

- The plan **described something incorrectly** and nobody's intent changes → the agent fixes it, logs it, tells you in passing, and carries on.
- Something that was **decided** has to change → you get a decision-request, inline. Answer it and the loop resumes. One exception: when a check has to move to the later task that builds what it needs, the agent tells you in a note instead of asking — that task can't close without running the check (see the note on moved checks above).
- The work **needs something the plan does not contain** (new tasks, wider scope) → the agent hands you a brief and asks you to run `/planning`; it will name the task to resume at.

At the start of each task, after pulling, the agent checks that the files the tasks not yet started plan to change, and the tests the spec counts on, are still on the branch. When a commit — usually a teammate's, brought in by a pull, merge or rebase — deleted or renamed one, the agent corrects the plan before building the task. A rename it follows and mentions in passing; whatever is left for you to decide comes as one decision-request covering all of them.

### `/planning` modes

When you invoke `/planning`, the agent classifies the work-shape and announces one of six modes at the start of the run:

- **feature-create** — New feature from scratch.
- **feature-amend** — Explicit amendment of a feature — usually a shipped one; a feature not yet shipped is amended in place.
- **feature-reopen** — Auto-detected amendment when your request implies a shipped feature. A feature that is closed but not merged — its own branch, no completion tag — is reopened on that branch instead, and the work goes into it.
- **scope-correction** — Corrections to planning artifacts; no new code, no full Stage 1-5 walk. Covers both a standalone fix ("the spec says X but should say Y") and a correction to a feature that is *already being built* — including adding tasks it turns out to need. This is where `/implement` sends you when the work needs something the plan doesn't contain; it will name the task to resume at. When the correction only touches plan files that sit alongside a task list — a feature's own, or one phase's or amendment's — the agent tells you what it is changing and carries on instead of waiting for you to confirm, and running `/implement` afterwards is your go-ahead. Other corrections, including ones to a phased feature's whole-feature files or to project-wide documents, still wait for your confirmation.
- **S-collapse-auto** — Narrow, unambiguous code work that collapses planning and implementation into one fast pass; you confirm the agent's read of what you asked for, then it runs.
- **structural-restructure** — Default for medium-and-larger work; full Stage 1-5 walk.

You see the announcement in chat; if its read differs from yours, respond and the agent re-classifies — or, for a correction it carries on with, puts right what it changed on your branch. Setup (first-time project setup) is orthogonal to mode — it walks at the start of the first `/planning` invocation regardless of which mode the feature work then takes.

### Module decomposition

Every M-or-larger design includes a `## Module decomposition` section: which modules the design produces or modifies, which abstraction layer each module belongs to, what each new module exports and depends on, and how data flows between modules. S-sized work collapses to one sentence.

When scale warrants, the agent will propose decomposition variants and surface its reasoning to you.

### Proportionality

Two checkpoints surface the value-vs-cost question that the reviewer set can't ask on its own.

**Stage 4 Design.** Every design includes a `## Proportionality` section answering: surface area shipped, failure mode prevented, cost-vs-value justification. For S-sized work this is one sentence; for M+ it's a paragraph.

**Per-task at `/implement` close-out.** When a task ships a larger or different surface than the design's Proportionality claim, the agent notes it and — at feature or phase close — surfaces it once as a brief, non-blocking surface-note. A late redirect from you lands as a follow-up task or a scope-correction; nothing is unwound. When the shipped surface matches the claim you see nothing — a matched surface isn't a decision. This never pauses the run.

### Acceptance verification

Passing tests confirm the code does what the tests check; they don't always confirm the work delivered the outcome it was meant to. At task close — and again at phase close and feature close, against the assembled phase's or feature's success criteria — the agent checks the result against its intended outcome, not only that tests are green.

Most criteria are settled by the tests and this is invisible. The exception is an acceptance criterion that can only be judged against something a test can't capture — a mockup, a live system's behaviour, an external contract. For those, name **how** it will be verified and **against what reference**, and supply that reference (the ground truth to check against). The reference can be any concrete material you provide that expresses the intended result — a mockup, an example output, a sample payload, an existing or legacy artifact, a reference implementation — and you annotate what in it is **binding** (must be reproduced) versus **incidental** (safe to ignore). That annotation carries into `/implement`, so the check matches your intent rather than the reference's incidental noise; the material itself stays the thing the result is measured against. You can also name any **neighbouring surfaces** it must stay consistent with (a sibling screen, a shared component used elsewhere) so the check covers them too. The result is checked against those references, and a near-miss is surfaced as a gap rather than passed. In your plan, that's a `Verification:` note under the acceptance criterion, and a `**Verification:**` line under a phase's or feature's success criteria. If a criterion is genuinely subjective, "human judgement" is a complete answer — the framework won't push for false precision.

When a check can't be satisfied — the reference is missing, or the result doesn't match it — the agent **halts and surfaces a decision-request** naming what it couldn't confirm and why. You respond: provide the reference, re-plan, adjust scope, or confirm proceeding as-is. One exception: when what's missing is something a later task builds and that task is cleanly identifiable, the check moves onto that task and you get a note instead of a question — the moved check runs there before that task can close (see the note on moved checks under `/planning`). If a task, phase, or feature has nothing that needs this kind of check, it closes exactly as before.

### Feature-close substrate-fidelity check

At feature close, the agent walks the spec's external-system list (DB, blob store, message bus, third-party API) and confirms at least one test exercised each against an actual instance, not an in-process double. If any external system was tested only against doubles, the agent surfaces the gap as a brief, non-blocking surface-note naming the alternatives (add an integration test as a follow-up, accept the gap as known, or restructure the test plan) and records it in the feature's `open-questions.md` so it isn't lost. Surface-only — does NOT block feature close; you see the gap and can act on it when you choose.

### Cross-feature coordination

In multi-feature / multi-developer projects, the framework auto-checks coherence between your work and the parallel features of your team — at multiple points in `/planning` and `/implement`. You'll see a decision-request when any of these checks finds something that affects the work in front of you. Read the request and respond; the agent resumes from your reply.

---

## Decisions and open questions

Decisions and open questions live at the feature level: `.ndf/active/<slug>/decisions.md` / `decisions-archive.md` and `.ndf/active/<slug>/open-questions.md` / `open-questions-resolved.md`. Active and archive / resolved are status-partitioned: new entries land at the top of the active file (newest first); supersession moves an entry to the archive; resolution moves an OQ to the resolved file.

Each active file's first line is `<!-- Append new entries at top. Newest first. -->`.

Records reference code, documents, and tests by symbol name, heading, or exact test title rather than by line number, so a citation does not go stale the next time the file is edited. They reference one of the feature's own commits by its task — `[<slug>][task-N]`, `[<slug>/<phase-slug>][task-N]` in a phased feature, with the amendment in front on an amendment (`a<NN> [<slug>][task-N]`) — rather than by its commit id, which drops out of the branch whenever history is squashed or rebased. Records you already have are not rewritten, with one exception: when *One commit per task* is on, a commit id of the task being closed is replaced by its task reference before the squash retires that id.

### Parked findings

Not every consistency nit the `planning-quality` reviewer raises is worth stopping the run for. CRITICAL and HIGH findings stop it and are fixed before it continues. MEDIUM and LOW findings are written to a `## Parked findings (planning-quality)` list at the bottom of the feature's `open-questions.md`, and the work carries on. A parked MEDIUM about a task is picked up just before that task is built: the agent fixes it when the fix decides nothing new, and otherwise names it to you in a one-line note and builds the task from its entry as written — a redirect then lands as a follow-up. When the task list is written, a finding parked earlier — during design review, for example — is attached to each task that restates what it is about, and is picked up the same way. The finding itself never stops the work to ask you. A parked line that names no task waits for the sweep; ask for it to be fixed sooner if a task depends on it. Changing only the list does not set off another review. Two situations have no such list — first-time project setup, and a hotfix. In a hotfix the agent resolves both before the commit; during setup it resolves MEDIUM before the step's commit and notes LOW in that step's summary.

At feature close, and each time an amendment to the feature ships, the agent walks that list — deleting what a later rewrite already made true, fixing what still stands — and removes the section when it empties. Anything too large to fix in that sweep becomes an open question or a follow-up task, named in the close summary; nothing drops silently.

There is nothing you need to do with the list. Read it whenever you want to see what has been set aside, and ask for any line to be fixed sooner if it matters to you. You will occasionally see a short note that a task's close-out committed with an item still parked — that is an FYI, not a question.

### When a decision reaches beyond its feature

A decision stays in its feature's `decisions.md`, rationale and all. When it fixes something other features build on — a shared interface, an isolation rule, a project-wide convention — the fact itself is stated where they will read it: on the system-description page of the part whose code enforces it — the page for that concern when several parts enforce it — (written when the feature closes), or in `.ndf/project/conventions.md`. The statement carries a line pointing back to the decision: `Decided: feature-<slug> [YYYY-MM-DD] <decision title>`.

The rare genuinely cross-feature *active* open question (a question whose answer will affect multiple features in flight) lives at `.ndf/project/project.md` under `## Open questions (cross-feature)` rather than at the feature level. Most open questions are feature-local and resolve there.

### Entry format

Decisions and OQs share the same header shape. For decisions:

```markdown
## [YYYY-MM-DD][<seq>] — <title> [affects: feature-<slug>, ...]

**Author:** <name> (or `<agent-role> (<name> session)`)
**Decision.** <body>
**Rationale.** <body>
**Alternatives considered.** <body>
**Impact.** <body>
**Open questions created.** <body or "none">
```

The `[<seq>]` letter (`a`, `b`, `c`, ...) disambiguates same-date entries; the first entry of the day omits it. Legacy features use `feature-<NNN>-<slug>` in the `[affects: ...]` reference. A cross-feature open question in `project.md` carries `**Lifted from:** feature-<slug>` (or the legacy form) at the top of its body.

Legacy `[affects: <bare-slug>-amendment]` or `[affects: <bare-slug>-amendment-<NN>]` tags from migrated entries are recognized as references to the parent feature. New entries use `[affects: feature-<slug>]` (or `[affects: phase-<phase-slug>]`); the amendment-affects-tag shape only appears in historical content.

For OQs, the header carries the question status: `## [OPEN] <title> [affects: ...]`, `## [DEFERRED] ...`, etc.

### Author attribution — two forms

**Author** is your `git config user.name` (the same name your commits already carry — no separate handle to remember). Two forms:

- `**Author:** <your-name>` — the human selected the choice.
- `**Author:** <agent-role> (<your-name> session)` — an agent decided autonomously without surfacing the choice to the human. Common in autonomous `/implement` loops where the agent picks an implementation pattern, naming, or design detail without an explicit human selection event.

For collaborative human decisions, add `**Discussed with:** <name>, <name>` after the Author line.

### Move on supersession or resolution

When a new decision supersedes an existing one, the new entry goes at the top of the feature's `decisions.md` with `**Supersedes:** [<prior-date>] — <prior title>`, and the prior entry moves to `decisions-archive.md` in the same commit with `**Superseded by:** [<new-date>] — <new title>` appended. When a decision resolves an open question, the OQ moves from `open-questions.md` to `open-questions-resolved.md` in the same commit, with `**Resolved by:**` appended.

If you spot a stale entry yourself, just `git mv` the entry block (or cut-paste-and-commit) — that's all it takes.

---

## Artifact summaries in chat

After the agent writes or edits a planning artifact (under `.ndf/active/<slug>/` or `.ndf/project/`), you'll see a summary in chat. The agent re-reads the file before summarizing — the summary reflects the file as it stands, not the agent's intent. Use the summary as your entry point; open the artifact for detail.

Length depends on the artifact. Scope is per-stage or per-event: a `/planning` stage that writes multiple files produces one summary; a feature close produces one summary covering the close.

---

## How the agent surfaces things to you

The framework acts on its own judgment by default and interrupts you only when it genuinely needs you. When it does surface something, it uses one of a few consistent shapes, so you always know whether a reply is wanted. Only an Ask, an Approve, or a Halt ends the turn and hands control back to you.

**You may see these while the run keeps going — no reply needed:**

- **▸ Notify** — a one-line "here's what I did / am doing."
- **▸ Surface-note** — the agent proceeded but is flagging an alternative you *may* want to act on. Nothing is blocked; if you'd rather go a different way, say so and it lands as a follow-up (a new task or a `/planning` scope-correction), not an unwind. Surface-notes are batched to phase and feature boundaries, not streamed one per task — you may see a couple of distinct ones at a close (say, a scope note and a test-coverage note), never a running commentary.

**These stop and wait for you:**

- **? Ask** — the agent is blocked on your input or judgment, as a **Decision-request** (pick from options) or a **Question** (open-ended). Details below. A genuinely simple choice may instead arrive as a pop-up picker; anything needing background, history, or an explanation of what an option means comes as written text you can reply to in your own words.
- **⚠ Approve** — the agent wants your go-ahead for something serious or hard to undo (a production action, a first push to an external system). Confirm or decline.
- **■ Halt** — the run stopped because something needs handling outside the current step; there's no choice to make, just a stated recovery path to follow, in plain language.

Whatever the shape, the agent leads with the plain-language situation and the decision or the thing it needs — before any reviewer initials, class letters, record ids or step numbers. That holds for any turn that **stops or reports**, not only the asks that stop the run: a task-start note, a reviewer verdict and a close-out summary all lead the same way. Anything technical it uses — a framework term (a TENSION, a reviewer's name), a code identifier, a domain term — comes with a plain gloss, so a message stays readable even when you've just switched over from another session. The names of your own product — its screens, features and modules — are used as you use them, without a gloss. The decision itself stays short enough to answer without scrolling; supporting detail sits below it or comes on request, and when the agent is blocked on one thing, the first line says what.

If you write in a language other than English, the agent answers in it, and the framework's fixed texts — the offer to run planning through, status lines, stops, the closing blocks — appear in it too, sentence for sentence. The markers and part labels (`Decision needed.`, `Options:`, `← Recommended.`, `Next:`), the option letters, the stage and mode names this guide teaches, TENSION, command and agent names, commands, paths and values from your project stay as written, so you answer "A" or "B" and paste commands as shown. The agent follows the language of your latest message with words of your own: a bare command, a letter, "go", a slug, a command the framework gave you or output you paste keeps the current language, and before you have written any, it is English.

### Decision-request

For choosing between options, the agent presents:

- **Decision needed** — the problem in one line, self-contained. You should be able to recognize the topic from this line alone, without re-reading earlier messages.
- **Options** — typically 2-4 alternatives; one is marked `← Recommended.`
- **Why (recommended)** — one-sentence reasoning.
- **Implications** — what each option means downstream.
- **Context (default: include)** — what you need to make a good choice: what the topic is, why it surfaced, what's at stake. The agent skips this only when you're clearly mid-thread on the topic. If you find yourself missing background, ask for it — Context is meant to ground you, not list the agent's verification trail.

Respond by letter ("A", "B"), by name, or with your own variation. For a simple two-option call the options and implications may each be kept compact on a single line; the `Decision needed.` marker is always present on a written decision request, so a decision moment never hides in the stream. The agent waits for your reply before proceeding.

### Question-request

For clarifications or open-ended asks (no discrete options), a lighter format:

- **Question** — one-line question, self-contained.
- **Context (default: include, skip only if mid-thread)** — brief background.

Respond in plain language.

### When a session ends or hands over

A turn that closes the session, or hands the work to a fresh one, carries three blocks: **what I need from you**, **what happens next**, and a **handoff** you can copy and paste — the feature, the branch or worktree, and the next task. Paste that block into a new session and it has what it needs; you should not have to ask which feature or which branch you were on. If nothing is needed from you, the first block says so rather than being left out.

---

## Updates

When a new NDF release is published, run:

```bash
ndf update
```

The CLI:
1. Fetches the latest manifest from the framework repo
2. Compares manifest checksums to your project's installed checksums (in `.ndf/cli/install.json`)
3. For each file:
   - **Unchanged** — skipped silently
   - **New** — added
   - **Removed** — deleted, with a warning
   - **Renamed** — content moved to the new path; if you had customized the file, you get a diff prompt
   - **Modified by framework, not by you** — replaced silently
   - **Modified by framework AND you** — diff shown, you choose: replace, skip, or backup-and-replace
   - **Modified only by you** — left alone (untracked customizations are never overwritten)
4. If the release includes a structural migration, the CLI delivers the migration spec and stops. Run `/ndf-migrate` in Claude Code, then re-run `ndf update`.

Pin to a specific version with `ndf update --version=X.Y.Z`. Clear the pin with `ndf update --latest`.

### v4.6.0 — tier flattening and umbrella consolidation

After `ndf update`, run `/ndf-migrate` once. It applies two shape changes mechanically and writes a routing audit log to `.ndf/project/history/v4.6-routing-audit.md`. The command is safe to re-invoke (sentinel-guarded), and a backup branch `ndf-pre-migration-v4.6` preserves the pre-migration state.

What changes:

- **Project-level decisions and open-questions are retired.** Entries now live at the feature level only. Cross-feature patterns were lifted to `.ndf/project/architecture.md` (under `## Lifted decisions (cross-feature)` and `## Lifted resolved questions (cross-feature)`) — sections v5.0.0 retired, see below — or to `.ndf/project/project.md`'s `## Open questions (cross-feature)` section for active questions.
- **Phased features' feature-level `spec.md` + `design.md` umbrella consolidates into a single `cross-phase.md`** at the feature root, carrying the whole-feature scope, AC, shared interfaces, and cross-phase architecture.

Pre-migration phased features on stale branches are still recognised via fallback to the feature-root `spec.md` + `design.md` pair, so coworkers who haven't merged main yet keep working.

### v4.16.0 — hooks move into their own files; the gates now work in worktrees

**This release has a migration.** `ndf update` will stop and tell you to run `/ndf-migrate` in Claude Code; do that, then run `ndf update` again to finish. Then start a fresh session with `/clear` — hooks are read at session start, and `/compact` does not re-read them. **Tell your team to `/clear` too**, not `/compact`: the standing convention below says `/compact`, which is right for most releases and wrong for this one. Whoever pastes the handoff message should add that line.

**Your hook settings have a new home, and it is yours.** The hooks used to live inside `.claude/settings.json`, mixed in with your permissions. Now `settings.json` keeps your permissions and a line registering each hook, the hooks themselves live in `.claude/hooks/*.sh`, and your hook settings live in `.claude/hooks/hooks.config.sh`. The migration moves your permissions across unchanged and checks them; your previous file is kept on the branch `ndf-pre-migration-v4.16` if you want to compare.

**If you extended the plan-check's source directories, you need to set them again — this one is on you.** Earlier versions told you to edit the `(src|tests|…)` list inside the hook itself. That setting does **not** carry over: the migration reads it and tells you what yours was, but you are the one who puts it back. Until you do, plan-check watches the framework's default directories instead of yours, so writes to any directory of yours outside that list are not gated. After `ndf update` finishes, set it in `.claude/hooks/hooks.config.sh`:

```sh
NDF_SOURCE_ROOTS='src|tests|packages'
```

Set it there, not in the hook. The hook files are the framework's now and it updates them for you; editing one directly opts you out of that — the next update that touches it stops and asks, and skipping (the default) keeps your edit and costs you the fix. `hooks.config.sh` is never replaced and never prompts.

**You should stop being asked about `settings.json` on future updates.** Hook fixes now land in the hook files, which the framework updates for you — silently, as long as you have not edited them yourself.

**If you work in a git worktree, the gates now fire there.** They did not before: in a worktree, the commit gate ran your *main* checkout's tests, and the branch/task-file and planning-mode gates did nothing at all. So worktree work was running unguarded, and a commit could report a green test run that never touched the code being committed. All three are fixed. Expect gates you were not seeing before — a commit from a worktree now runs that worktree's tests and can block, and source writes there now need a feature branch and a matching task file, same as anywhere else. Keep your session rooted in the worktree you're committing from: the commit gate recognises a plain `cd <worktree> && git commit` or the session's own directory. With a less common spelling (`pushd`, `env -C`, a nested `bash -c`) it now stands down rather than guess — it runs no tests and lets the commit through, instead of testing your session's tree and reporting that result as if it were the worktree's, which is what it did before this release.

**Commits that only touch planning files no longer run your test suite.** A commit whose changes are entirely inside `.ndf/`, `docs/references/`, or `CLAUDE.project.md` skips the test gate — there is no code in them to break. Anything else still runs it, including a commit that stages files as part of the same command. You may notice planning commits landing faster; nothing to do.

**Reviewer findings now quote the lines they read.** A reviewer that makes a claim about what one of your files contains quotes the lines it fetched during that review, with the file and line number, so you can check the claim against the file yourself. Nothing to do — it just makes a finding checkable.

### v5.0.0 — the architecture document becomes a maintained system description

**This release has a migration.** `ndf update` stops and tells you to run `/ndf-migrate`; do that, then run `ndf update` again to finish.

The migration moves two project-level records, unchanged, into `.ndf/project/history/`: the cross-feature decisions that sat at the bottom of `architecture.md` (`v5-lifted-legacy.md`) and the project-level `current-state.md` (`v5-current-state-legacy.md`). `architecture.md` keeps everything else and gains an empty `## Not described` section (it lists the paths the description leaves out on purpose, such as generated or vendored code). Nothing else in `.ndf/` changes.

From here on, each feature's close keeps `architecture.md` and its pages current with the code (see *The system description*). If your `architecture.md` is longer than 200 lines, the first feature whose finish has to update it stops and asks you to write the full description first — plan that docs-only feature with `/planning` ("write the system description from the code"); doing it right after migrating is the smoothest path. Designs gain a `## Description` section naming the pages a feature changes.

`/consolidate-feature` is removed: the system description holds each feature's current state, so a feature's spec never needs folding back together. `ndf update` deletes the command file.

If `architecture.md` is missing or empty after the migration, the next `/planning` on your main branch runs one Setup step that drafts the map from your source directories, section by section with you.

**Merging a branch started before the migration.** Its changes to the old cross-feature decision sections or to the project-level `current-state.md` conflict with the migrated files. Resolve by keeping the migrated side: put any new lifted entry at the end of `.ndf/project/history/v5-lifted-legacy.md`, and drop changes to `current-state.md` — the feature's close states what they described on the pages. `.claude/ndf/architecture-check.sh`, which runs at every feature close, reports either if one slips back in.

### v5.1.1 — migration specs move out of your `migrations/` folder

**This release needs CLI 2.10.0.** If `ndf update` tells you your CLI is older than the release requires, run `ndf self-update` and follow its instructions, then run `ndf update` again.

When a release includes a structural migration, `ndf update` now places the migration spec in `.ndf/cli/migrations/` instead of the project-root `migrations/` folder, and `/ndf-migrate` removes it once applied. Your own `migrations/` folder — your database migrations, for example — no longer receives framework files.

If earlier releases left spec files (`v…-to-v….md`) in your `migrations/` folder, the next `ndf update` removes them; the ones your repository tracks are listed in the team handoff and included in the commit it offers. Everything else in the folder is left alone. If a `/ndf-migrate` run was left unfinished, `ndf update` stops and asks you to finish it first. Nothing else to do.

### Framework updates during active development

The convention: one person runs `ndf update` on `main` (your project's integration branch), commits the result, pushes, and pastes the team handoff message that the CLI generates into your team chat. Coworkers `git pull`, merge `main` into their feature branches when convenient, and `/compact` any active Claude Code session.

The CLI's team handoff message looks like:

```
====================
TEAM HANDOFF — paste in your team chat
====================

Framework updated: vX.Y.Z → vX.Y.Z+1 (on main)

Changed (N file(s)):
- <agent or command file>
- CLAUDE.md
- METHODOLOGY.md

What you need to do:
- git pull origin main
- If on a feature branch: git merge main (or rebase per team convention)
- If you have an active Claude Code session: /compact after merging

CHANGELOG: <link to the release's CHANGELOG entry>

====================
```

Coworkers do not run `ndf update` themselves — the framework files are committed to main, so a `git pull` gives them the new state. Don't merge during an in-flight `/implement` task — finish the current task's commit first, then merge, then `/compact`, then continue.

**Migration-bearing updates** flag with a ⚠️ marker in the team handoff message. After merging main, every developer who picks up the update needs to run `/ndf-migrate` in their Claude Code session — the same one-shot invocation the original updater ran.

---

## What's tracked vs. what you own

The framework manifest tracks the framework files. They fall into two groups, and the difference is what `ndf update` does with them.

**The framework's, and it updates them for you.** If you haven't edited one, the new version simply lands — no prompt. If you have edited one, `ndf update` stops, shows you the diff, and offers replace / skip / backup-and-replace; the default is skip, which keeps your edit and means you do not get that update. So an edit here is not lost — it is a standing opt-out of future fixes to that file.

- `.claude/agents/*.md` — the framework subagents
- `.claude/commands/*.md` — `/planning`, `/implement`, `/fast-lane`, `/field-note`, `/ndf-migrate`
- `.claude/hooks/{commit-gate,push-guard,plan-check}.sh` — the hook logic. This is the group you most want to leave alone: it is where hook fixes arrive, and `hooks.config.sh` below exists so you never need to touch it.
- `CLAUDE.md` — framework-owned project instructions
- `.claude/ndf/ask-formats.md` — the shapes for the questions the agent puts to you, plus how it keeps any message readable and how a session signs off
- `.claude/ndf/investigating.md` — how the agent grounds an answer about why the project is shaped as it is
- `.claude/ndf/architecture-check.sh` — the check that keeps the system description in step with the code
- `METHODOLOGY.md` — this file

**Yours, tracked but never replaced.** The framework creates each of these once and never touches it again — no replacement, no prompt, ever.

- `.claude/settings.json` — your permissions, plus a line registering each hook
- `.claude/hooks/hooks.config.sh` — your hook settings (`NDF_SOURCE_ROOTS`)
- `.claude/hooks/pre-commit-tests.sh` — your test command (ships as a placeholder you fill in)

Content under the `.ndf/` tree (`.ndf/project/`, `.ndf/active/`, `.ndf/archive/`) is NOT manifest-tracked — `/planning` creates artifacts there on demand using its embedded templates; once populated, you own them (the framework will not overwrite your content). The same applies to `docs/references/` (stack reference material populated during planning).

These you own outright and the manifest does not track at all:

- `CLAUDE.project.md` — your project identity, stack, key rules, verification commands
- `.claude/skills/` — project-specific skills, if any
- `.claude/orchestrator/` — project-specific orchestration, if any
- Your project's source and test trees
- `docs/` (except `docs/references/`, where the framework asks you to keep stack references)
- Anything else you add to the project (your own commands, your own agents, etc.)

Project-specific customizations belong in `CLAUDE.project.md`, your settings allow-list, `.claude/hooks/hooks.config.sh`, and `pre-commit-tests.sh` — the four places built to hold them, none of which the framework ever overwrites or asks you about. Avoid editing the framework files directly unless you genuinely need to: every such edit becomes something to answer a prompt about on a future `ndf update`, and skipping that prompt is how a project quietly stops receiving fixes.
