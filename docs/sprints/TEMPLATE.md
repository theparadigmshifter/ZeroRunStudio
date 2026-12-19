# Sprint XX — <Short Imperative Title>

- **Status:** Planned | In Progress | Done
- **Branch:** `sprint/XX-short-slug`
- **Model Tier Guidance:** `flash` for mechanical/test work · `pro` for architecture/FFmpeg/async concurrency

## 1. Objective
<1–2 sentences describing the concrete outcome and why it matters.>

## 2. Allowed Touchlist (Token-Lean Boundary)
- `<path/to/file-or-dir>`
- `<path/to/test-file>`

## 3. Explicit Non-Goals
- Do not modify unrelated files outside the touchlist.
- Do not introduce paid cloud infrastructure or recurring subscriptions.

## 4. Acceptance Criteria
- [ ] <Specific verifiable behavior #1>
- [ ] <Specific verifiable behavior #2>
- [ ] Deterministic unit/integration tests added and passing.
- [ ] `npm run verify` passes cleanly (`typecheck` + `eslint` + `vitest` + `vite build`).

## 5. Verification Commands
```bash
npm run verify
```
