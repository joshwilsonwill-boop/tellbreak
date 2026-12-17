# Test Plan

## Verification commands

- `npm run lint` — ESLint checks the repository.
- `npm run build` — `tsc -b` type-checks the referenced TypeScript projects before the Vite production build.
- `npm run test` — runs Vitest once; `npm run test:watch` runs its watch mode.
- `npm run test:e2e` runs Playwright browser tests. Install a browser with `npx playwright install chromium` in a fresh environment; this workspace uses an ignored, locally installed headless Chromium shell.

The Vitest suite exercises the PRNG, challenge schedule, deterministic scoring, event-time processing, replay recording/reconstruction, champion transitions, injected storage, gameplay-controller orchestration, event-time normalization, arena visual-state mapping, audio-cue derivation, attract replay playback, and a smoke test. Browser storage and the playable attract/game/results flow are integrated.

## Core unit tests (generator, scoring, and event-time engine implemented)

- Seeded PRNG output vectors, independent named streams, and identical-input schedule determinism.
- Exact cadence and phase boundaries, final-phase feint count (`Math.round(count * 0.25)`), distinct preview/committed lanes, and locked commitment.
- At least 1,000 reproducible seeds checking determinism, cadence, lane-run fairness, response-window completeness, and absence of overlapping actionable windows; assertion context includes the failing seed.
- Golden production generator fixture: 52 attacks, 10 final-phase attacks, 3 feints (ID 42 at 50850 ms, ID 46 at 54450 ms, ID 47 at 55350 ms); first and last impacts are 1800 and 58950 ms, and the latest response close is 59130 ms. Pin the complete schedule with SHA-256 `8d916201540944de6adf18658b37aafac9c1507986f21ed6c25c797e8754b586`, computed from UTF-8 `JSON.stringify` output of ordered tuples `[id, telegraphAtMs, commitmentAtMs, impactAtMs, previewLane, committedLane]` so canonical field order is explicit.
- Keep the version-1 PRNG and schedule output stable; generator changes that alter seeded schedules require explicit engine-version compatibility review because replays reconstruct their attack schedule from the challenge configuration.
- Score categories at every threshold and adjacent value; wrong-lane misses; streak increment-before-multiplier thresholds; reset behavior; safe-integer overflow rejection; fixed GUARD points; and integer points.
- Event-time engine: first-attempt attribution at the inclusive `-420` opening and `+180` close, ignored `-421` and `+181` inputs, no expiry at the exact close, expiry at the first integer millisecond after close, chronological delayed advancement, rejected stale/backward/non-finite timestamps, and adjacent non-overlapping response windows.
- Checkpoint at `30000` ms includes accepted inputs at that timestamp and is captured before later events; verify `advanceTo`/`submitInput` call orders match, including an unanswered attack whose deadline is exactly `30000` (still actionable at `30000`, missed at `30001`).
- Runtime immutability: snapshots, accepted attempts, resolutions, nested attempt objects, and completed summaries cannot expose mutable engine state.
- Full-duration finalization resolves all attacks, accepts a timestamp at `60000` only if a response window includes it before finalization, rejects later inputs, freezes the summary, and rejects duplicate finalization.
- Compare the same timestamped inputs after frequent `16` ms updates, irregular `37` ms updates, delayed updates, and event-only advancement; final summaries must match.

## Replay and seat tests (core foundation implemented)

- Replay recorder stores accepted inputs only, including wrong-lane first attempts; ignored early/repeated inputs are not serialized, and event objects contain no attack IDs.
- Reconstruction uses caller-expected challenge config, the generated schedule, and the same engine; compare the complete final summary, counters, checkpoint, and unanswered misses against the recorded run.
- Reconstruct the same replay repeatedly and verify determinism; round-trip reproducible input patterns across multiple challenge seeds; cover an empty event list, exact integer timestamp preservation, response deadlines, same-time repeated inputs, and original event-array ordering.
- Validate runtime-untrusted data: malformed structures and extra fields, invalid/non-finite/fractional/out-of-range times, invalid lanes, stale or ignored events, unsupported schema/engine versions, challenge identity/configuration mismatches, and schedule fingerprint mismatches.
- Pin the schedule fingerprint format as `tellbreak-schedule-v1:` plus JSON serialization of explicit attack tuples `[id, telegraphAtMs, commitmentAtMs, impactAtMs, previewLane, committedLane]`; ensure validation returns a defensive immutable copy and rejects cached scores or supplied attack IDs.
- Keep schema version and engine version distinct; future versions require explicit compatibility dispatch or migration, not reinterpretation. Replay consistency validation is not tamper-proof authentication.
- Ghost events and lane pulses appear only at their timestamps; ghost and player scores progress independently.
- Reject malformed, tampered, unsupported-version, or incompatible replay data and never trust cached scores.
- Seat open, higher-score takeover, tie defense, lower-score defense, invalid challenger rejection, and invalid incumbent replay quarantine. A valid challenger with a quarantined incumbent must enter the leaderboard as `RUN COMPLETE` without changing champion ownership/progression; malformed or incompatible envelopes must remain untouched.
- Duplicate submissions with the original start revision, stale revision rejection, retained duplicate IDs, deterministic ranking ties, and runtime immutability; document that evicted IDs cannot be retained indefinitely and the controller must generate unique run IDs and submit only finalized runs.
- Ranking retains at most ten score summaries in score/earlier completion/run-ID order. Validate counters, accuracy, ordering, champion consistency, runtime immutability, and replay-authoritative score comparison. Historic summaries do not retain replays.
- Achievements, top-ten ordering, three-character initials, `GUE` fallback, and retention of only one champion replay.

## Persistence and browser tests

- Injected storage tests cover missing records/storage, malformed JSON, oversized reads and writes, unknown schemas, incompatible envelope challenges, invalid incumbent replay quarantine/preservation, corrupt champion metadata/summary, read failure, write failure, stale completion, immutable reload equivalence, and preservation of invalid records on rejected writes. Pending-initials reload remains a future browser integration test.
- V1 assumes one active local booth session/tab; do not claim cross-tab transaction safety or tamper resistance.
- Playwright browser tests cover the three-second countdown, full 60-second run, keyboard, pointer, and touch input, first seat claim, reload recovery, validated champion replay label, demo label for an open seat, malformed-storage preservation, the 30-second `GUE` fallback, and Canvas fallback when WebGL context creation fails. Attract and gameplay screenshots are written to ignored `test-results` artifacts.
- Remaining browser coverage: `visibilitychange` abandonment, storage-write failure messaging, a successful defense/takeover, rematch, and live sound output on real browser audio hardware. Pagehide abandonment, touch input, and portrait attract controls are covered. In-run ghost score comparison, achievements, and automatic post-results reset remain future work; the attract replay is implemented but is not the in-run ghost HUD.
- Verify production assets and offline reload after service-worker caching is implemented. Capture browser evidence for meaningful visual changes.

## 3D arena presentation tests

- Pure visual-model tests verify attacks are hidden before telegraph and after the inclusive response close, feints show preview then committed lanes only at commitment, wind-up and commitment tell data is correct, attack and effect progress is clamped, resolved attacks disappear, burst origin follows resolution time, streak pulses trigger at x1.5/x2/x3 milestones, and pressure camera progress is clamped from 50–60 seconds.
- Audio-cue tests verify exactly-once telegraph/commit/grade/streak/pressure transitions, including delayed frames and a resolution at the same elapsed timestamp. Synthesized audio itself is browser-native and degrades silently when unavailable.
- Replay-playback tests compare full-duration snapshots to authoritative replay reconstruction, check deterministic independent playback, verify rewind/loop rebuild behavior, and ensure the schedule-derived demo is accepted by the engine.
- Playwright exercises the attract and active screens with WebGL when available, preserves existing gameplay flow and controls, checks demo/champion replay labels across reload, and captures screenshots for visual inspection. A browser test forces WebGL context creation to fail and asserts the attract screen switches to the Canvas fallback.
- Rendering and visual effects may use animation-frame time for presentation only; schedule lookup and playback use the existing deterministic engine, and the gameplay controller remains authoritative for elapsed time, input, and scoring. Bloom is bypassed under WebDriver only to keep accelerated verification within its timeout.

## Completion evidence

For each implementation milestone, report actual strict type-check/build, lint, focused automated test output, and interactive browser evidence when the UI is involved. A successful build alone, unit suite alone, or screenshot alone is insufficient for a playable feature. Do not state that unexecuted tests passed.