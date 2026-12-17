<!-- Append new entries at top. Newest first. -->

## [2026-12-17][a] — Clarify: logging on any day, effort and pain per exercise, editing a saved training, several workouts a day, a save button, and the video for clients

**Author:** /planning (ghosty session)
[affects: feature-exercise-library]
**Decision.** Locked by the owner in Clarify, each asked as a question with options.
(1) A client can log any of their workouts on any day, also a day with no workout planned (a training done a day late, or an extra one). Planning extra trainings stays out of scope.
(2) Effort (0 to 10) and pain compared with last time (less, same, more) are reported per exercise, both optional; the owner chose this over once per training.
(3) A client can change a saved training at any time; it then shows that it was edited and when. Earlier values are not kept; the owner chose this over keeping them.
(4) Practitioners do not see a client's logged trainings in this feature; `client-overview` shows them.
(5) The today screen starts the list of what changed since the client's last visit, with a changed schema as its first item; later features add their items to the same list.
(6) A weekday can have several workouts.
(7) A practitioner's changes to a schema reach the client when the practitioner taps Save, as one new version; a half-finished edit never reaches the client.
(8) A client may play an exercise's video in the training flow, in the same player practitioners use, which loads only after a tap. This answers `exercise-library`'s open question "May a client play an exercise's video?" (its `open-questions.md`).
(9) Confirmed as load-bearing: workouts follow weekdays and repeat every week; "today" is the day in the organisation's time zone (Europe/Amsterdam) for every client.
**Rationale.** The owner's answers. (1) What really happened is recorded. (3) Typos can be fixed; the mark keeps the change visible. (7) One version per save gives the client one coherent schema and one "changed" item. (8) The version-one scope promises "optional video" in the training flow.
**Alternatives considered.** (1) Logging only on planned days. (2) Once per training, as in the concept. (3) Same day only; never after saving; keeping earlier values. (4) A simple list of trainings on the client's page. (5) Leaving the list to a later feature. (6) One workout per weekday. (7) Every change visible at once, as in the concept. (8) No video for clients.
**Impact.** `spec.md`; `exercise-library`'s open question on client video, answered here.
**Open questions created.** none
