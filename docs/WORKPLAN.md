# Engineering Workplan

Work in bounded, reviewable tasks. The order below follows dependencies; it is not authorization to implement multiple milestones at once.

1. **Foundation (current):** version-controlled existing scaffold, strict TypeScript, dependency lock, lint/build/test commands, initial engineering documents. Acceptance: clean `main`, two requested commits, smoke test and production build pass.
2. **Resolve engine decisions:** confirm timing quantization and attack attribution, cadence/phase anchors, commitment lead times, multiplier/rounding order, run-end handling, and background/interruption policy. Acceptance: decisions recorded before schedule/scoring code.
3. **Domain and architecture review:** validate terminology, boundaries, and state lifecycle with the product owner. Acceptance: shared glossary and module contracts reviewed.
4. **Seeded schedule:** implement the versioned PRNG and challenge schedule test-first. Acceptance: fixed challenge fixture plus at least 1,000-seed fairness simulation; no impossible or overlapping actionable attacks.
5. **Scoring and run engine:** implement deterministic attack resolution, first-attempt recording, and elapsed-time advancement. Acceptance: all timing, streak, miss, accuracy, rounding, and duration boundaries tested.
6. **Standalone playable run:** add countdown, Canvas rendering, mouse/keyboard/touch, and original feedback. Acceptance: strict build, automated behavior tests, and actual browser interaction.
7. **Replay and ghost:** record all first attempts and reconstruct against the same engine. Acceptance: live/replay equivalence, invalid replay rejection, no future reveal, browser evidence by December 27, 2026; otherwise apply standalone cut line.
8. **Seat and progression:** pure seat transitions, validated local storage, achievements, initials, and top ten. Acceptance: transitions, tie defense, corruption, duplicate completion, and progression tests.
9. **Attract, kiosk, accessibility, offline:** complete screen flow, reset behavior, accessible input and offline cache. Acceptance: repeated browser runs and offline reload verified.
10. **Playtest and release:** fix observed defects, public demo/repository, factual AI workflow record, and submission package by January 9, 2027.

Do not implement QR sharing, operator-controlled event rounds, reset controls, or historical reign archive before V1 ships. Do not push or merge without approval.