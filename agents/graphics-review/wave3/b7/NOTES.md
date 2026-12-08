# b7: Classic Stage 7 boss `boss_c7_bomber_trio`, look-and-fix log

All images here are our own art: generator output, or in-game captures of the classic-s7 boss checkpoint taken with
`capture-c7.mjs` (`pnpm build`, `vite preview` on port 4287, `?v8art=1`, frozen clock). `legacy` frames in
`before-after-1x.png` are the shipped pre-v0.8 sprites with the flag off.

| File | What |
|---|---|
| `studies-A-B-1x.png`, `-2x.png` | Formation studies over a blue-grey city: A (single fuselage, maroon, shipped), a banked A, and B (twin boom, olive) |
| `before-after-1x.png` | Legacy full / one down / near death, then the same three states in v8 |
| `states-1x.png` | Entry, full (two moments), hurt (parts at 45%), one wingman down, near death (two moments) |
| `death-sequence-1x.png` | Wingman death at ages 8/30/60, then the defeat sequence at ages 20/60/100/130 |
| `full-3x.png`, `onedown-3x.png`, `near-3x.png` | 3× crops of the formation |
| `rounds-r1-r4-1x.png` | Full-strength capture after each round |

## Studies

A (single fuselage, glazed nose, four engines on a straight wing, H-tail) won over B (twin boom). B's booms and
nacelles merge into a ladder of vertical bars at 1× and the three ships stop reading as separate aircraft. A gives each
ship one strong spine, and the ID colour on the tailplane and nose band reads at a glance.

## Rounds

1. **r1:** First in-game pass, working end to end. Problems: the wreck charring painted a blocky camouflage pattern,
   and the left wingman's fall drifted out of the playfield. Damage frames left orphan pixels.
2. **r2:** Rewrote the charring as fine 2–3 px burns with the paint one step darker. The fall now drifts inward at
   0.14 px/tick. Strikes became 2 px pits, with an orphan cleanup pass after damage. Bank frames confirmed in a film strip.
3. **r3:** Nacelles changed from maroon to gunmetal so the four engines read as separate weak points against the wing.
4. **r4:** Wing tops lifted one ramp step (`MR` to `MR_LT`) so the big wing masses read as lit planes rather than dark
   slabs against the city. The first r4 capture was stale because `pnpm build` was failing on a type error in the
   generator, which is now fixed. Kept.

## Honest shortfall

- From directly above, the nacelles read as hanging cylinders more than engine pods. They are long, pale and evenly
  spaced, and at 1× they can look like bombs slung under the wing. A shorter nacelle with a darker underside would read better.
- On the lead, the maroon of the wing and the fuselage are close in value. The ivory band and the gunmetal spine carry
  the separation, not the form.
- The STAGE CLEAR banner covers the second half of the lead's break-up in the default capture.
- The bank is only ±1 frame. On the wingmen's slow raised-cosine slide it reads clearly, but on the lead it only
  shows at the turns of the sine.
