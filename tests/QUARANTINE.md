# Test Quarantine Ledger — `G-quarantine`

Title-keyed ledger for every quarantined test under `tests/`. Enforced by `tests/sim/v07Freeze.test.ts`:

- Every `.skip(` / `.todo(` / `.fixme(` / `skipIf(` / `it.fails(` call site in `tests/**` MUST appear below by **exact test title** (the first string literal passed to the call).
- The ONLY exemption is the Playwright browser-project filter `test.skip(browserName !== 'chromium', ...)` (and its `firefox` twin once Wave 5C adds it).
- `.only(` MUST be `0` everywhere.
- Stale rows fail the gate: every title below must still match a live quarantined call site.

Clear the ledger to `0` rows at Golden Re-Freeze #1 (Wave 3.3) and keep it at `0` for every later phase.

## Ledger

| Status | Test title (exact) | File | Kind | Quarantined by | Un-quarantine wave | Reason |
|---|---|---|---|---|---|---|
| QUARANTINED | `v0.7 BASE_CONTENT hashes every sim-imported content table including flightPaths and threatRanks` | `tests/content/contentHashCoverage.test.ts` | `it.skip` | Phase 0 Seat 0A (`v07/p0a-oracles`) | Wave 3.2B — after Wave 3.0 (`v07/p30-content-contracts`) expands `BASE_CONTENT` | On `v07-base`, `BASE_CONTENT` in `src/content/registry.ts` binds only the 13 v0.6 tables, yet `src/sim/**` imports `flightPaths` (`resolveFlightPath`) and `threatRanks` (`getThreatRankDef`) at runtime — neither is hashed. Wave 3.0 adds both (plus the 7 new v0.7 tables) to `BASE_CONTENT`; Wave 3.2B then un-skips this test and turns `contentHashCoverage` green. The non-skipped sibling `HEAD gap ledger` in the same file pins the exact v07-base gap (`['flightPaths', 'threatRanks']`) and flips to `[]` in the same wave. |

## Pre-existing non-browser skips on `v07-base`

None. Every other `.skip(` call site in `tests/` is the exempt Playwright browser-project filter
`test.skip(browserName !== 'chromium', ...)` in `tests/e2e/*.spec.ts`; there are no `.todo(`, `.fixme(`, `skipIf(`, `it.fails(` or `.only(` call sites.
