# Tellbreak: Seat Duel

**Read the tell. Beat the champion. Take the seat.**

**Play it live:** [tellbreak-amber.vercel.app](https://tellbreak-amber.vercel.app)

**Demo video:** [tellbreak-demo.mp4](docs/demo/tellbreak-demo.mp4), recorded from real gameplay.

## Screenshots

| Attract screen, seat open | Countdown |
|---|---|
| ![Attract screen, seat open](docs/screenshots/01-attract-seat-open.png) | ![Countdown](docs/screenshots/02-countdown.png) |
| Gameplay, telegraph | Late run, pressure phase |
| ![Gameplay, telegraph](docs/screenshots/03-gameplay-telegraph.png) | ![Late run, pressure phase](docs/screenshots/04-late-run.png) |
| Initials entry | Results |
| ![Initials entry](docs/screenshots/05-initials.png) | ![Results](docs/screenshots/06-results.png) |
| Attract screen, champion replay | Portrait |
| ![Attract screen, champion replay](docs/screenshots/07-attract-champion-replay.png) | ![Portrait](docs/screenshots/08-portrait.png) |

Tellbreak is a 60-second, three-lane read-and-counter arcade game built for physical esports event booths. An opponent telegraphs an attack in one of three lanes. You counter it. In the final 10 seconds, the opponent starts lying: some telegraphs feint to one lane and commit to another. Read the commitment, not the preview, or you miss.

Every player faces the exact same seeded challenge. That is the whole design. The current booth champion's run is recorded as a replay, validated by re-simulating it through the game engine, and played back on the attract screen for the next challenger to study. Beat the champion's score and the seat is yours. Tie or lose, and the champion defends.

No accounts. No backend. No network calls during gameplay. One browser, one seat, one champion at a time.

Built for the Cloud9 x JetBrains Sky's the Limit Hackathon 2026, Category 3: Event Mini Game. This is an independent project with original visuals and audio. It is not affiliated with Cloud9 or Riot Games, and it uses no assets from either.

## How to play

1. Press **TAKE THE CHALLENGE**. A three-second countdown starts the run.
2. Attacks telegraph in the LEFT, CENTRE, or RIGHT lane. The attack commits 420 ms before impact and locks its lane.
3. Counter in the committed lane as close to the impact moment as you can.
4. From 50 seconds in, the pressure phase begins: attacks come faster and roughly one in four telegraphs is a feint. The preview lane lies. The commitment does not.
5. After 60 seconds, enter three initials. If your score beats the champion, you take the seat and your replay becomes the one on display.

### Controls

| Input | LEFT | CENTRE | RIGHT |
|---|---|---|---|
| Keyboard | `A` or Left Arrow | `S` or Down Arrow | `D` or Right Arrow |
| Pointer | Click the lane pad | Click the lane pad | Click the lane pad |
| Touch | Tap the lane pad | Tap the lane pad | Tap the lane pad |

The first input after an attack commits resolves that attack. A wrong-lane first press is a miss and closes the attack. There is no mashing your way out of a bad read.

### Scoring

Timing error is measured against the impact moment, in milliseconds.

| Outcome | Rule | Base points |
|---|---|---:|
| PERFECT | Within 85 ms of impact | 120 |
| CLEAN | Within 180 ms of impact | 70 |
| GUARD | Correct lane, 181 to 420 ms early | 25 |
| MISS | Wrong lane, no response, or outside the window | 0 |

PERFECT and CLEAN build your streak. GUARD and MISS reset it. The streak multiplier is x1 for streaks of 1 to 2, x1.5 for 3 to 5, x2 for 6 to 9, and x3 for 10 or more. Accuracy counts every counter that landed in the right lane inside the window, divided by the total scheduled attacks.

## The challenge is fixed, and that is the point

A booth game has a fairness problem: if every visitor gets a different random run, scores are not comparable and the champion's seat means nothing. Tellbreak solves it by making the challenge a pure function of a versioned configuration.

- Challenge ID `tellbreak-booth-2027-01`, seed `20270101`, engine version `1`, duration `60000` ms.
- The production schedule contains 52 attacks, including 10 in the final pressure phase and exactly 3 feints.
- Attack cadence tightens by phase: 1350 ms, then 1200 ms, then 1050 ms, then 900 ms in the pressure phase.
- No more than two identical committed lanes occur consecutively, and response windows never overlap, so every attack is counterable.
- The full schedule is pinned by a SHA-256 fingerprint in the test suite. If a generator change alters version 1 output, the test fails loudly instead of silently invalidating every recorded replay.

The generator uses a SplitMix32-style 32-bit PRNG with FNV-1a-style derivation of named streams, so schedule generation and feint selection draw from separate deterministic streams. This is simulation randomness, not cryptographic security, and the code says so.

## Seat Duel: replays you can trust, within honest limits

The champion is not a number in a database. The champion is a replay: the ordered list of lane inputs and their timestamps from a completed run. Nothing else is stored. No video, no mouse trail, no cached score.

When a replay is loaded, Tellbreak does not trust it. It regenerates the schedule from the challenge configuration, checks the schedule fingerprint, feeds every recorded input back through the same engine that scored the original run, and derives the score from scratch. A replay whose inputs the engine would not have accepted is rejected. A structurally valid state with an invalid incumbent replay quarantines that champion: the seat cannot change hands on bad data, and later runs cannot overwrite the evidence.

Seat rules are simple and enforced in pure functions:

- The first completed run claims an open seat.
- A higher score takes the seat. A tie defends it. The champion keeps the seat on ties, always.
- Defences, challengers faced, reign start, and last defence time are tracked for the current reign.
- A local top ten keeps score summaries. Only the current champion keeps a replay. There is no historical archive.
- Walk away at the initials screen and the run is saved as `GUE` after 30 seconds, so the kiosk never sits blocked on an empty form.

Honest limit: this is a local event leaderboard, not an anti-cheat system. localStorage can be tampered with by anyone holding the machine, and a fabricated but structurally valid replay can pass consistency checks. Validation proves a replay is internally consistent with the engine. It does not prove a human produced it. For a booth game, that trade-off is deliberate: zero infrastructure, zero accounts, and a seat that works offline in a convention hall.

## Architecture

The codebase is split so that gameplay truth never depends on rendering.

```text
React screens / application controller
        | commands and view state
        v
Pure TypeScript core <---- deterministic inputs / elapsed time
        |                         ^
        | results                 | same generated schedule
        v                         |
Validated persistence adapter   Three.js renderer / Canvas fallback / input adapters
```

- `src/core` is pure TypeScript with no React, DOM, Canvas, or storage imports. It owns the seeded schedule generator, scoring, the event-time run engine, replay recording and reconstruction, and champion seat transitions. Given the same challenge and the same inputs, it produces the same result on any machine.
- `src/game/controller.ts` is the application boundary. It creates runs, converts input timestamps to elapsed run time, finalizes results, and submits exactly one seat transition per completed run. If persistence fails, the player sees `RUN COMPLETE`, never a fake seat outcome.
- `src/game/ArenaScene.tsx` renders an original three.js arena: a sentinel that winds up, commits, and fakes; illuminated lanes; shatter particles on counters; miss cracks; a camera that pushes in during the pressure phase and punches on streak milestones. Rendering is presentation only. `requestAnimationFrame` never advances gameplay or scoring.
- `src/game/GameCanvas.tsx` is a Canvas 2D fallback with the same gameplay and attract playback, used automatically when WebGL cannot initialize. A booth machine with broken graphics drivers still runs the game.
- `src/game/replayPlayback.ts` drives the attract screen. It validates the champion replay and feeds the original inputs through the engine in real time, so spectators watch the actual run that took the seat. With no verified champion, it plays a deterministic perfect-counter demo instead.
- `src/game/audio.ts` synthesizes short Web Audio cues after the start gesture. No audio files, no licensing questions, and silence if Web Audio is unavailable or blocked.
- `src/persistence` validates everything it reads. Malformed stored data is reported, never silently replaced with an empty seat. Writes are single-envelope and size-bounded.

Timing discipline matters more than frame rate here. Gameplay uses `performance.now()` relative to run start. Inputs carry their original event timestamps, converted once at the adapter boundary. A delayed frame resolves all due events in timestamp order; the engine never infers elapsed time from frame counts. If the page is hidden, closed, or stalls for more than two seconds mid-run, the run is abandoned and the seat is untouched. A champion should never lose the seat to a browser hiccup, and a challenger should never win it that way either.

## Built with

- **WebStorm** as the primary IDE: editing, TypeScript inspections, Git, and test runs.
- **JetBrains Air** for orchestrating agent sessions in isolated worktrees, with mobile monitoring of progress and cost.
- **Junie** for bounded implementation and review tasks inside those sessions. Every session is recorded in [`AI_SHOWCASE.md`](./AI_SHOWCASE.md) with the actual prompts, files changed, verification run, and limitations. No productivity numbers are claimed anywhere in that file.
- **TypeScript** in strict mode, **React 19**, and **Vite** for the application shell.
- **Three.js** for the WebGL arena, with a hand-written **Canvas 2D** fallback renderer.
- **Web Audio API** for synthesized sound cues.
- **Vitest** for unit and simulation tests, **Playwright** for browser tests.
- **localStorage** for the seat, champion replay, and top ten. No backend, no database, no accounts.

The `.idea` and `.junie` directories are committed as evidence of the JetBrains workflow, with credentials and private paths removed.

## Run it locally

Requirements: Node.js 20.19+ or 22.12+ and npm.

```bash
npm install
npm run dev
```

Open the local URL Vite prints, usually `http://127.0.0.1:5173/`.

Production build and preview:

```bash
npm run build
npm run preview
```

## Verify it

```bash
npm run lint
npm test
npm run test:e2e
npm run build
```

What the suites cover:

- Deterministic schedule generation, including fairness invariants across 1,000 seeds and the pinned production schedule fingerprint.
- Scoring boundaries at exactly 85, 180, and 420 ms, streak multipliers, and accuracy.
- Engine event ordering, no-input expiry, checkpoint capture at 30 seconds, and immutable run summaries.
- Replay recording, reconstruction, and rejection of malformed, unordered, duplicate, or engine-inconsistent events.
- Seat transitions: claim, takeover, defence on tie, quarantine of invalid incumbents, and top-ten ranking.
- Persistence validation, malformed-data handling, and the `GUE` initials fallback.
- Browser flows in Playwright: a full 60-second run with keyboard, pointer, and touch input; seat claim and champion reload; portrait viewport layout; page-hide abandonment; and the Canvas fallback when WebGL is forced to fail.

The engineering method behind these gates is documented in [`METHODOLOGY.md`](./METHODOLOGY.md). Product rules live in [`docs/PRODUCT_SPEC.md`](./docs/PRODUCT_SPEC.md), boundaries in [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), and decisions with their reasoning in [`docs/DECISIONS.md`](./docs/DECISIONS.md).

## Project structure

```text
src/
  core/         Pure deterministic game rules: schedule, scoring, engine, replay, seat
  game/         Controller, input adapters, three.js arena, Canvas fallback, audio
  persistence/  Validated localStorage adapter for the seat envelope
  tests/        Vitest unit and simulation suites
e2e/            Playwright browser flows
docs/           Product spec, architecture, decisions, glossary, test plan, workplan
.junie/         Junie guidelines that constrain agent work in this repo
AI_SHOWCASE.md  Session-by-session record of the JetBrains Air and Junie workflow
METHODOLOGY.md Engineering method and verification gates
```

## Design decisions worth arguing about

**Determinism over variety.** Most arcade games randomize every run. A booth championship cannot. One fixed challenge makes every score comparable, every replay verifiable, and every defeat legible: you lost to the same attacks the champion faced. The cost is that a determined player can memorize the schedule. At a booth, with a queue behind them, that is a feature. Memorization is what taking the seat is supposed to look like.

**Replays over scores.** Storing inputs instead of results means the displayed champion run is the real run, re-derived through the engine every time it plays. It also keeps persistence tiny: one champion replay is a few kilobytes of timestamps.

**Pure core, replaceable renderer.** The game rules have no idea whether they are being drawn by WebGL, Canvas, or a test. That is why the Canvas fallback is a renderer swap instead of a second game, and why 1,000-seed fairness simulation runs in milliseconds without a browser.

**No backend, on purpose.** A cloud leaderboard would add accounts, moderation, network failure modes, and a reason for the game to break in a hall with bad Wi-Fi. The seat is a physical object at a physical booth. The software matches that.

**Abandon, do not pause.** Hiding the tab mid-run abandons the run. Pausing would let a player study a feint. For a 60-second game, restart is cheaper than fairness bugs.

## Known limitations

- The leaderboard and seat are local to one browser profile on one machine. Clearing site data clears the seat.
- Replay validation is consistency checking, not anti-cheat. See the Seat Duel section above.
- In-run ghost comparison, achievements, and service-worker offline caching are designed in the product spec but not yet implemented. The attract-screen champion replay is implemented; the live ghost pace bar during a run is not.
- The production JavaScript bundle is about 839 kB before gzip, mostly three.js. It loads once and gameplay makes no further network calls, but code-splitting the renderer is future work.
- Audio cues are synthesized and functional. They have not been tuned on physical booth hardware or speakers.

## Roadmap

- Live ghost pace during runs: exact ahead/behind delta against the champion replay, with lane pulses at the champion's input moments.
- Achievements: Feint Breaker, Perfect 10, Photo Finish, and Comeback, computed per run.
- Service worker so the booth machine runs fully offline after first load.
- Operator controls for event rounds and seat reset between tournament brackets.
- QR share card for results, so a challenger leaves with proof of the run.

## License

MIT. See [LICENSE](./LICENSE).

---

Read the tell. Survive the feint. Beat the champion. Take the seat.
