# Tellbreak: Seat Duel — Product Specification

## Product

Tellbreak: Seat Duel is a 60-second, three-lane read-and-counter arcade game for physical esports event booths. Its tagline is “Read the tell. Beat the champion.” Players read an opponent's attack, choose LEFT, CENTRE, or RIGHT, and compete against a deterministic replay of the current booth champion. This is an independent hackathon project and must use original visuals and audio; it must not imply official affiliation or use unlicensed Cloud9 or Riot assets.

The player should understand the game quickly, spectators should understand the score, and the kiosk should support repeated unsupervised visits.

## Locked challenge and run rules

- A run lasts exactly `60000` milliseconds and begins with a three-second countdown.
- The initial challenge is ID `tellbreak-booth-2027-01`, seed `20270101`, engine version `1`, duration `60000` ms.
- The seed and engine version determine the same attack schedule for every participant, independently of React state, rendering, and animation timing.
- Attack intervals by elapsed phase: 0–15 seconds `1350` ms; 15–30 seconds `1200` ms; 30–50 seconds `1050` ms; 50–60 seconds `900` ms.
- Version 1 uses the phase containing the previous impact to choose the next interval. The first impact is at `1800` ms. Telegraph is at impact minus `900` ms; commitment is at impact minus `420` ms.
- The response window opens at commitment (`420` ms before impact) and closes `180` ms after impact. Include an attack only when its full response window closes by the run duration; the next commitment must be strictly later than the previous response close. No more than two identical committed lanes may occur consecutively.
- Feints occur only for attacks with impacts at or after `50000` ms. Select exactly `Math.round(finalPhaseAttackCount * 0.25)` attacks without replacement using a separate deterministic random stream. A feint's preview lane differs from its committed lane; non-feint lanes match, and commitment locks the destination.
- An attack schedule must not create overlapping actionable windows or impossible counters. Any conflict with the cadence is a product decision, not a reason to silently alter the locked rules.
- Use `performance.now()` for gameplay timing and elapsed timestamps relative to run start. Use `Date.now()` only for wall-clock metadata such as reign start time.

The current engine version 1 implementation uses a SplitMix32-style 32-bit generator and FNV-1a-style derivation of named streams for deterministic simulation; this is not cryptographic security. Preserve its seeded output: generator or PRNG changes require explicit engine-version compatibility review because recorded replays depend on regenerating the same attacks. The production challenge generates 52 attacks, including 10 final-phase attacks and 3 feints. Its feints are attack 42 at `50850` ms, attack 46 at `54450` ms, and attack 47 at `55350` ms. The first attack has telegraph/commitment/impact timestamps `900/1380/1800` ms; the last has `58050/58530/58950` ms and closes its response window at `59130` ms. The next cadence impact would be `59850` ms and close at `60030` ms, so it is excluded because its complete response window would exceed the run. The complete production schedule is pinned by a test fingerprint: SHA-256 `8d916201540944de6adf18658b37aafac9c1507986f21ed6c25c797e8754b586` over UTF-8 `JSON.stringify` output of attack-ordered tuples `[id, telegraphAtMs, commitmentAtMs, impactAtMs, previewLane, committedLane]`.

## Controls and scoring

Mouse is the primary booth interaction; mouse, keyboard, and touch all invoke the same lane input. Keyboard mappings are A / Left Arrow for LEFT, S / Down Arrow for CENTRE, and D / Right Arrow for RIGHT.

`timingErrorMs = inputAtMs - impactAtMs`.

| Outcome | Rule | Base points |
|---|---|---:|
| PERFECT | Absolute timing error at most 85 ms | 120 |
| CLEAN | Absolute timing error greater than 85 ms and at most 180 ms | 70 |
| GUARD | Correct lane, 181–420 ms early | 25 |
| MISS | Wrong lane, no response, more than 180 ms late, or more than 420 ms early | 0 |

Multipliers are streak 1–2: x1; 3–5: x1.5; 6–9: x2; 10+: x3. Integer rounding must be deterministic. PERFECT and CLEAN increase the streak; GUARD and MISS reset it. Accuracy is `(perfects + cleans + guards) / totalScheduledAttacks * 100`.

The first actionable input after commitment resolves that attack. A wrong-lane first attempt is a MISS and closes the attack; later presses cannot score against it. An unanswered attack becomes a MISS when its response window closes.

## Seat Duel, replay, and progression

The ghost is an asynchronous replay, not live multiplayer. Reconstruct it with the same challenge ID, seed, engine version, generated schedule, recorded first input attempts (including wrong lanes), and scoring rules. Unanswered attacks are derived from the schedule. Recalculate replay score; never trust a cached score. Advance events at their relative timestamps, pulse the corresponding lane, display the current ghost score, and do not reveal future actions. Player and ghost scores advance independently. Show `AHEAD +420`, `BEHIND 230`, or `EVEN`, with the exact difference visible.

The first completed run claims an open seat. A challenger with a higher score takes the seat; a tie or loss means the champion defends, and a tie preserves the champion. An invalid or incompatible replay produces `RUN COMPLETE` and must not mutate the champion.

Track champion defences, completed local challenges faced, reign start time, last defence time, and the current replay. These are counts of completed local runs, not verified unique people. A new champion starts a reign with zero defences and challengers faced. Keep the top ten score summaries and one current champion replay; do not archive historical replays.

Achievements: `FEINT BREAKER` (at least one PERFECT or CLEAN counter against a feint); `PERFECT 10` (at least ten PERFECT counters); `PHOTO FINISH` (final margin under 200 points against the champion); `COMEBACK` (behind at the 30-second checkpoint and ahead at the end).

Use exactly three alphanumeric initials. If initials are abandoned, use `GUE` after 30 seconds. A one-tap rematch is required.

## Screens and kiosk requirements

- Attract screen: `SEAT OPEN` or `SEAT OCCUPIED`, champion initials and score, defences, challengers faced, reign start time, challenge button, and local top-ten ticker.
- Gameplay: timer, player and ghost scores, exact score difference, streak, three lane pads, attack telegraph and commitment, pressure-phase indication, and champion lane pulses.
- Results: one of `SEAT CLAIMED`, `SEAT TAKEN`, `SEAT DEFENDED`, or `RUN COMPLETE`; final score and margin; accuracy; PERFECT, CLEAN, GUARD, and MISS counts; best streak; leaderboard rank; achievements; initials entry; and rematch.
- Support automatic kiosk reset. Active runs are abandoned if the page is hidden/closed or the visible gameplay polling gap exceeds two seconds; abandoned runs do not affect the seat. The exact automatic reset delay after results remains unresolved.

## Technology, scope, and delivery

Use Vite, React, strict TypeScript, three.js/WebGL for the original 3D arena, Vitest, Playwright, Web Audio API, localStorage, and a service worker once the core experience is stable. Keep a Canvas 2D fallback for devices where WebGL cannot initialize. Rendering is presentation-only: the event-time core remains pure TypeScript and independent of WebGL, Canvas, React, and animation timing. Keep gameplay offline and avoid external gameplay APIs or runtime AI calls.

V1 comprises the complete playable game, deterministic challenge, feints, scoring and combo, Seat Duel replay, ghost comparison, champion progression, achievements, local top ten, initials, attract/results and kiosk flows, original sound/visuals, offline support, automated tests, public demo, and public repository. Explicit V1 exclusions include Next.js, backend/database/authentication, multiplayer networking, cloud leaderboards, GRID data, third-party game assets, React Native, Remotion, and FFmpeg. QR sharing, operator-controlled rounds, seat reset controls, and historical reign archive are V1.1 only and must not be pulled forward.

Replay must meet its acceptance criteria by December 27, 2026; otherwise remove replay and ship standalone Tellbreak. Target submission is January 9, 2027; deadline is January 12, 2027 at 20:00 WAT.

Implementation-specific decisions and open questions are recorded in `DECISIONS.md`.