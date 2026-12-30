# Parallel work protocol

## Before dispatch

- Write `docs/plans/<wave>.md`. Record the roster, dependency order, base SHA and owner of each shared file, including registries, manifests, hash pin tests and renderer hooks.
- Give each concurrent editor an isolated worktree and disjoint owned paths. Route shared-file changes through the named owner.

## Brief template

- Role, outcome, branch and exact base SHA.
- Plan section, [decision IDs](decisions.md), owned paths and read-only paths.
- Registry additions to hand to the integrator and predecessor SHAs or assets to consume.
- Acceptance commands and expected results. Assign `PLAYWRIGHT_PORT` and a capture port when needed.
- On retry, include the prior task, last good SHA, verified outputs and remaining work.

## Handoff in the task report

- Status, base and head SHAs, and changed paths.
- Registry, manifest and freeze deltas.
- Exact commands and results by SHA, including skipped checks and reasons.
- Open finding IDs and a resume command if unfinished.

## Before merge

- Check each contributor's head SHA and changed paths against the plan.
- Merge inputs in dependency order. The integrator applies registry changes, regenerates derived assets and runs approved freezes once on the integrated SHA.
- After a sim re-freeze, update the `SIM_SCHEMA_VERSION`, `REPLAY_FORMAT_VERSION` and `CONTENT_HASH` literals in `ARCHITECTURE.md`, `CORE_DESIGN.md` and `docs/verification.md` in the same commit. `G-doc-pins` in `tests/sim/v07Freeze.test.ts` checks all three in Pages CI, and `pnpm freeze:sim -- --write` does not edit them.
- Run `pnpm verify:v1` on the exact integrated SHA (and any owning Playwright spec for player-visible changes) before pushing `main`; GitHub CI only runs `v07Freeze` + `pnpm build` and does not run full Vitest or Playwright. If any follow-up fix lands after `verify:v1`, re-run the required gate on the new `HEAD` before pushing. Record the integration SHA, conflicts and their resolutions in the plan.

## Reviews

- Give reviewers the base and head SHAs and recorded gate results by SHA.
- Rechecks cite finding IDs and the old and new head SHAs. Repeat the full suite only when the change or prior result warrants it.

## After landing

- **Archive the plan (mandatory).** Record the integration SHA and any superseding decisions in the [archive index](archive/plans/README.md), then run `git mv docs/plans/<wave>.md docs/archive/plans/` and fix links to and from the moved file. Do not close the wave while its plan is still in `docs/plans/`.
- Clean up only once the task is settled, the tip is reachable from `main`, status is clean and ignored files have been inspected.
- Run `git worktree remove <path>` without `--force`, then delete the merged branch with `git branch -d <branch>`.
