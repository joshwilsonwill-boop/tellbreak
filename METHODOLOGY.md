# Engineering Methodology

## Requirements and domain

Treat the locked product specification as the source of truth. Before substantial work, inspect relevant code, identify domain terms and edge cases, state assumptions, and ask Joshua when product behavior is unresolved. Keep names aligned with `docs/GLOSSARY.md`; do not turn unapproved recommendations into product rules.

## Design and implementation

Prefer cohesive modules with small interfaces. Keep deterministic game rules outside React and side effects at system boundaries. Use explicit dependencies and discriminated unions where useful, preserve existing project conventions, and avoid unnecessary dependencies or architecture. Implement one bounded milestone at a time.

## Test-first and verification

At meaningful seams: write a failing focused test, implement the smallest behavior that passes, and refactor without changing behavior. Cover boundaries and negative cases, not just happy paths. Run strict TypeScript/build, lint, relevant Vitest tests, and actual browser checks for UI work. Use deterministic simulation for seeded schedules. Inspect command results and report failures honestly; a build, test suite, or screenshot alone does not establish a playable feature.

## Review and repository safety

Review changes against both the product contract and engineering quality: behavior/edge cases, module boundaries, type accuracy, side effects, error handling, test quality, and unnecessary complexity. Inspect Git status before changes; preserve user work; avoid destructive Git operations. Use worktrees only when explicitly part of an approved task, and do not merge or push without approval.

## Evidence and memory

Update the glossary, architecture, test plan, decision log, and workplan when their contents materially change. Keep `AI_SHOWCASE.md` limited to verifiable session evidence; never invent metrics, prompts, outcomes, or human review.