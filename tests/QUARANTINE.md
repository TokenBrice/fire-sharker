# Test Quarantine Ledger — `G-quarantine`

Title-keyed ledger for every quarantined test under `tests/`. Enforced by `tests/sim/v07Freeze.test.ts`:

- Every `.skip(` / `.todo(` / `.fixme(` / `skipIf(` / `it.fails(` call site in `tests/**` MUST appear below by **exact test title** (the first string literal passed to the call).
- The ONLY exemption is the Playwright browser-project filter `test.skip(browserName !== 'chromium', ...)` (and its `firefox` twin once Wave 5C adds it).
- `.only(` MUST be `0` everywhere.
- Stale rows fail the gate: every title below must still match a live quarantined call site.

Golden Re-Freeze #1 (Wave 3.3, `v07/p3h-contract`) cleared the ledger to `0` rows; it MUST stay at `0` for every later phase.

## Ledger

| Status | Test title (exact) | File | Kind | Quarantined by | Un-quarantine wave | Reason |
|---|---|---|---|---|---|---|

## Non-browser skips

None. Every `.skip(` call site in `tests/` is the exempt Playwright browser-project filter
`test.skip(browserName !== 'chromium', ...)` in `tests/e2e/*.spec.ts`; there are no `.todo(`, `.fixme(`, `skipIf(`, `it.fails(` or `.only(` call sites.
