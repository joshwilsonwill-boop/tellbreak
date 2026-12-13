# Tellbreak Project Guidelines

- Preserve the existing Vite/React/TypeScript scaffold and follow the locked requirements in `docs/PRODUCT_SPEC.md`.
- Work only on the bounded issue requested; do not implement gameplay as part of foundation changes or pull V1.1 features into V1.
- Keep `src/core` pure TypeScript when it is introduced: no React, DOM, Canvas, localStorage, or render-driven randomness. Keep UI and storage effects at the edges.
- Use strict TypeScript; avoid `any`, unsafe assertions, hidden state mutation, and weakening compiler or test settings to force a pass.
- For meaningful behavior, write a focused failing test first, implement the smallest fix, then refactor with tests green. Verify actual output; never claim checks that were not run.
- Before edits, inspect Git status and preserve existing changes. Do not reset, clean, overwrite, merge, or push without explicit approval.
- Record consequential product/architecture decisions in `docs/DECISIONS.md`; distinguish locked requirements, working assumptions, and unresolved questions. Ask Joshua about unresolved product choices instead of inventing behavior.
- Preserve the version-1 challenge schedule contract and production golden fingerprint in `docs/PRODUCT_SPEC.md` and `docs/DECISIONS.md`; generator changes that alter seeded output require explicit engine-version compatibility review because replay reconstruction uses the schedule. The seeded PRNG is for deterministic simulation, not security.
- Keep `AI_SHOWCASE.md` factual: actual prompts or work, changed files, executed checks, human review, and measurable outcomes only.