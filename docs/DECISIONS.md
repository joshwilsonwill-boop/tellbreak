# Decision Log

This log separates locked product requirements from operational assumptions and unresolved implementation choices. Do not promote a recommendation to an approved decision without product-owner confirmation.

## D-001 — Product and technology contract

- **Status:** Locked by the Tellbreak engineering contract.
- **Decision:** V1 is an offline-capable 60-second, three-lane event mini-game using Vite, React, strict TypeScript, Canvas 2D, Vitest, Playwright when UI testing is ready, Web Audio API, localStorage, and later a service worker. Gameplay rules stay independent of React, DOM, rendering, and storage.
- **Consequence:** No backend, cloud leaderboard, authentication, multiplayer service, runtime AI, or V1.1 features are part of this foundation.

## D-002 — Challenge identity and deterministic schedule

- **Status:** Challenge values and version-1 timing/selection rules approved and implemented.
- **Decision:** Initial challenge ID `tellbreak-booth-2027-01`, seed `20270101`, engine version `1`, duration `60000` ms. The seeded, versioned generator is independent of rendering. The first impact is at `1800` ms; the phase containing the previous impact selects the next interval (`1350/1200/1050/900` ms at the `15000/30000/50000` ms boundaries). Telegraph and commitment occur at impact minus `900` and `420` ms. The response opens at commitment (`impact - 420` ms) and closes at `impact + 180` ms. An attack is generated only if that complete window fits within the run; each next commitment must be strictly after the prior response close. No more than two identical committed lanes may be consecutive.
- **Decision (feints and random streams):** Consider attacks with impact at or after `50000` ms, select `Math.round(count * 0.25)` without replacement, and use a separate deterministic stream for selection. Committed lanes and feint preview lanes use their own named streams; feints have a different preview lane and non-feints use the committed lane as preview. The current generator uses a SplitMix32-style 32-bit PRNG and FNV-1a-style seed derivation. Bounded selection uses `%`, which has small modulo bias for bounds that do not divide `2^32`; retain this behavior for engine version 1 rather than silently changing its deterministic output. This PRNG is for reproducible simulation, not cryptographic security.
- **Observed production schedule:** 52 attacks; 10 attacks in the feint phase; `Math.round(10 * 0.25) = 3` feints. Feints: ID 42 at `50850` ms, ID 46 at `54450` ms, ID 47 at `55350` ms. First attack telegraph/commitment/impact: `900/1380/1800` ms. Last: `58050/58530/58950` ms, response close `59130` ms.
- **Consequence:** Schedule output is engine-versioned and must not be changed without explicit compatibility review; replay reconstruction depends on regenerating the exact same schedule. A golden test pins the complete version-1 production schedule using SHA-256 `8d916201540944de6adf18658b37aafac9c1507986f21ed6c25c797e8754b586`, computed from UTF-8 JSON serialization of attack-ordered tuples `[id, telegraphAtMs, commitmentAtMs, impactAtMs, previewLane, committedLane]`. The 32-bit seed space and FNV-derived streams can collide and do not provide cryptographic unpredictability. The next cadence impact after production attack 51 would be `59850` ms, with a response close at `60030` ms, so it is omitted; the actual last response closes at `59130` ms.

## D-003 — Clock and event-time ordering

- **Status:** Clock source and Core 02 event-time behavior locked; browser interruption policy remains unresolved.
- **Decision:** Run for exactly 60,000 ms after a three-second countdown. Use `performance.now()` for gameplay and relative elapsed event timestamps; use `Date.now()` for wall-clock reign metadata only. Core timestamps are safe integer milliseconds. The engine is monotonic: it rejects an `advanceTo` or input timestamp earlier than its current elapsed time. It processes an attack's no-input expiry at `responseClose + 1 ms`, so an input at the inclusive `+180 ms` deadline is still eligible. At a shared timestamp, due expiration events are processed before input attribution; repeated input calls preserve call order, and only the first accepted attempt resolves that attack. In particular, an attack whose inclusive response deadline is exactly `30000` ms remains unresolved at that instant, can still accept an input timestamped `30000`, and otherwise expires at `30001`. The checkpoint represents state through `30000` ms: deadlines that expired by that timestamp are processed first, then the checkpoint is captured before events after it; an accepted input at exactly `30000` updates the provisional checkpoint before time advances beyond it, regardless of whether `advanceTo` or `submitInput` reaches that timestamp first. At finalization, any remaining attack resolves as a miss at the run duration.
- **Consequence:** Animation frames cannot determine score or duration. Fractional timestamps are rejected by the core; converting browser timestamps to integer milliseconds belongs at the input/clock adapter. Background/sleep handling remains unresolved.

## D-004 — Scoring contract

- **Status:** Locked thresholds, values, and calculation order; implemented in Core 02.
- **Decision:** Signed error is `inputAtMs - impactAtMs`. PERFECT: absolute error ≤85 ms, 120 base points. CLEAN: >85 and ≤180 ms, 70. GUARD: correct lane, 181–420 ms early, 25. MISS: wrong lane, no response, >180 ms late, or >420 ms early, zero. PERFECT/CLEAN increment the streak before selecting its multiplier: streaks 1–2 x1, 3–5 x1.5, 6–9 x2, 10+ x3. Apply multipliers only to PERFECT/CLEAN using `Math.round(basePoints * numerator / denominator)`; GUARD is fixed at 25. GUARD/MISS reset streak. Accuracy is `(perfects + cleans + guards) / totalScheduledAttacks * 100`.
- **Consequence:** The core reports accuracy as a percentage using the full schedule as denominator; an empty schedule reports zero. The first accepted attempt, including a wrong-lane attempt, consumes its attack.

## D-005 — Input attribution and response closure

- **Status:** Locked by the product contract and Core 02 implementation.
- **Decision:** The schedule guarantees at most one actionable attack. Associate input only with the sole unresolved attack whose response window contains its timestamp, including both `-420 ms` and `+180 ms` boundaries. Ignore inputs outside a response window. The first accepted input resolves the attack; a wrong lane is a MISS and closes it. Record every accepted first attempt, including wrong lanes, but do not record ignored inputs. An unanswered attack becomes a MISS at the first integer timestamp after its inclusive close.
- **Consequence:** An input timestamp earlier than the engine's current elapsed time is rejected rather than retroactively replayed. A delayed advance processes all expired attacks chronologically; input call order at an identical timestamp determines which attempt is first.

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