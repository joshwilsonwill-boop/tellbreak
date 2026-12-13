# Decision Log

This log separates locked product requirements from operational assumptions and unresolved implementation choices. Do not promote a recommendation to an approved decision without product-owner confirmation.

## D-001 — Product and technology contract

- **Status:** Locked by the Tellbreak engineering contract.
- **Decision:** V1 is an offline-capable 60-second, three-lane event mini-game using Vite, React, strict TypeScript, Canvas 2D, Vitest, Playwright when UI testing is ready, Web Audio API, localStorage, and later a service worker. Gameplay rules stay independent of React, DOM, rendering, and storage.
- **Consequence:** No backend, cloud leaderboard, authentication, multiplayer service, runtime AI, or V1.1 features are part of this foundation.

## D-002 — Challenge identity and deterministic schedule

- **Status:** Locked values; schedule details still pending.
- **Decision:** Initial challenge ID `tellbreak-booth-2027-01`, seed `20270101`, engine version `1`, duration `60000` ms. The seed/version determine every participant's schedule independently of rendering. Use the specified phase intervals: 1350 ms through 15 seconds, 1200 ms through 30 seconds, 1050 ms through 50 seconds, and 900 ms through 60 seconds. Final-phase feints are exactly 25% of attacks scheduled in that phase, rounded to the nearest whole attack; preview and committed lanes differ and commitment locks the destination.
- **Consequence:** Schedule algorithm and fixtures must be versioned. The exact interval anchor, first attack placement, phase-boundary inclusion, rounding convention for an exactly-half feint count, and preview/commitment/impact lead times are not specified yet. No numeric lead times are approved. Preserve non-overlapping actionable windows and feasible counters; bring any conflict back for a product decision.

## D-003 — Clock and elapsed time

- **Status:** Locked clock source; event precision details pending.
- **Decision:** Run for exactly 60,000 ms after a three-second countdown. Use `performance.now()` for gameplay and relative elapsed event timestamps; use `Date.now()` for wall-clock reign metadata only.
- **Consequence:** Animation frames cannot determine score or duration. Exact quantization of fractional-millisecond inputs, equal-timestamp ordering, and background/sleep behavior remain to be defined before engine implementation.

## D-004 — Scoring contract

- **Status:** Locked thresholds and values; calculation order pending.
- **Decision:** Signed error is `inputAtMs - impactAtMs`. PERFECT: absolute error ≤85 ms, 120 base points. CLEAN: >85 and ≤180 ms, 70. GUARD: correct lane, 181–420 ms early, 25. MISS: wrong lane, no response, >180 ms late, or >420 ms early, zero. Multipliers: streaks 1–2 x1, 3–5 x1.5, 6–9 x2, 10+ x3. PERFECT/CLEAN increase streak; GUARD/MISS reset. Accuracy is `(perfects + cleans + guards) / totalScheduledAttacks * 100`.
- **Consequence:** Deterministic integer rounding is required, but whether a successful counter uses the pre- or post-increment streak, how GUARD interacts with the multiplier, and the exact rounding operation need confirmation. Do not silently choose them.

## D-005 — Input attribution and response closure

- **Status:** Partly locked; assignment rule pending.
- **Decision:** The first actionable input after commitment resolves an attack. A wrong-lane attempt is a MISS and closes it; later presses cannot score against that attack. No-input attacks become MISS when their response window closes. Record first input attempts, including wrong lanes.
- **Consequence:** The precise assignment rule when no attack, or more than one candidate attack, is eligible is not specified. A prior technical recommendation was to accept input only for the sole unresolved committed attack; it is not approved. Pre-commitment and post-closure input handling also needs an explicit rule.

## D-006 — Replay and ghost

- **Status:** Locked.
- **Decision:** Reconstruct from the same challenge ID, seed, engine version, generated schedule, recorded first attempts, and scoring rules. Use relative timestamps, derive unanswered misses, recompute score, reveal no future actions, pulse the relevant lane, and advance independently of rendering cadence. Invalid/incompatible replay shows `RUN COMPLETE` and does not mutate the champion.
- **Consequence:** Cached replay scores are untrusted. Whether a challenger result from a run with an invalid champion replay can enter the leaderboard remains unspecified. Replay must meet its December 27, 2026 cut line or be removed for standalone V1.

## D-007 — Seat and progression

- **Status:** Locked.
- **Decision:** The first completed run claims an open seat; a higher score takes an occupied seat; tie or loss defends it, and a tie preserves the champion. New champion starts with zero defences and challengers faced. Counts represent completed local runs, not verified people.
- **Consequence:** Seat transition logic must be a deterministic, idempotent domain operation and must not be applied to an abandoned active run.

## D-008 — Local storage and kiosk concurrency

- **Status:** Storage/retention locked; single-tab operation is an explicit V1 assumption.
- **Decision:** Use localStorage with runtime validation. Keep the top ten score summaries and one current champion replay; do not keep historical replays. Operate the kiosk with one active kiosk tab. Local data is not tamper-proof.
- **Consequence:** Validate persisted data and replay consistency but never claim security against deliberate modification. Cross-tab coordination is out of scope under the single-active-tab assumption; localStorage does not provide transactional compare-and-swap.

## D-009 — Initials, abandonment, and kiosk reset

- **Status:** Some behavior locked; timeout and interruption policy pending.
- **Decision:** Initials are exactly three alphanumeric characters; abandoned initials use `GUE` after a timeout. The application returns to the attract experience for repeated kiosk play.
- **Consequence:** Timeout duration, automatic reset delay, browser focus loss/sleep/reload handling, and persistence-failure behavior have not been specified. Do not invent timing values.

## D-010 — Milestone cut line

- **Status:** Locked.
- **Decision:** Do not implement V1.1 features before V1. Replay acceptance is due December 27, 2026; if it misses, remove replay and ship standalone. Target submission is January 9, 2027; deadline is January 12, 2027 at 20:00 WAT.
- **Consequence:** Protect a working standalone game from replay scope risk.