# Herstelcoach – Product definition (V1)

Status: draft, based on the concept file `Herstelcoach-concept-v0.2.html` and the
answers Vadim gave to the product questions. This document records **what** the
product is and **what is in and out of V1**. Technical and design decisions come
later, in separate documents.

Last updated: 2026-12-06 (scope refined in section 7; section 4 rewritten to match)

---

## 1. What we are building

A coaching application for a small team of practitioners (physio, strength
trainer, technique analyst) and their athlete clients, including athletes with
a small injury. Clients buy a guidance
trajectory with a custom duration. The team builds the training plan, the client
trains and logs, the team follows up, adjusts and communicates, all inside one
application that works on phone and on PC.

- **Owner**: Vadim's team. Scope and priorities are decided by the team.
- **V1 users**: one organisation, at most 3 practitioners, about 10 clients.
- **Long term**: sell the product to other practices. V1 is therefore built
  around an *organisation* as the unit of isolation from day one, even though
  only one organisation exists at launch.
- **Languages**: the interface is in Dutch and English. Content the team writes
  is stored once, in the language it was written in; only the public intake page
  is bilingual (S17).
- The name "Fysiofabriek" from the concept is dropped. Brand colours are placeholders.

## 2. Product goals

1. Keep athletes training between sessions with a clear plan and frictionless logging.
2. Give practitioners a triage overview of all clients: what is new, who needs attention, mark as handled.
3. Close the feedback loop fast: client logs or films, practitioner reviews, adjusts the schema, client sees the change at once.
4. Make progress visible to both sides: per exercise and toward a phased main goal.
5. One safe, structured channel for chat, session reports and internal team notes (no WhatsApp).
6. Work as a team: shared exercise library inside the organisation, several practitioners per client.
7. Handle the business side: a public intake questionnaire, trajectories with packages or custom pricing, and payment collection.

## 3. Decision log

Questions asked before planning, with the answers and what they mean for scope.
This is the record of the first round. Rows 7, 8, 12, 14, 15, 16, 22, 26, 27, 28,
29 and 30 were later refined or changed in section 7, which governs.

| # | Topic | Answer | Implication |
|---|-------|--------|-------------|
| 1 | Who is it for | Own team only for now (max 3 practitioners); later other practices | Organisation model from the start; single tenant at launch |
| 2 | Who decides | The team | No external stakeholder sign-off |
| 3 | Ownership | Own product | Own branding, no partner constraints |
| 4 | Scale | 3 practitioners, 10 clients | Small scale; no scaling work needed in V1 |
| 5 | Trajectory duration | Custom | Trajectory = start date + end date (or weeks), not fixed packages only |
| 6 | Billing | In the app: pre-arranged packages and custom ones with custom pricing | New feature versus the concept; online payment optional (see decision A) |
| 7 | Onboarding | Always an intake; a questionnaire before sign-up | New feature: intake questionnaire flow precedes account creation |
| 8 | Client types | V1: athletes who want to get better or stronger. Team: technique analyst, strength trainer, physio | "Fysio" becomes "practitioner" with a role label; rehab-specific wording is secondary |
| 9 | Practitioner usage | Throughout the day | In-app inbox and badges are central |
| 10 | Attention triggers | Defaults are fine: no log for X days, more pain reported | Keep as in concept; more triggers later |
| 11 | Client freedom | None in V1 | Client cannot plan extra trainings, swap exercises, change weights or book appointments |
| 12 | Logging | Every field optional except "done"; "done" logs the prescribed defaults | One-tap training completion; detailed fields are optional |
| 13 | Execution video | Optional upload field, not required | Keep video upload, keep it optional |
| 14 | Goals authoring | Practitioner input plus templates | Goal and phase templates are a feature |
| 15 | Sub-goal completion | Practitioner confirms each one | The app may *propose* a sub-goal as reached from logs; nothing ticks automatically |
| 16 | Client visibility | Never other clients' data; otherwise everything except internal notes | Internal notes and internal reports hidden from client; all else visible |
| 17 | Chat | Yes; clients can always message; no response-time promises | Chat stays; consultation hours shown as information only (decision C) |
| 18 | Chat after trajectory | Allowed | Chat access is not tied to trajectory status |
| 19 | Push notifications | Not in V1 | In-app notifications only; training-day reminders dropped (decision B) |
| 20 | Several practitioners per client | Sometimes; organisations as the sharding unit | Treatment team per client within an organisation |
| 21 | Colleague visibility | Only shared clients | A practitioner sees a client only when in that client's treatment team |
| 22 | Library visibility | All libraries within the organisation | Organisation-wide library; personal "mine" view is a filter |
| 23 | Practice-system integration | Not relevant | Out of scope |
| 24 | Client self-booking | No | Out of scope; practitioner-managed appointment list instead (decision D) |
| 25 | Existing videos | None | Library starts empty; exercises without video are the normal case |
| 26 | Languages | Dutch and English | Interface and content in both languages |
| 27 | Medical data | Later | Deferred |
| 28 | Retention and deletion | Later | Deferred; design so it can be added |
| 29 | Professional obligations | None | No regulatory record-keeping requirements in V1 |
| 30 | Success criteria | Works smoothly, no odd user paths, no major bugs, several feedback rounds done, no foreseeable resource problems | Quality and stability over feature count |
| 31 | First users | Internal clients | Pilot with internal clients |
| 32 | Drop or missing | N/A | – |

## 4. V1 scope

Agreed scope after the planning round of 2026-12-05/06. Each line that section 7
added or changed carries its S-number.

### In scope

**Organisation, accounts and access**
- One organisation with practitioners (role label: physio, strength trainer, technique analyst) and clients. The organisation is the unit of isolation.
- One practitioner role, plus an owner mark on one practitioner. Owner-only: adding and removing practitioners, organisation settings (payment provider, intake questions), deletion requests and organisation-wide export (S5). The last two reach every client and are an exception to team-scoped access; the owner cannot open or browse clients outside their own teams in the normal screens (S19). A second exception: the owner has a team overview — every client's name and treatment team, nothing else — and can add or remove team members for any client from it; each such change is recorded in the app's log (S21).
- Sign-in with email and password; a second step (authenticator app code) for practitioners. No self-registration: accounts are created by invitation, with a password set through an email link (S6).
- Treatment team per client. A practitioner sees a client, including prices and payments, only when on that client's team (S5).
- Interface in Dutch and English, chosen per user (S17).

**Intake**
- Public intake questionnaire that anyone can open, in Dutch and English. Submitting guarantees nothing: it can lead to an intake conversation (S4, S17).
- Submissions list for all practitioners; review, then contact the person or decline. After the conversation a practitioner creates the client account and trajectory, and the answers become part of the client's record (S4).
- Declining deletes the answers; a submission that has not led to a client 90 days after it was submitted is deleted (S4b).
- One questionnaire, with questions the owner can edit. The question content is defined separately.

**Trajectories and payments**
- Trajectory per client with a custom duration and a package price or a custom price.
- Record of what is owed and paid; payments made outside the app can be marked as received by hand.
- Online collection through a payment provider: payment requests the client pays in the app, and automatic charges on a schedule after the client gives permission once (S3, S3b).
- The practitioner chooses the payment mode per trajectory. The client sees their own price and open amount, read-only.

**Client record**
- The app is the record of what the team noted and reported about a client (S1b).
- Nothing in a client's record is deleted from inside the app; ended clients are archived (S2). Exception: execution video files are deleted 6 months after upload, with the feedback kept (S14).
- Full-record export per client, internal notes included (S2).
- A deletion on a person's request has no screen in the app: the owner carries it out by hand, outside the normal screens, and enters it in the app's log (S2, S19).
- A log in the app of every owner export and every team change the owner makes from the team overview, both written by the app, and every deletion on request, entered by the owner: who, what and when (S19, S21).
- Notes, reports and video feedback show author and time; a later edit is marked (S2).

**Practitioner side**
- Client list with filters: all, open items, needs attention. "Handled" clears the open items for the whole team and shows who marked it (S8).
- Signals: nothing logged for a set number of days (clears when the client logs again); more pain reported (cleared by "handled").
- Client overview: signals, activity feed, session reports written for the client or as internal.
- Schema editor: several named workouts per client, each assigned to weekdays; blocks that can be added, renamed, reordered and removed; exercises with sets, repetitions or seconds, and weight. A change applies from the next training; logged trainings keep what was prescribed at the time (S10).
- Goals: main goal, phases and sub-goals, free text or tied to an exercise with a target. The app proposes a reached sub-goal or the next phase; a practitioner confirms. A goal structure can be saved as a template shared within the organisation (S11).
- Progress per exercise with effort and pain, as chart or table.
- Review of client execution videos with written feedback.
- One chat per client, shared with the whole treatment team, showing author and role per message; quick replies; an inactivity reminder message that marks the client as "reminded" (S7, S8).
- Internal notes and internal reports, hidden in the client's screens.
- Exercise library visible to the whole organisation: "mine" filter, favourites, copy and adapt, optional video (upload or link). Only the creator and the owner edit an exercise; an exercise in use is archived, not deleted. The library starts empty (S12).
- Agenda: weekly availability per practitioner, free slots, booking a client into a slot or at another time, change and cancel, double-booking flag (S13).
- Settings: inactivity threshold; online hours per practitioner, shown to clients as information only.

**Client side**
- Today screen: today's workout in at most two taps, and a list of what changed since the last visit (S16).
- Training flow: instructions and optional video. "Done" stores the prescribed values as performed; sets can be edited; effort, pain, a note and a video upload are optional, and unreported effort and pain stay empty. Every set is stored (S9).
- Execution video upload: at most 60 seconds, reduced in size on upload, visible to the client and their team (S14).
- Read-only agenda with training days and appointments, including changes and cancellations.
- Chat with the treatment team, also after the trajectory ends; the team's online hours as information.
- Progress per exercise and toward the current phase; trajectory status (week x of y); own price and open amount.
- Readable session reports; language choice.
- After the trajectory ends: read-only access to own history.
- The same screens on a PC, laid out wider (S18).

### Out of scope for V1
- Full rehabilitation tracks for heavily injured patients (S1b).
- Client self-planning of extra trainings, swapping exercises, changing weights.
- Client self-booking of appointments.
- Client ticking of sub-goals (S11).
- Practice-system integration.
- Push notifications, notification emails, training-day and appointment reminders (S13, S16).
- Auto-reply outside online hours.
- Offline use (S15).
- Translation fields for content; goal or exercise content shipped with the app (S11, S17).
- Private library exercises (S12).
- Role-specific permissions beyond the owner mark (S5).
- Multi-organisation administration and selling to other practices.
- An app-store app; wanted later, next to the web version (owner, 2026-12-06).
- A complete retention and deletion policy; only the rules in S2, S4b and S14 exist.

### Definition of done (S18)
1. At least two feedback rounds with internal clients, each after at least two weeks of real use, with all three practitioners taking part.
2. No major bug open: no entered data lost or shown wrongly, nobody sees data they should not see, and logging a training, changing a schema, sending a chat message and paying can all be completed.
3. A client reaches today's training in at most two taps, and every pilot client has logged a training without being helped.
4. A screen is usable within two seconds on a phone with a normal mobile connection.
5. For the first pilot version, hosting, storage and email together cost under 50 euros a month, not counting payment provider fees. The ceiling applies to the pilot only; spend may grow with use afterwards (S18).

### Open points
- Whether the physio's work with small injuries carries a legal treatment-file duty with a fixed retention period — for the team's physio to confirm with their professional association (S1b).
- The intake questions themselves.
- Retention and deletion rules beyond S2, S4b and S14.
- Choice of payment provider (technical plan).
- Which internal clients take part in the pilot.

## 5. Decisions on the follow-up questions

Record of the second round. Decisions A, D and G were later extended in section 7
(S3 and S3b, S13, S5), which governs.

| # | Question | Decision |
|---|----------|----------|
| A | Billing depth | Record owed and paid amounts in the app; online payment collection is included as an option, not mandatory per trajectory |
| B | Reminders without push | Dropped for V1 |
| C | Consultation hours | Kept as information only; no auto-reply |
| D | Agenda | Simple list of appointments created by the practitioner, visible read-only in the client's agenda |
| E | Intake questionnaire | Questions defined later; mostly about injuries and risks to be aware of. One configurable questionnaire is enough |
| F | English content | Not in V1; interface bilingual, exercise and goal content Dutch first |
| G | Practitioner roles | Permission model prepared for several roles; V1 uses one practitioner role |
| H | Trajectory end | Client keeps read-only access to their history |

## 6. Next steps

1. Write the implementation plan: platform choice, architecture, data model, milestones.
2. Define the pilot with internal clients and the feedback rounds.
3. Define the intake questionnaire content (can run in parallel with the build).

## 7. Scope refinement (planning questions, from 2026-12-05)

Answers given during planning, one question at a time. Where an answer changes
an earlier section, this table governs. Sections 1, 2 and 4 have been brought in
line with it; sections 3 and 5 are kept as the record of the earlier rounds.

| # | Question | Answer | Implication | Changes |
|---|----------|--------|-------------|---------|
| S1 | Is the app used for performance coaching only, or also for recovery? | Both: athletes following a training schedule, and clients who want to recover from something | Recovery clients are a V1 audience, as in the concept (client type sport or recovery). Whether recovery work in the app is physiotherapy treatment (a care relationship) is asked as S1b | Decision 8 ("rehab-specific wording is secondary") and the out-of-scope line "Rehab-specific goal wording and templates" are reopened |
| S1b | For recovery clients, is the treatment record kept outside the app? | No: the records are kept in the app. The audience is athletes with a small injury, not heavily injured patients who need a full physio recovery track | The app is the only record of what the team noted and reported about a client. Full rehabilitation tracks stay out of V1. What "the app is the record" requires in V1 (deletion, client access to notes, edit history) is asked as S2. Whether a legal treatment-file duty applies to the physio's work with small injuries is an open point for the team's physio to confirm with their professional association | Decision 27 ("medical data: later") and decision 29 ("professional obligations: none") are reopened; decision 8 becomes "athletes, including athletes with a small injury" |
| S2 | Which record-keeping rules apply in V1, now that the app is the record? | Three rules accepted: (1) nothing in a client's record is deleted from inside the app — ended clients are archived, and a deletion request is handled by hand by the owner until retention rules exist; (2) internal notes stay hidden in the client's screens, but a practitioner can export a client's complete record, internal notes included; (3) notes, reports and video feedback show author and time, and a later edit is marked as edited | No delete screens for client records; one full-record export per client; author, created-at and edited-at on notes, reports and video feedback | Adds to V1 scope: client record export. Narrows decision 16: internal notes are hidden in the client's screens, not withheld on request |
| S3 | Does V1 collect money online, or only record what is owed and paid? | V1 also collects money online | Online payment is in V1 scope (confirms decision A after a cost challenge). A payment provider must be chosen in the technical plan; the payment flow gets its own security review. Assumed, since the client pays in the app: the client sees their own trajectory price and open amount, read-only. The shape of collection (single payments or automatic recurring billing) is asked as S3b | None — decision A stands |
| S3b | Payment requests only, or automatic recurring charges? | Automatic charging is included in V1 | V1 payments cover both: payment requests the client pays in the app, and automatic charges on a schedule after the client gives permission once. Adds permission management, failed-charge handling and retries, and stopping or pausing charges when a trajectory changes. Assumed until contradicted: the practitioner chooses the payment mode per trajectory; payments made outside the app can be marked as received by hand; a failed charge is flagged to the practitioner and does not block the client's access by itself | Extends decision A |
| S4 | Is the intake questionnaire reached by personal link only, or is it public? | Public: anyone can open and submit it. A submission does not guarantee a trajectory, only a possible intake conversation | Public intake page; submissions land in a list for the practitioners; a practitioner reviews and either contacts the person for an intake conversation or declines. Only after that conversation does a practitioner create the client account and trajectory, at which point the answers become part of the client's record. Assumed until contradicted: every practitioner in the organisation sees incoming submissions (no treatment team exists yet); the page states that submitting guarantees nothing, shows a privacy notice and asks consent for the health questions; the page has spam protection; the conversation itself is arranged outside the form. What happens to submissions from people who never become clients is asked as S4b | Refines decision 7: "questionnaire before sign-up" becomes questionnaire, then intake conversation, then account |
| S4b | May a submission from someone who never becomes a client be deleted? | Yes | Declining a submission deletes its answers, keeping only the date and the outcome; a submission that has not led to a client 90 days after it was submitted is deleted automatically, whether or not someone contacted the person (proposed period, not objected to; wording made exact on 2026-12-06 — the proposal said "a submission nobody acted on"); a submission that leads to a client is kept as part of that client's record | First concrete retention rule; the rest of decision 28 stays deferred |
| S5 | Equal rights for all practitioners, or one owner with extra rights? | One owner, as proposed | Owner-only: adding and removing practitioners; organisation settings, including connecting the payment provider and editing the intake questions; handling deletion requests and organisation-wide export. Every practitioner: review intake submissions and create clients; add colleagues to the treatment team of their own clients; create trajectories and payments for their own clients; the whole training side. A practitioner sees prices and payments only for clients whose team they are on | Refines decision G: one practitioner role plus an owner mark on one practitioner |
| S6 | Is a second sign-in step for practitioners acceptable? | Yes | Practitioners sign in with email, password and a code from an authenticator app, asked on a new device; clients have no second step in V1. Assumed until contradicted: everyone signs in with email and password; nobody can register themselves — a practitioner creates the client, the owner creates practitioners, and the person sets a password through an email link; a forgotten password is reset through an email link; a client stays signed in on their own phone for a long period | New: the product definition did not cover sign-in. Implies the app sends email (invitations, password resets) |
| S7 | One chat shared with the whole treatment team, or one conversation per practitioner? | One chat shared with the whole treatment team | One thread per client; every practitioner on the team reads and answers in it; each message shows its author and role; a colleague who joins the team later can read the history. Assumed until contradicted: each practitioner sets their own online hours and the client sees the hours of everyone on their team; a new client message is an open item for every team member | Replaces the concept's private one-to-one chat; confirms the summary's "chat with the treatment team" |
| S8 | Does "handled" clear open items for the whole team or per practitioner? | For the whole team | One shared open/handled state per client; the activity feed shows who marked it and when. Assumed until contradicted: "handled" clears new logs, messages, videos, notes and the "more pain" signal; the "nothing logged for X days" signal is not cleared by "handled" and disappears when the client logs again; sending the reminder message marks the client as "reminded" for the whole team | Settles a gap the concept left open (it assumed one practitioner per client) |
| S9 | What does a bare "done" store for effort and pain? | "Not reported" | Effort and pain are empty unless the client entered them; the "more pain" signal fires only on an explicit report; charts show a gap for a training without a reported value. Assumed until contradicted: "done" stores the prescribed sets, repetitions or seconds, and weight as performed, marked "as prescribed"; the client can edit sets before or after tapping "done"; every set is stored (the concept kept only the best value per exercise), and progress charts show the best value | Sharpens decision 12; departs from the concept, which always saved effort 6 and pain "same" |
| S10 | Same workout on every training day, or different workouts per day? | Different training days can have different workouts | A client's schema holds several named workouts, each assigned to one or more weekdays; the client's today screen shows the workout that belongs to today. Assumed until contradicted: the practitioner can add, rename, reorder and remove blocks within a workout; a schema change applies from the next training onward, and trainings already logged keep what was prescribed at the time | Extends the schema editor beyond the concept (one schema repeated on every training day, no block management) |
| S11 | Goal templates: written by the team in the app, or a fixed set shipped with it? | Written by the team in the app | A practitioner can save a client's goal structure (main goal, phases, sub-goals) as a template and start a later client from it; templates are shared within the organisation; no template content ships with the app, for performance or for recovery. Assumed until contradicted: a sub-goal is either free text or tied to an exercise with a target, and only the second kind can be proposed by the app from the logs; the client cannot tick sub-goals — the app proposes, a practitioner confirms, and the client sees it as reached after confirmation; the app proposes starting the next phase when all sub-goals of the current one are confirmed, and a practitioner decides | Closes the reopened out-of-scope line "Rehab-specific goal wording and templates": recovery templates are content the team writes, not something built. Sharpens decisions 14 and 15; departs from the concept, where sub-goals ticked automatically and the client could tick manual ones |
| S12 | Who may change an existing exercise in the shared library? | Only the creator; the owner can edit any exercise | Colleagues use "copy and adapt" to make their own version. Assumed until contradicted: an exercise used in a schema or a log cannot be deleted, only archived — archived exercises stay readable in old trainings and can no longer be added to schemas; an exercise's video is either an uploaded file or a link to YouTube or Vimeo | Completes decision 22; the concept's private exercises and "open my exercises to colleagues" switch are dropped |
| S13 | Does the practitioner's agenda need availability and free slots in V1? | Yes: availability and free slots are included | Each practitioner sets weekly availability; the agenda shows free slots; a practitioner books a client into a slot, and can change or cancel an appointment; the client sees appointments read-only, including changes and cancellations. Client self-booking stays out of scope (decision 24). Assumed until contradicted: a practitioner can also enter an appointment at a time outside their availability; the app flags a double booking; an appointment belongs to one practitioner and one client, and every team member of that client sees it; no appointment reminders are sent; the intake conversation is not an appointment in the app | Extends decision D ("simple list of appointments") back to the concept's slot-based agenda, without client booking |
| S14 | May a client's execution video be deleted automatically after a period? | Yes: delete after 6 months, keep the feedback | The video file is removed 6 months after upload; the feedback text, the date and the exercise stay in the record; the client is told this on the upload screen. Assumed until contradicted: an execution video is at most 60 seconds and is reduced in size on upload; only the client and their treatment team can view it; library videos are instructions, not client records, and are not deleted by this rule | Stated exception to S2 rule 1 (nothing in a client's record is deleted); second concrete retention rule under decision 28 |
| S15 | Must a client be able to log a training without a connection? | No: the app needs a connection throughout | No offline mode in V1. Assumed until contradicted: when saving fails for lack of connection, the values the client entered stay on the screen with a clear message and a retry button, so nothing has to be typed again | New: neither the concept nor the product definition covered this. Adds to out of scope: offline use |
| S16 | Should the app email a client when something new is waiting? | No: clients find out inside the app | No notification emails in V1; the only emails the app sends are invitations and password resets. Urgent changes, such as a cancelled appointment, are communicated by the team outside the app. Assumed until contradicted: the client sees a mark on each tab that has something new, and the today screen lists what changed since their last visit (a changed schema, new feedback, a new session report, a confirmed sub-goal, a new or changed appointment); practitioners get no emails either — their client list is their inbox | Confirms decision 19; adds to out of scope: notification emails |
| S17 | Language rule: interface bilingual, content stored once? | Yes: stored once, and the intake page in both languages | Buttons, menus, system texts and emails follow the language each user picked (Dutch or English); exercises, instructions, goals, templates, session reports and chat have one text each, with no translation field; the public intake page is the exception — the owner enters each intake question in both Dutch and English | Resolves the contradiction between decision 26 / the library line "both languages" and decision F: decision F governs, with the intake page as the one bilingual piece of content |
| S18 | What is the measurable definition of "V1 is done"? | Five criteria accepted; cost ceiling under 50 euros a month | (1) Pilot: at least two feedback rounds with internal clients, each after at least two weeks of real use, with all three practitioners taking part. (2) No major bug open at the end — a major bug is entered data lost or shown wrongly, someone seeing data they should not see, or a core action that cannot be completed (logging a training, changing a schema, sending a chat message, paying). (3) From opening the app a client reaches today's training in at most two taps, and every pilot client has logged a training without being helped. (4) A screen is usable within two seconds on a phone with a normal mobile connection. (5) Hosting, storage and email together cost under 50 euros a month, not counting payment provider fees — clarified on 2026-12-06: this ceiling applies to the first pilot version only, and spend may scale with use afterwards. Assumed until contradicted: a client on a PC gets the same screens as on the phone, laid out wider — no separate desktop design for clients | Replaces the wording of decision 30 with checkable criteria |
| S19 | The owner's organisation-wide export and deletion rights (S5) contradict "a practitioner reaches a client only when on that client's team" (decision 21). Which gives way? | Keep both owner rights, as the only exception | The owner can export the organisation's data and carry out a deletion request for any client without being on that client's team; each use is recorded in the app's log (who, what, when) — the app writes the export entry, and the owner enters the entry for a deletion carried out by hand (S2); the owner cannot open or browse clients outside their own teams in the normal screens. Intake submissions stay visible to every practitioner — a submission is not yet a client | Qualifies decision 21 and S5. Adds to V1 scope: a log of owner exports and deletions |
| S20 | Which technology route, and how is it hosted? | Our own server and database. The owner sets up the server later; for now everything runs locally. Build everything needed to host, in Docker containers; the host OS will likely be Ubuntu 24.04 | One programming language (TypeScript); a web app (React) that talks to our own server (Node.js) over an API; a PostgreSQL database; everything packaged as Docker containers that run locally now and on a self-managed Ubuntu 24.04 host inside the EU later. Choosing and paying for the host is the owner's later step, so the pilot cost ceiling (S18) is checked when the host is chosen. The technical record is `CLAUDE.project.md` | New: the technology choice. Keeps the later app-store app possible (same screens, same API) |
| S21 | When a practitioner leaves, a client who had only that practitioner on their team is left with nobody who can open their record. How should the app handle it? | The owner gets a team overview | The owner sees every client's name and who is on their treatment team, nothing else, and can add or remove team members for any client. Every team change the owner makes is recorded in the app's log. To read a client's trainings, notes or chat the owner must add themself to that team, and that addition is recorded like any other. The same overview covers a client whose only practitioner is ill or on holiday | Second exception to team-scoped access (qualifies decision 21, S5 and S19). Adds to V1 scope: the team overview, built in feature 1 |
