---
name: fast-lane
description: >
  Changes a value — an amount, a wording or an appearance — and leaves the
  code as it is, without a plan. Started only by the developer typing /fast-lane.
disable-model-invocation: true
---

The developer typed `/fast-lane`. The change they asked for: $ARGUMENTS

Plan before code is the rule for all other work. This lane takes one kind of
change past it: **the fast lane changes a value and leaves the code as it is.**
It writes no spec, design or task file and no feature folder, writes no new
test, and dispatches no subagent — you do every step yourself. The commit is
its record.

Only the developer opens this lane, by typing this command. A request in
prose gets the refusal `CLAUDE.md` gives, which names `/planning` and
`/fast-lane`; never open the lane or create a `fix/` branch on your own.

If the change asked for is empty or unclear, ask one Question: what value to
change, and to what. Stop there.

Work the steps in order. Create the branch before any edit, and make the
change even when you already expect a stop: a stop hands the change back to
the developer.

## The rule

A value is one of three kinds:
- **an amount** — a number that measures something: a size, a count, a
  duration, a limit. A number written in place, as in `if (retries > 3)`, is
  an amount; the operator, the names and the shape of the expression around
  it are code;
- **a wording** — text written for people: a label, a message, a
  description, a log line. The text of one translation under a fixed key is a
  wording; a text that is itself the key its translations are looked up by is
  an identifier;
- **an appearance** — a style: how something looks, such as a colour, a width
  or a font; never the layout of source code.

The lane **stops** when any of these holds:
- **(a) Code or structure changed:** a condition, a calculation, a call, a
  name, a key, a placeholder inside a text, or a file added, removed or
  renamed.
- **(b) The value is a switch or an identifier:** on or off, a mode, a code,
  a version, an address, or anything another place must match. That includes
  a text that code, a script or a monitor compares, and a style that hides or
  disables something. The places are the ones the repository shows, and the
  ones the kind of value implies: a status code, a stored value or a rate
  another device must use has another side even when it is not in the
  repository. The project's own tests are not such a place: step 4 corrects
  them.
- **(c) A reviewer row or the security screen applies:** a plan-guardian,
  simplicity-challenger or security-reviewer row of `/implement`'s Step 8.1
  reviewer-set checklist holds for the changed lines, or the value sets how a surface
  on `/planning`'s Stage-4 security screen behaves (a session lifetime, a
  token's expiry, a number of login attempts), wherever it is held, an
  environment default included. Read both where they stand, against the
  changed lines, reading the security-reviewer row's environment-variable
  item this way: a value is judged by what it sets, never by whether it is
  held in a constant, a settings file or an environment default — the
  default of an environment read, or of a settings
  field a library fills from the environment, is judged like the same value
  in a plain constant. An amount on a line that builds a query, or reads,
  writes or deletes stored data, stops; an amount in a setting that such a
  line uses does not stop for that reason alone. A new environment read, a
  renamed variable or a fallback rewritten as another expression is code or
  an identifier: (a) or (b); a changed amount inside a fallback is judged as
  an amount.
- **(d) A record names the thing changed** (step 3).
- **(e) A test fails for another reason than stating the old value.**

There is no limit on lines or files.

| Project | Passes | Stops |
|---|---|---|
| HTTP API | default page size 20 → 50, held as a constant or an environment variable's default; a timeout, held as a constant or as an environment variable's default; an error message no code or script in the repository compares | a status code 404 → 410 (b); a session lifetime, wherever it is held (c); a new environment variable read (a) |
| Data pipeline | rows per batch 500 → 1000, held as a constant; a retry delay | a stored status value `"shipped"` → `"dispatched"` (b); a number in the condition that picks the rows a job deletes (c) |
| Firmware | a sampling interval; the text of a diagnostic message | a feature flag (b); a serial baud rate the other device must match (b) |
| Command-line tool | the help text of an option; a default number of retries | an exit code (b); a log level `info` → `debug` (b) |
| Web front end | a box width 320px → 400px; a button label "Hide" → "Hide this element" under a fixed message key | a style that hides an element (b); a message key renamed (a) |

## Steps

1. **Branch.** `git status --porcelain --untracked-files=no` must print
   nothing: the lane's commit and its tests hold only its own change.
   Otherwise halt — the developer commits or sets aside what is there, then
   types `/fast-lane` again. Note the current branch as `<base>`. A detached
   HEAD, or a current branch that is itself a `fix/` branch, halts the same
   way: the developer checks out the branch the change belongs on. Choose a
   slug of lowercase letters, digits and hyphens, starting with a letter or
   digit, that names the change and is not yet used by a branch, and run
   `git checkout -b fix/<slug>`.

2. **Make the change** the developer asked for, and nothing else: tests,
   records and documentation that state the old value wait for step 4. Save it:
   `mkdir -p .claude/orchestrator`, then
   `git diff > .claude/orchestrator/fast-lane-change.diff`. Read the diff:
   name each changed value's kind, and walk stops (a), (b) and (c) against
   it.

3. **Records.** The names are the symbol, key, selector or setting that holds
   each changed value, and each file step 2 changed by its path, also by its
   file name when no other tracked file has that name. Search every
   `decisions.md` and `open-questions.md` under `.ndf/` outside `history/`
   folders and `.ndf/project/history/v5-lifted-legacy*.md`; then, under
   `.ndf/project/`, each fact with a `Decided:` line under it and each entry
   of `project.md`'s `## Open questions (cross-feature)`. For example:
   `grep -rnwF --exclude-dir=history --include=decisions.md --include=open-questions.md -e '<name>' -e '<path>' .ndf/`,
   `grep -rnwF --include='v5-lifted-legacy*.md' -e '<name>' -e '<path>' .ndf/project/history/`
   and `grep -rnwF -e '<name>' -e '<path>' .ndf/project/`.
   Read each entry or fact that holds a hit whole. Leave out the
   `## Parked findings (planning-quality)` section and any entry carrying
   `**Superseded by:**` or `**Resolved by:**`. One about the thing changed
   stops the lane (d); one that uses the name for something else does not.

4. **Correct what states the old value.** Search the tracked files for the
   old value and for the name that holds it. Every test that states the old
   value of the thing changed gets the new value in the same change, and so
   does every line that describes the system as it is now: under
   `.ndf/project/` and `.ndf/active/`, and in the project's documentation.
   What records the past or a decision keeps its words: never edit
   `.ndf/archive/`, a `history/` folder, a dated changelog entry, any
   `decisions.md`, `decisions-archive.md`, `open-questions.md` or
   `open-questions-resolved.md`, a fact with a `Decided:` line, or a
   cross-feature open question. One of those that this search shows to be
   about the thing changed is stop (d); one that only holds the same number
   or words is not. A hit in code, a script or a monitor or alert
   configuration that compares or matches the old value is stop (b).

5. **Check the finished diff.** Read `git diff` again: beyond step 2's
   change, only old values in tests, records and documentation changed. For
   each amount, list the places that read it: search for the name that holds
   it (for a number written in place, the line itself). For each wording,
   note where it is shown — a page, an API response, command output, a log —
   and the other languages' entries for it, which stay as they are.

6. **Run the tests the change touches**, selected and run as `/implement`
   Step 5 says (*Which tests to run*, the run form, the background run and
   wait, the log), then lint and type check. A test that fails only because
   it states the old value is corrected (step 4) and the run repeated. Any
   other failure is stop (e).

7. **Commit.** Stage the changed files with `git add <files>`, then commit in
   a Bash call of its own, `git commit` alone in it:
   `[fast-lane] <what changed, old → new>`. The commit gate runs the
   project's commit script. If it blocks, read why: a test that states the
   old value is corrected and the commit retried; anything else is stop (e).

8. **List, then ask.** Remove `.claude/orchestrator/fast-lane-change.diff`.
   In the conversation's language, list:
   - each change: file, the name that holds it, old → new, its kind
     (amount, wording, appearance), and for a wording where it is shown and
     its other languages' entries;
   - each test and each record or documentation line corrected, or `none`;
   - for each amount, the places that read it;
   - the tests run and their result, and the commit.

   Then ask with the question picker, stem *"What should happen to
   `fix/<slug>`?"*, and carry out the answer in this checkout:
   - **Merge into `<base>`** — `git checkout <base>`, `git merge fix/<slug>`;
     when `<base>` tracks a branch on origin, `git push`. If the push is
     refused, stop there: delete nothing, say so, and hand the developer the
     push and the pull-request route as commands. Otherwise
     `git branch -d fix/<slug>`.
   - **Pull request into `<base>`** — `git push -u origin fix/<slug>`, open
     the pull request from `fix/<slug>` into `<base>`, then
     `git checkout <base>`. Whoever merges it deletes the branch, as after any
     pull request.
   - **Keep the branch** — `git checkout <base>`; the branch stays.
   - **Discard** — `git checkout <base>`, `git branch -D fix/<slug>`.

   Nothing is tagged, and nothing is recorded beyond the commit.

## When the lane stops

Make no commit, and hand back the change the developer asked for and nothing
else: `git restore --source=HEAD --staged --worktree -- .`, then
`git apply .claude/orchestrator/fast-lane-change.diff` (before step 2 saved
it, there is nothing to restore), then `git checkout <base>`,
`git branch -D fix/<slug>` (it holds no commit), and remove the saved diff.
Then **■ Halt**: *"<the change, and the stop in plain words: what changed beyond a value, what the value switches or identifies, which reviewer or security surface applies, which record names it, or which test fails and why>. Nothing is committed: the change is in your working tree on `<base>`, and `git diff` shows it. This change needs a plan: run `/planning`."*
