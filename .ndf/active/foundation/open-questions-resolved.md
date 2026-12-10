<!-- Open questions that a decision resolved, moved here from open-questions.md. Newest first. -->

## [OPEN] Who runs the container check, and how?

**Author:** /planning (ghosty session)
Cloud sessions have the Docker client but no Docker daemon, so the container check and the feature's close-level verification cannot run there. The owner has Docker Desktop on their own machine. Either the owner runs the check by following the hosting guide and reports the result, or a session with access to that machine runs it. Until one of those happens, requirements 2 and 3 are built but unverified, and the feature cannot close.
**Resolved by:** [2026-12-10] — Hosting: the container check runs in the build, on the owner's computer

