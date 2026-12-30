# Fire Sharker audiovisual review

Review the production build on `balance-v5` at `871b94df499eb3799ef7e2b333938bea4364c2e9`. The goal is to identify the next visual and audio changes with perceptible benefits during normal play. No changes to gameplay, input, balance, publishing or production code in this review.

Five independent read-only reviews share that base. The lead owns this document and local studies, cross-checks evidence and prioritizes the findings. No changes to shared files, renderer hooks, registries, manifests, pins or generated assets. No dependencies between reviewers. Use existing production captures and source checks. No servers, builds or new browser runs required by reviewers.

1. Stage art, silhouettes and visual rhythm across Core and Classic. D-002, D-037–039, D-047–048, D-065.
2. Combat movement, impacts, destruction and bosses. D-017, D-037–042, D-052.
3. Player fire, threats, focus and co-op legibility. D-002, D-041, D-044–048, D-059.
4. Cabinet presentation, first impression and interface continuity on desktop and mobile. D-004, D-045–046, D-052.
5. Sound design, score transitions, mix and device playback. D-003, D-042, D-052, D-058.

Acceptance requires a concrete example, an explanation of how the current implementation produces it, a scoped intervention and a way to verify the change. Distinguish direct measurements from creative hypotheses. Preserve the [decision ledger](../../decisions.md). Production verification from the preceding release passed 3,586 tests, checked build and Chromium smoke. The legacy graphics assertions flagged color counts or contrast in 16 combined and 14 terrain-only views. Revisit their meaning before using those numbers to guide art changes.

## Recommendation

Lead with the Classic finale, the sound of a boss dying and the first seconds after a refit. These moments already have strong artwork and music. The biggest gains come from displaying the right art at the right point in the run and timing every accent to a visible event.

The local study in `agents/av-review/study.html` includes three visual comparisons and three pairs of audio clips. It is self-contained, uses original game assets and has no connection to live play. “Current” means a reconstruction using the shipped inputs, “Study” or “Proposed” a candidate treatment. The stills omit the full effects stack and the audio examples are offline renders. The sound buttons use the same playback gain within each pair.

### 1. Give Classic bosses an arena

**Evidence.** On a complete Classic run with the average Lancer bot, seed 101, all nine boss segments began beyond the authored scroll distance. At segment tick 300 each full 270 × 360 field sampled one tile row and zero landmarks. The [timeline](../../../src/sim/systems/timeline.ts#L789) advances one logical pixel per active boss tick and the [tile lookup](../../../src/render/terrain/stageTiles/stageTileField.ts#L50) clamps to the last row while cycling its 16 scanlines. The C10 map ends just above scroll 4,800. The measured offsets were 4,801, 5,100 and 6,000 at ticks 1, 300 and 1,200. At 5,100 the base floor contained six colors. [Direct captures](../../../tools/gfx/capture.mjs#L37) enter the boss at scroll zero, masking this distinction. Sea codes still animate on water. A repeated land strip is much more conspicuous.

**Art direction.** Carry the C10 gatehouse into an iron bridge over two furnace trenches. Sink the brickwork into shadow behind the guns. Let the lower half open into a quiet steel floor with a low-contrast, winged brass insignia. Use moving floor seams and recessed orange slots as speed cues. Keep the boss and shots at the top of the value range. The study uses original sprites and a new procedural floor in the C10 palette. The floor is a composition test, not a finished tile loop.

**Implementation.** Teach the capture tool to follow an actual end-of-map arrival as well as direct entry. Give the visual field a stage-specific lead-in, then a seamless repeating arena in world space. Start blending by the time the far edge enters the top of the field, ahead of the boss spawn. Apply the same mapping to the row sampler, landmarks and any animated water. Use a consistent visual origin in boss practice. Preserve gameplay surfaces, scroll coordinates and hit geometry.

**Order.** Prove C10 first. For C9, stagger dark pipeline crossings through the snow. For C7, frame the bomber wing with canal locks and alternating city light. For C4, replace the mechanical ladder of repeated fixtures with a rail approach. Then review C2, C5 and C6. Leave C3 and C8 open sea unless actual combat shows a need.

**Acceptance.** Compare the last screen of approach, entry, 5 and 20 seconds into the fight and the wreck, plus a practice entry. Check joins across the loop boundary, actual bullet-heavy play at phone size, all five vision modes, the 2 MiB decoded tile budget and existing rendering limits. Never move the boss to solve a composition problem.

### 2. Put sound and impact on the same frame

**Measured timeline.** In the seed 7 Fire Shark level 3 Colossus test the kill was observed on tick 1,640. The [eight frozen ticks](../../../src/sim/step.ts#L213) delayed the [reactor rings](../../../src/render/livingWorld.ts#L2291) to tick 1,716 and the [large clear banner](../../../src/render/arcadeBanners.ts#L783) to tick 1,724. The [synth](../../../src/audio/sfx.ts#L55) schedules the reactor at +60 ticks and the [Core clear arpeggio](../../../src/audio/sfx.ts#L92) at +75. At 60 Hz these lead the visuals by 267 and 150 ms, respectively, before device output latency.

Keep a short metallic hit at death. Give four of the existing secondary explosions a deep accent, with the largest sound on the ring expansion. Leave the rest as visible ripples of destruction. The A/B sketch uses ticks 0, 20, 36, 52, 64, 76 and 84. In the game, key secondary accents to the advancing wreck age so pause, blur and a slow frame cannot separate sound and picture. Play the initial hit only once. Preserve Classic’s separate clear music and the existing timeout path. Verify alignment within one simulation tick at the event boundary and audition actual device latency.

**Breaks should reveal the target.** The twin Leviathan cores are [34 px either side of center](../../../src/content/bosses/coreS4.ts). The [break event](../../../src/sim/systems/combat.ts#L2629) identifies the armor group but places the blast at the hull center. The [shutters](../../../src/render/livingWorld.ts#L1255) know the group while jets, explosion and clang use the central coordinates. Resolve a presentation-only copy against the matched core on the same tick. Draw and pan from that socket, with center fallback when ambiguous. Test left, right and simultaneous opening.

**Freeze positions consistently.** [Player fire](../../../src/render/renderer.ts#L5641) samples the settled pose in hit-stop. Enemy [bullets](../../../src/render/renderer.ts#L6694) and [bosses](../../../src/render/renderer.ts#L4237) still subtract velocity using render alpha, allowing frozen positions to drift on high-refresh displays. Test a 120 Hz sequence through the last frozen tick. Keep positional anchors fixed in world space and let sparks continue. This is a code finding awaiting frame-by-frame playback.

### 3. Restore weapon weight and leave room in the mix

**Measured.** The shipped router and synth at 48 kHz with the saved SFX and master gains, before the browser compressor, gave these 12-second EBU R128 readings for sustained Torch fire. Level 4 and level 5 both fire every five simulation ticks.

| Torch | Shipped | Study |
| --- | ---: | ---: |
| Level 4 | −27.6 LUFS | −27.6 LUFS |
| Level 5 | −33.2 LUFS | −27.4 LUFS |
| Level 6 | −31.9 LUFS | −26.0 LUFS |

The [highest band](../../../src/audio/sfx.ts#L185) loses the roar. The study substitutes the earlier PSG flame voice for the boil at velocity 0.65 and duration 54 ms, keeping the pressurized tone and turbine. The A/B clips change level after two seconds. The candidate restores 5.8 LU at level 5 within three voices. Compare 0.57 and 0.65 in a complete mix, including two Torches. Avoid a persistent high hiss or compressor pumping. Check all five aircraft at every tier for audible progression, retaining their distinct registers.

**What to audition next.** Across 90 thirty-second windows of Core S1, S2 and S6 stage and boss entries, 22,208 of 27,913 stage triggers and 37,724 of 40,123 boss triggers were shots or hits. These counts include both standard hit sounds and use all five planes, three seeds, held fire and no upgrades on entry. They measure repetition, not loudness or masking. Try a full-strength first contact followed by lower, slightly varied repeats on the same surface. Let armor changes cut through. Keep the variant only if listeners identify attacks more reliably in dense play without losing their own weapon rhythm. Also compare Classic fallback synthesis against decoded tracks before applying any music trims.

### 4. Let the score launch the sortie

The [sector handoff](../../../src/sim/step.ts#L165) moves into the new sector before opening Refit. The [music selection](../../../src/app/gameController.ts#L2099) starts that sector's Core track during the bay, and [same-track playback](../../../src/audio/engine.ts#L599) continues when it closes. The opening four bars of [Armada Gallop](../../../src/audio/tracks/sector2.ts#L113) last 7.164 seconds. A player reading a card can miss the entire fanfare in flight.

The music sketch repeats two bars of the bass, bell and timpani at reduced velocity while the player chooses. The confirmation chime marks the switch to the full ensemble from the first beat. Use a short release on the bay voices, never hold up launch for a musical boundary. Start the incoming score when the renderer is ready and play resumes. Test quick, 8-second and 30-second choices, online waits, skipped bays and retries. Leave Classic’s Carrier Landing route and the original compositions intact.

### 5. Show exactly what is dangerous

- **Beam width.** The [Rail Fortress](../../../src/content/bosses/coreS3.ts) has a 10 px live beam. Its [warning](../../../src/render/renderer.ts#L6763) is 2 px, then 3 px for the final four ticks. Keep the thin charging line. Add short outlined edge dashes at the actual radius and reserve a solid white spine for ignition. Test the outer marks against the live body to within one logical pixel, including rotating beams. The marks show beam width, not added pilot hitbox clearance.
- **Ground hazards.** The [slag perimeter](../../../src/render/renderer.ts#L5129) reaches 0.88/24 opacity on the last live tick. The [mortar](../../../src/sim/systems/combat.ts#L1881) damages once and leaves an intact fading circle. Keep a steady broken-outline warning, a continuous live edge, then fragments moving out when damage stops. Preserve the actual mortar projectiles. Check reduced flash, cryo distinction, both thermal weapons together and all color modes.
- **Pilot and HUD.** The [35% hull blink](../../../src/render/renderer.ts#L5416) is exaggerated by invulnerable captures. Only about 2% of live pilot ticks in the sampled windows hit the dim half. Try a 65% hull floor with a distinct protection rim and steady reduced-flash treatment. Keep the small [armor row](../../../src/ui/styles/v8cabinet.css#L919) legible by fading only its backing after entry. Confirm text stays readable on the Cryo-Carrier and on dark water.
- **Respect the existing muzzle clearance.** The squared-off base of Fire Shark ribbons can look detached. The [eight-pixel clearance](../../../src/render/vfx.ts#L1151) protects the propeller and the pilot. Try tapering the first pixels on the flame side of that boundary. Avoid lengthening the streams through the aircraft.

### 6. Compose for the first phone screen

The [attract layer](../../../src/ui/styles/v8cabinet.css#L1691) centers a 640 px illustration at 2×. On a 344 px wide phone the resting crop exposes only columns 234–405. The silver plane is centered and nearly all of the crimson leader is offscreen. The [tall-phone deck adjustment](../../../src/ui/styles/touchDeck.css#L201) does not cover the separate attract screen. Keep the harbor at 2× and center the plane and flame layer as a group at 1× below the logo. Check both extremes of the bob animation at 344 × 720 and 390 × 844, including safe areas and reduced motion. Use the attract override in tests because automation normally skips the title. A small companion change would reuse the fitted Active icon from Refit in both HUDs, where Hijack currently appears as HIJACK and Tether.

## Sequence and evidence

I would start with the timing, Torch, portrait and hazard fixes while the artist builds one C10 pilot. Then compare C10 in motion and test the Core music handoff before extending the treatment. For Core scenery I would next try a single enormous casting wheel and a moving gantry shadow on alternate S3 passes. Its 768 px yard can repeat before the opening segment ends. Prove that a player recognizes the second pass on a small screen. Keep generic full-screen grading, global bloom, extra shake and soundtrack replacement out of this pass.

The five reviews returned against the same head. This review produced a plan and local studies only. The local evidence directory is `agents/av-review/`. From the repository root, `node agents/av-review/terrain.mjs` samples the actual timeline and stage field, `node agents/av-review/read.mjs` measures router traffic, and `node agents/av-review/sound.mjs` and `node agents/av-review/score.mjs` render the listening comparisons with FFmpeg. The separate Core timeline probe stops intentionally at 1,801 ticks after observing the defeat sequence, before the world advances. No new release gate was needed for these read-only diagnostics. Physical listening, in-engine motion and blind comparisons remain outstanding. Future runtime work should use the [verification map](../../verification.md), including coverage, freeze, contrast, load, sound and performance gates. No simulation, replay, source art, balance or save change is required.
