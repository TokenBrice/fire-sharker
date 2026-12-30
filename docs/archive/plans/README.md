# Archived implementation plans

These plans are historical execution records. Current gameplay intent lives in the [core design](../../../CORE_DESIGN.md), technical contracts in the [architecture](../../../ARCHITECTURE.md), and owner decisions in the [decision ledger](../../decisions.md).

| First added | Plan | Scope |
| --- | --- | --- |
| 2026-12-05 | [v0.1](IMPLEMENTATION_PLAN_V0.1.md) | Establish the solo combat slice, then add the Squadron Hangar and local 2P. |
| 2026-12-05 | [v0.2](IMPLEMENTATION_PLAN_V0.2.md) | Overhaul the Flight Deck, weapon feel, power-up pacing and combat feedback. |
| 2026-12-06 | [v0.3](IMPLEMENTATION_PLAN_V0.3.md) | Introduce the 2× living diorama, altitude layers, reactive destruction and lighting. |
| 2026-12-06 | [v1.0](IMPLEMENTATION_PLAN_V1.0.md) | Complete Core Sectors 2–6, expand progression and audio, and prepare desktop packaging. |
| 2026-12-06 | [v0.4](IMPLEMENTATION_PLAN_V0.4.md) | Expand the arsenal, add in-run buildcraft and rebuild Core bosses, pacing and Hangar. |
| 2026-12-07 | [v0.5](IMPLEMENTATION_PLAN_V0.5.md) | Replace the rail weapon with the Flamer and accelerate the weapon power curve. |
| 2026-12-07 | [v0.6](IMPLEMENTATION_PLAN_V0.6.md) | Separate dodge from weapon fire, tighten bomb economy and add the Classic campaign. |
| 2026-12-08 | [v0.7](IMPLEMENTATION_PLAN_V0.7.md) | Remove the Hangar and introduce weapon-bound aircraft, Overhauls and System Modules. |
| 2026-12-08 | [v0.8](IMPLEMENTATION_PLAN_V0.8.md) | Establish committed 1× stage and sprite art, overhaul presentation and re-freeze sim contracts. |

## Landed waves and reviews

The current campaigns span **20 stages / 19 end bosses**. Core has ten end bosses. Classic C1 has a mini-boss only, followed by nine end bosses in C2–C10. The [visual audit](../visual-audit-2026-12-24.md) covers both campaigns.

Plans appear by first publication. The SHA identifies the integration or closing commit. For a review, it identifies the work that used the findings. Historical measurements and proposals may differ from the [current contracts](../../../ARCHITECTURE.md#canonical-contract-pins).

| First added | Plan | Landed | Outcome and later changes |
|---|---|---|---|
| 2026-12-10 | [Refit v2](refit-v2.md) | `fe4e2c10` | Introduced Module and Overhaul choices (D-067–074). Later card revisions and roster changes supersede the original catalog. |
| 2026-12-10 | [Refit v2 Wave 2 contract](refit-v2-w2-contract.md) | `5b92e899` | Integrated five weapon handlers. The [live interfaces](../../../src/sim/systems/weapons/behavior.ts) replace the handoff. |
| 2026-12-10 | [Overhauls v3](overhauls-v3.md) | `cd3416a4` | Defined conditional bonuses and card text limits. D-077 replaced the D-076 damage floor. |
| 2026-12-11 | [Overhauls v4](overhauls-v4.md) | `0e414330` | Removed lock-in and raised the boss floor. D-097 and D-098 later changed the roster and flak weapon. |
| 2026-12-11 | [Balance v5](balance-v5.md) | `3559a3ec` | Set Threat 0 HP, plane parity and live sweep gates (D-078). The six-plane roster supersedes the original measurements. |
| 2026-12-12 | [Flight review](flight-review.md) | `8be85e8f` | Informed flight refinement. The review records the earlier five-plane baseline. |
| 2026-12-12 | [Refinement](refinement.md) | `8be85e8f` | Integrated input, presentation, parity and probe changes. |
| 2026-12-12 | [Audiovisual review](audiovisual-review.md) | `ec231b93` | Informed the arena, sound and readability work below. |
| 2026-12-12 | [Audiovisual implementation](audiovisual-implementation.md) | `ec231b93` | Integrated nine Classic arenas, terrain contrast and fallback audio. Recorded checks at `f7f7ff59`. |
| 2026-12-12 | [Slim](slim.md) | `46919da5` | Added full-height portrait flight and floating controls. |
| 2026-12-13 | [Ten-sector Core](core-campaign-10.md) | `847f8b28` | Added S7–S10. Core V2, Schedule B and later crate rules supersede the original design. |
| 2026-12-13 | [Core polish](core-campaign-10-polish.md) | `efa32cdf` | Integrated boss, terrain and score changes before Core V2. |
| 2026-12-13 | [Core V2](core-v2-ambitious-overhaul.md) | `4b1cf450` | Rebuilt bosses, pacing and stage mechanics (D-079–084). Follow-up UI and E2E work landed at `bbd0a501`. |
| 2026-12-17 | [PixelLab visual upgrade](pixellab-visual-upgrade.md) | `38d144fb` | Completed three art waves for stages, bosses, landmarks and presentation. |
| 2026-12-17 | [PixelLab P10 probe](pixellab-p10-probe-verdict.md) | `83e310d0` | Rejected generated directional units. See [art provenance](../../architecture/art-pipelines.md#provenance-and-release-review). |
| 2026-12-18 | [Post-PixelLab stabilization](post-pixellab-stabilization.md) | `fd985bcd` | Landed Schedule B, combat fixes and visual cleanup (D-085–091). |
| 2026-12-19 | [Plane parity and pierce](plane-parity-and-pierce.md) | `4bec183e` | Revised chassis and Overhauls and added Sabot Core as Module 19. |
| 2026-12-19 | [Modules 20–23](modules-20-to-23.md) | `f63a1100` | Expanded the Module pool under schema 9, since replaced by 10. |
| 2026-12-19 | [Prerelease hardening](prerelease-hardening.md) | `53029483` | Integrated three phases of combat, presentation, persistence and release checks. |
| 2026-12-24 | [Spawn separation and visual audit](spawn-separation-and-visual-audit.md) | `1ee7193f` | Adjusted spawn lead-ins and Zeppelin lanes. The audit counts 19 end bosses plus the C1 mini-boss. |
| 2026-12-24 | [Roster v2](roster-v2-pods-chakram.md) | `71893ad7` | Introduced Wing-Pods and Cobalt Glaive (D-097). Later playtests revised returns and Tempo. |
| 2026-12-24 | [Visual polish](visual-polish-waves.md) | `fc0eef77` | Closed the audit through waves G0–G4. |
| 2026-12-24 | [Iron Bastion revamp](bulwark-iron-bastion-revamp.md) | `57a13459` | Merged the flak revamp (`e168d846`). The next playtest amended D-098 the same day. |
| 2026-12-24 | [Bastion, Chakram and Stasis playtest](playtest-v2-bastion-chakram-stasis.md) | `8c1d4bf8` | Updated D-097–099. `2a8b1fb5` reverted the §3 off-axis rebound to a committed return. |
| 2026-12-25 | [Signature liveries](plane-signature-liveries.md) | `a731ec86` | Added signature P1 and high-contrast P2 schemes (D-100). |
| 2026-12-25 | [v0.9.0 polish and hardening](vnext-polish-hardening.md) | `6802f82e` | Cut v0.9.0 (D-101–105), with follow-up fixes and documentation through `d50e4733`. |

## Unverified release checks

These records do not establish that the following checks passed. Keep the evidence separate from the implementation SHAs.

* **Desktop and relay.** The [v0.9.0 sign-off plan](vnext-polish-hardening.md) calls for Rust tests and a packaged Tauri launch with Pixi 8.23 under strict CSP without `unsafe-eval`. Confirm the Cloudflare Worker relay deployment and a live two-device online co-op flight with KX-6 Cobalt Glaive.
* **Visual and release approval.** Confirm fresh Core, Classic, six-plane and co-op snow captures without forced invulnerability, UI sign-off and unanimous approval from the three release reviewers on the tagged commit.
* **Physical devices.** The [flight review](flight-review.md), [refinement](refinement.md) and [audiovisual implementation](audiovisual-implementation.md) leave phone, controller and speaker checks open. Chromium emulation cannot establish thumb comfort, thermal behaviour, Safari performance, sound quality or output latency. The flight review also skipped the 48-seed campaign sweep and `verify:v1`.
