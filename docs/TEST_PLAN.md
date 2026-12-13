# Test Plan

## Verification commands

- `npm run lint` — ESLint checks the repository.
- `npm run build` — `tsc -b` type-checks the referenced TypeScript projects before the Vite production build.
- `npm run test` — runs Vitest once; `npm run test:watch` runs its watch mode.
- Playwright is intentionally not installed until the browser UI is ready for end-to-end testing.

The current Vitest suite exercises the PRNG and challenge schedule, as well as a smoke test. It is evidence for those core generator behaviors only; scoring, replay, persistence, and playable gameplay are not implemented yet.

## Core unit tests (generator implemented; gameplay acceptance pending)

- Seeded PRNG output vectors, independent named streams, and identical-input schedule determinism.
- Exact cadence and phase boundaries, final-phase feint count (`Math.round(count * 0.25)`), distinct preview/committed lanes, and locked commitment.
- At least 1,000 reproducible seeds checking determinism, cadence, lane-run fairness, response-window completeness, and absence of overlapping actionable windows; assertion context includes the failing seed.
- Golden production generator fixture: 52 attacks, 10 final-phase attacks, 3 feints (ID 42 at 50850 ms, ID 46 at 54450 ms, ID 47 at 55350 ms); first and last impacts are 1800 and 58950 ms, and the latest response close is 59130 ms. Pin the complete schedule with SHA-256 `8d916201540944de6adf18658b37aafac9c1507986f21ed6c25c797e8754b586`, computed from UTF-8 `JSON.stringify` output of ordered tuples `[id, telegraphAtMs, commitmentAtMs, impactAtMs, previewLane, committedLane]` so canonical field order is explicit.
- Keep the version-1 PRNG and schedule output stable; generator changes that alter seeded schedules require explicit engine-version compatibility review because replays reconstruct their attack schedule from the challenge configuration.
- Score categories at each threshold and adjacent values; correct/incorrect lanes; first-attempt-only resolution; no-input misses; streak and multiplier boundaries; deterministic integer rounding; accuracy denominator.
- Full-duration run and final-window handling, including delayed frame advancement. For the current schedule, verify the last attack response closes by `60000` ms; production closes at `59130` ms.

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