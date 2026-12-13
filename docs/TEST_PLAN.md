# Test Plan

## Verification commands

- `npm run lint` — ESLint checks the repository.
- `npm run build` — `tsc -b` type-checks the referenced TypeScript projects before the Vite production build.
- `npm run test` — runs Vitest once; `npm run test:watch` runs its watch mode.
- Playwright is intentionally not installed until the browser UI is ready for end-to-end testing.

The current smoke test only proves that Vitest executes. It is not evidence that gameplay behavior exists or works.

## Core unit tests (before gameplay acceptance)

- Seeded PRNG and attack schedule fixtures; identical challenge inputs yield identical schedules.
- Exact cadence and phase boundaries, final-phase feint count (25%, nearest whole attack), distinct preview/committed lanes, and locked commitment.
- At least 1,000 reproducible seeds checking determinism, cadence, fairness, response-window completeness, and absence of overlapping actionable windows.
- Score categories at each threshold and adjacent values; correct/incorrect lanes; first-attempt-only resolution; no-input misses; streak and multiplier boundaries; deterministic integer rounding; accuracy denominator.
- Full-duration run and final-window handling, including delayed frame advancement.

## Replay and seat tests

- Live-versus-reconstructed results with perfect, clean, guard, miss, wrong-lane, and unanswered attacks.
- Ghost events and lane pulses appear only at their timestamps; ghost and player scores progress independently.
- Reject malformed, tampered, unsupported-version, or incompatible replay data and never trust cached scores.
- Seat open, higher-score takeover, tie defense, lower-score defense, invalid replay, abandonment, and duplicate completion; transitions must be idempotent for a run identity.
- Achievements, top-ten ordering, three-character initials, `GUE` fallback, and retention of only one champion replay.

## Persistence and browser tests

- Validate malformed JSON, unknown schema/version, invalid champion replay, quota/unavailable storage, reload during pending initials, stale completion, and score consistency.
- Keep the explicitly assumed single active kiosk tab in scope; do not claim cross-tab transaction safety or tamper resistance.
- Once UI is implemented, use Playwright for mouse, keyboard, and touch flows; countdown, full run, visible score difference, lane pulses, results, initials fallback, rematch, repeated runs, frame throttling, and kiosk reset.
- Verify production assets and offline reload after service-worker caching is implemented. Capture browser evidence for meaningful visual changes.

## Completion evidence

For each implementation milestone, report actual strict type-check/build, lint, focused automated test output, and interactive browser evidence when the UI is involved. A successful build alone, unit suite alone, or screenshot alone is insufficient for a playable feature. Do not state that unexecuted tests passed.