# Architecture

## Current state

The repository is the preserved Vite, React, and TypeScript starter scaffold with strict TypeScript and a Vitest smoke-test foundation. Gameplay, persistence, Canvas rendering, and service-worker behavior are not implemented by this foundation task.

## Intended boundaries

```text
React screens / application controller
        | commands and view state
        v
Pure TypeScript core <---- deterministic inputs / elapsed time
        |                         ^
        | results                 | same generated schedule
        v                         |
Validated persistence adapter   Canvas renderer / input adapters
```

- `src/core`: challenge PRNG and schedule, attack/run model, scoring, replay reconstruction, achievements, and seat transitions. Pure TypeScript only: no React, DOM, Canvas, localStorage, or rendering-time randomness.
- Application controller: owns countdown/run/results/initials lifecycle, injects a monotonic clock, advances the core chronologically, and publishes view state. React renders state and dispatches commands; it does not define gameplay rules.
- Canvas and input adapters: draw the current state and convert mouse, keyboard, and touch events to lane attempts. Rendering cadence never determines scoring or attack generation.
- Persistence adapter: parses and validates a versioned local state, stores the top ten summaries and one current replay, and applies a completed seat transition once. UI components do not manipulate storage directly.
- Browser edges: Web Audio, service worker, DOM input, and localStorage stay outside the core. Gameplay makes no external network calls.

These are intended boundaries, not claims about existing code. Build the smallest cohesive modules needed as each bounded milestone is approved; do not create an abstraction for its own sake.

## Domain and lifecycle

Use shared terms from `GLOSSARY.md`. The lifecycle is attract → three-second countdown → active 60-second run → results → initials (with `GUE` fallback after a still-unspecified timeout) → attract. A rematch starts a new challenge run. An abandoned active run does not count as a completed challenge or mutate the seat.

The schedule is a pure, versioned function of challenge ID/seed/engine version. Gameplay captures `performance.now()` at run start and converts inputs to elapsed time. Advance all due events in timestamp order even after a delayed animation frame; never infer elapsed game time from frame count. `Date.now()` is reserved for reign and other wall-clock metadata.

Replay uses the same schedule and scoring engine as a live run. Store each attack's first gameplay-relevant attempt, including a wrong-lane attempt; derive unanswered misses from the schedule. Recompute the score and validate compatibility before using a replay as the champion opponent. Do not expose events before their recorded timestamps.

Seat resolution should be a pure decision at the domain boundary. Persistence then records the accepted completed run and consumed run identity together. The supported kiosk operation assumes one active kiosk tab; localStorage is not secure against tampering and has no transactional cross-tab compare-and-swap.

## Error handling and verification boundaries

Treat localStorage data and replay payloads as untrusted input. Validate shape, version, challenge identity, timestamps, lanes, ordering, attack association, and score consistency before use. An invalid/incompatible champion replay must leave the champion unchanged and show `RUN COMPLETE`; whether that challenger summary enters the leaderboard remains unresolved.

Keep deterministic core tests separate from browser interaction tests. See `TEST_PLAN.md` for evidence gates. Add architecture lint restrictions only when they enforce a real boundary in the growing codebase.