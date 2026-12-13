# Tellbreak Glossary

Use these domain terms consistently in code, tests, and product copy.

- **Attack** — a scheduled opponent action.
- **Telegraph** — the initial visible indication of an incoming attack.
- **Commitment** — the point when the attack's actual destination is locked.
- **Feint** — an attack whose preview lane differs from its committed lane.
- **Impact** — the expected timing of the counter.
- **Counter** — the player's lane input.
- **Ghost** — the recorded champion performance played back asynchronously.
- **Seat** — the current champion status.
- **Reign** — the period during which one player holds the seat.
- **Defence** — a completed challenge the current champion survives.
- **Challenge** — one complete 60-second run under a named configuration.
- **Replay** — deterministic reconstruction of recorded gameplay inputs against the same challenge and scoring rules.
- **Run** — one player's active or completed session.

An **input attempt** is the player's first gameplay-relevant lane input assigned to an attack. Record wrong-lane attempts as well as successful counters; an **unanswered attack** has no recorded attempt and is resolved from the schedule. Do not use “ghost” to mean a live opponent or “replay” to mean an unverified cached score.