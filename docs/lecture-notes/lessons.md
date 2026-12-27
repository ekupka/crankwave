# Lessons — "Improving My Engine Sound Simulator With Real Data"

Derived from a lecture by the Engine Simulator author, for the maintainer of this
module (`cpp/` fluid sim → `wasm/`, surfaced via `src/`). Transcript is auto-generated
captions with no timestamps; "Source" gives line ranges.

## The path

The lecturer builds the argument as a journey, not a list. He starts by establishing
ground truth: a cheap engine, a calibrated measurement microphone, and reference
recordings across muffler, RPM and load. Only then does he judge the old simulator —
and its failures at idle and deceleration tell him the missing physics lives in
exhaust gas dynamics. He admits his previous fluid sim worked but was beyond his
understanding, which blocked extension — so the video rebuilds it layer by layer.

Each layer produces a sound that reveals the next defect. A simplistic solver is
stable but diffusive → muffled output. A high-resolution solver fixes that but is
unstable by default → gradient limiters → which fix the visuals but add audible
artifacts. He proves the remaining artifacts are theoretical limits, not bugs, by
showing unrelated methods converge to the same answer. Yet the verified-correct sim
sounds absurd — so the second half is a hunt for missing physics: a proper Benson
valve boundary, friction and heat transfer for dissipation, a simple turbulence
model, and finally a frequency-dependent reflection model at the tube ends — the fix
no literature gave him, found by comparing spectrograms against real tubes. He closes
by validating on a second engine and deferring junctions as unfinished work.

The argument: simulation fidelity is reached by alternating between verified
mathematics and perceptual comparison against real data — neither alone is
sufficient.

## Lessons

### 1. Collect calibrated real-world data before tuning a simulation

**Lesson:** Build a measurement setup with a known reference so simulated output can
be compared to physical truth in absolute terms, not just by feel.

**Why:** The lecturer treats the microphone as a linear device (pressure → voltage)
and accepts possible non-linearity elsewhere in the chain as "accurate enough." The
calibrator emits a 1 kHz sine at known pressure, giving a reference waveform to
compute microphone sensitivity. He explicitly notes he cared more about waveform
shape than amplitude — yet calibrated amplitude is what let him confirm the
simulator's predictions matched real engines.

**How to implement:**
- Use a measurement microphone and a sound-level calibrator; record a few seconds of
  the reference tone, compute pressure sensitivity, apply it to all readings.
- State your linearity assumptions and the error you accept, rather than assuming
  the chain is perfect.
- Start data collection on the simplest subject — a single-cylinder engine — so
  early comparisons aren't confounded by multi-cylinder dynamics (escalation comes
  later; see lesson 16).

**When it applies:** Whenever a model claims to reproduce a physical phenomenon.
**When it does not:** If only relative comparisons matter — though even then, he
found absolute calibration worth having for confirmation.

**Source:** lines 6–27.

### 2. Vary one operating condition at a time in reference data

**Lesson:** Capture recordings that isolate each variable — exhaust configuration,
RPM, load — so each can be mapped to a specific sonic consequence.

**Why:** He runs the stock muffler first, then a straight pipe (change is
considerable, and *more obvious at low RPM*), then load vs no-load at the same RPM
(difference in absolute magnitude). Each controlled change produces a clean
comparison the sim must reproduce.

**How to implement:**
- Record baseline, then change one factor: muffler vs straight pipe; loaded vs
  unloaded at fixed RPM; low vs high RPM.
- Keep a paired demo (muffled/unmuffled, loaded/unloaded) for direct comparison —
  he later reuses this pairing to mentally isolate exhaust sound from mechanical
  noise.
- Respect hardware limits: he bypasses the governor only by hand and does not
  recommend it — the engine isn't designed past 3800 rpm.

**When it applies:** Any system whose behavior varies across an operating envelope.
**When it does not:** A single-condition validation can't catch regime-dependent
defects — his own old sim was only exposed at idle/deceleration (see lesson 4).

**Source:** lines 30–51, 296–302.

### 3. Treat knowingly-wrong placeholder code as replaceable — and replace it

**Lesson:** A simplified boundary/model is acceptable as a temporary scaffold, if you
know it's wrong and later swap it for a real model.

**Why:** His first version of the new sim reused the "very approximate" valve/outlet
model from his previous video. Later: "the boundary condition for valves I created
previously is definitely wrong and I knew it at the time. It was just meant to be a
simple, temporary implementation." The placeholder let the interior-solver work
proceed first; he replaced it when it became the limiting factor.

**How to implement:**
- Order work so the most instructive component is built first; stub the rest
  honestly.
- Revisit stubs when they become the bottleneck — for him, valves were the "most
  logical place to start" once interior solver artifacts were resolved.

**When it applies:** Multi-component systems being built incrementally.
**When it does not:** Don't let placeholders ossify — his earlier sim stalled partly
because code outran understanding (lesson 4).

**Source:** lines 83–86, 219–224.

### 4. Diagnose where the existing system fails before rebuilding; don't build on what you don't understand

**Lesson:** Characterize the old system's failure regimes to locate the missing
physics — and if a foundation was built without real understanding, relearn and
rebuild it rather than layering on top.

**Why:** The old simulator was "not that bad," but its inaccuracies concentrated at
idle and deceleration → the regimes where exhaust gas dynamics matter → the target
for the rewrite. Separately, his previous fluid sim "worked and made decent audio,
but I didn't fully understand what I was doing which prevented me from improving it
or adding more complex components like tube junctions." So he went back to basics —
hundreds of hours of rigorous study.

**How to implement:**
- A/B the current system against reference data across the whole envelope; note
  which regimes diverge, and let that pick your target.
- If a core component can't be extended because it was never understood, budget the
  time to rebuild it from first principles rather than patching around it.

**When it applies:** Inheriting or extending simulation/physics code, especially
rushed prototypes. **When it does not:** For throwaway code, understanding-first
pays less; for foundational code it pays for everything after it.

**Source:** lines 52–78.

### 5. The ends of a pipe are harder to simulate than its interior — model them separately

**Lesson:** In 1-D pipe simulation, boundary conditions (valves, outlets, junctions)
are "counterintuitively the most difficult part"; budget effort accordingly and
treat them as distinct models, not afterthoughts.

**Why:** He structures the sim as a simplistic solver for the tube interior plus
separate models for the ends — and the narrative bears him out: the interior solver
gets one upgrade (high-res solver), while boundaries consume a Benson valve model, a
custom non-linear solver, and eventually a frequency-dependent reflection model.

**How to implement:**
- Split the simulation into interior transport and boundary models (valve, outlet,
  junction); iterate on them independently.
- Expect boundary work to dominate debugging time.

**When it applies:** 1-D gas/pipe/acoustic simulation. **When it does not:** The
specifics are engine-exhaust domain knowledge; the general claim — boundaries
dominate difficulty — still transfers to similar transport problems.

**Source:** lines 80–86.

### 6. Diagnose sound defects precisely before fixing them

**Lesson:** Convert vague subjective complaints into precise technical descriptions —
"muffled" means "missing high-frequency detail as though low-pass filtered" — because
a precise description points directly at the mechanism.

**Why:** He doesn't stop at "it sounds a bit muffled": "A more precise way to put it
is that the output is missing high frequency detail as though it was low-pass
filtered at some point." That characterization is what identifies artificial
dissipation (signal "rounded over at the edges," "worn down or eroded") and lets him
choose between remedies — a vague impression couldn't have picked better-solver over
finer-grid.

**How to implement:**
- Restate each audible defect in signal terms (missing band, added artifacts,
  excess resonance) before choosing a fix.
- Let the characterization pick the remedy — "missing HF detail" led to diagnosing
  dissipation, which led to the solver upgrade.

**When it applies:** Any perceptual-quality debugging.
**When it does not:** —

**Source:** lines 88–99.

### 7. A better numerical method beats brute-force resolution

**Lesson:** When a solver is too diffusive, upgrade the method rather than refining
the grid — grid cost grows non-linearly, while a high-resolution solver's higher
per-cell cost is offset by needing fewer cells.

**Why:** Artificial dissipation from the simplistic solver erodes high-frequency
detail. Subdividing the grid is "simpler" but cost grows non-linearly with
resolution, "quickly making this approach impractical." High-resolution solvers are
sharper, and because fewer cells suffice, "they actually end up being faster."

**How to implement:**
- Measure whether your error comes from dissipation (rounded/eroded signal edges)
  before spending compute.
- Prefer a higher-order / high-resolution scheme, then reduce grid density to pay
  for it.

**When it applies:** PDE/transport solvers with artificial dissipation.
**When it does not:** If compute is unconstrained or the domain trivial, refinement
may be simpler — but his cost warning still stands.

**Source:** lines 88–117.

### 8. High-resolution solvers are unstable by default; gradient limiters trade oscillation for artifacts

**Lesson:** Better solvers inject spurious oscillations near large gradients that
grow until they destabilize the whole simulation — this is provably unavoidable, so
use flux/gradient limiters, knowing they attenuate extreme gradients and introduce
their own artifacts.

**Why:** Piecewise-constant reconstruction is stable but diffusive; piecewise-linear
is accurate but oscillatory. A gradient limiter on the slopes yields an accurate
reconstruction where "only extreme gradients [are] attenuated." But every commonly
used limiter variant he implemented "exhibit[s] some form of artifacting."

**How to implement:**
- Understand limiters as a choice among reconstruction tradeoffs, not a fix.
- Implement several limiter variants and compare outputs; none is free.
- Watch oscillations not because they sound bad directly, but because they grow into
  numerical instability that spreads.

**When it applies:** High-resolution advection/transport schemes.
**When it does not:** N/A for low-order diffusive schemes — they're already limited
by construction.

**Source:** lines 117–164.

### 9. A clean-looking solution can sound worse — evaluate in the target domain, by ear

**Lesson:** Visual stability/cleanliness of a simulation is not evidence of better
perceptual output; judge with listening tests against references.

**Why:** "Just because a signal looks clean and stable, does not necessarily mean it
sounds better." The naive, unstable method's audio sounded "fairly clean, like a
signal run through a low-pass filter," while the gradient-limited solution — the
visually correct one — carried noticeable high-frequency artifacts.

**How to implement:**
- Build a clip-rendering workflow and listen to outputs; he rendered ~7000 clips and
  listened to every one (~30 hours).
- Use paired comparisons (previous step vs improvement; muffled vs unmuffled) to
  isolate the difference you're evaluating.

**When it applies:** Any system whose output is perceived (audio especially).
**When it does not:** Purely numerical targets can be judged on error norms.

**Source:** lines 150–164, 200–205, 296–302.

### 10. Prove "theoretical limit" vs "implementation bug" with independent methods

**Lesson:** When artifacts persist, implement multiple theoretically-equivalent
methods; if unrelated code converges to the same answer, the answer is the math's —
remaining artifacts are limits to work around, not bugs to fix.

**Why:** He implemented several fluid-simulation techniques that "must all converge
to the same solution, and they do, albeit at different rates." With "no code or
conceptual commonalities," it's "very very unlikely for all of them to be
implemented wrong in the same exact way" — so major implementation error is ruled
out.

**How to implement:**
- Keep the independent implementations genuinely independent (different schemes, not
  refactors of each other).
- Compare convergence, not identical trajectories — rates may differ.
- Once convergence is shown, redirect effort from debugging to workarounds or more
  advanced methods.

**When it applies:** When you suspect you're at a method's ceiling and need certainty
before investing further. **When it does not:** Expensive — not worth it while cheap
explanations (known-wrong placeholders) remain untested.

**Source:** lines 164–180.

### 11. A verified-correct simulation can still be missing physics; expect the hunt to be the bulk of the work

**Lesson:** Correct math + wrong sound = missing modeled phenomena, not bugs.
Discovering what's missing is a long trial-and-error process, not a debug session.

**Why:** After verification, the sim sounded like "an alien intergalactic vessel."
"The trial and error process of figuring out what needed to be added to the
simulation is where the vast majority of my time went" — ~7000 rendered clips, ~30
hours of listening, moments of believing the goal impossible. The missing pieces
turned out to be dissipation, turbulence, and realistic boundary reflection — each
added in turn.

**How to implement:**
- Budget for iteration and for tooling that makes iteration cheap (batch rendering,
  paired listening).
- Sequence hypotheses: boundary model first (known-wrong), then dissipation, then
  texture/turbulence, then what the literature doesn't cover.
- Expect intermediate versions to sound bizarre; that's the normal state, not
  failure.

**When it applies:** Physics-complete simulations that still fail perceptually.
**When it does not:** If verification (lesson 10) hasn't been done, fix bugs first.

**Source:** lines 180–218.

### 12. Use the classic literature models, but don't trust their published algorithms

**Lesson:** Literature supplies the models (Benson's valve boundary); its numerical
algorithms may fail in practice — be prepared to write your own solver, and budget
heavily for it.

**Why:** He replaced his wrong placeholder valve boundary with Benson's classic
model. Benson's accompanying algorithm for the non-linear equations "couldn't get
[it] to work well," so he wrote his own with better performance and convergence —
which alone took over 100 hours.

**How to implement:**
- Adopt established models (Benson for valve boundaries) as the baseline.
- Treat published solution algorithms as a starting point; design your own if
  convergence/performance is poor.
- Note the cost asymmetry: the model is citable, the solver is engineering.

**When it applies:** Implementing published physics with non-linear boundary
equations. **When it does not:** If the published algorithm works, don't rewrite it
— his was genuinely failing.

**Source:** lines 219–235.

### 13. Dissipation is load-bearing: model friction AND heat transfer — and question "negligible" claims

**Lesson:** Missing dissipation shows up as excessive resonance; add friction and
heat transfer, and don't drop terms the literature calls negligible without checking
them against your *subjective* quality metric.

**Why:** After the valve fix, the sim resonated excessively — real tubes dissipate
energy via friction and heat loss. His heat-transfer model had been implemented
incorrectly and overlooked "because I didn't think that heat transfer had
significant effects on sound. Some papers even omitted it." The papers may be right
about overall accuracy — "but I did notice that it had a significant impact on the
subjective quality of the sound."

**How to implement:**
- Model wall friction and wall heat transfer as separate loss terms.
- Expose material properties: heat conductance and surface finish (e.g., cast-iron
  manifolds) as parameters.
- Re-verify any term you skipped because a paper dismissed it — the dismissal may
  target a different metric than yours.

**When it applies:** Acoustic/gas simulations judged by ear. **When it does not:**
"Overall accuracy" claims can be true while perceptual claims are false — the
dismissed term may still matter for you.

**Source:** lines 236–256.

### 14. Where full physics is impossible, ship a simple approximate model

**Lesson:** Some phenomena (turbulence in 1-D) can't be fully simulated; a simple
model that captures part of the effect is better than none.

**Why:** Turbulence at the valve, in the pipe, and at the outlet is "partially
responsible for the characteristic, fuzzy pulsing sound." It's "impossible to fully
simulate in 1 dimension, but I implemented a simple model anyway" — subtle, needs
tweaking, "fine for now."

**How to implement:**
- Identify the perceptual feature the phenomenon produces (fuzzy pulsing) and model
  just enough to evoke it.
- Mark it as a tuning knob to revisit, not a finished component.

**When it applies:** Dimensionality-reduced simulations (1-D gas flow).
**When it does not:** Don't oversell an approximate model — he keeps it subtle and
labels it unfinished.

**Source:** lines 256–266.

### 15. Perfect boundaries over-excite resonances — check the sim against trivial physical experiments

**Lesson:** When higher simulation quality makes output *worse*, suspect a boundary
that's too ideal; real tube ends reflect high frequencies inefficiently, so model
frequency-dependent reflection — and use cheap physical checks (talking into a pipe)
to catch what papers miss.

**Why:** Driving a signal into a simulated tube sounds strange, "and what's even
stranger is that this problem only becomes worse as the simulation quality is
increased." Spectrograms show every resonant line excited; real tubing spoken into
doesn't resonate that way, and the POWERFIST data shows the fundamental peak but no
higher harmonics. His theory: the simulated boundary is "too perfect"; in reality HF
components don't reflect efficiently, so HF standing waves never form. Modeling that
improved the predicted waveform "considerably."

**How to implement:**
- Add a sanity-test scenario (impulse/speech into a tube) and compare spectrograms:
  sim vs physical object vs engine data.
- Treat "gets worse as quality increases" as a red flag for an idealized assumption,
  not a regression.
- Implement boundary reflection as frequency-dependent (HF reflected less).

**When it applies:** Resonant structures with idealized boundary conditions.
**When it does not:** He presents the reflection explanation explicitly as "my
theory" — a hypothesis validated only by the model it produced, not proven. Treat
the model as provisional the same way. Also note this was the step past the end of
the literature — it required the physical comparison, not another citation.

**Source:** lines 267–296.

### 16. Validate on the hardest known case, not the easiest

**Lesson:** After fixes, re-test the case the old system failed most visibly — a
Harley V-twin with complex exhaust dynamics — rather than only the instrumented
baseline engine.

**Why:** The Harley "was probably one of the worst engines" in the old video because
the simulator "just wasn't capable of modelling the complex dynamics in the exhaust
tubes." Its improvement demonstrates generality, not overfitting to the POWERFIST.

**How to implement:**
- Order tests by escalating complexity: single-cylinder baseline → the worst
  historical failure (the Harley V-twin) → defer junction/multi-cylinder work until
  the pieces are ready.
- Keep a regression set ranked by historical failure; re-run worst-first after each
  physics change.
- Single-cylinder validation doesn't prove multi-cylinder dynamics — he still
  defers junction engines as WIP.

**When it applies:** Any model claiming generality across configurations.
**When it does not:** Passing the hard case still leaves untested structure
(junctions) — he says so himself.

**Source:** lines 303–310, 311–318.

### 17. Say when you've hit limits, and ship deferred work as labeled WIP

**Lesson:** Communicate residual error honestly — "it's still a simulation and will
never be exactly like real life" — and defer unfinished components rather than
presenting them as done.

**Why:** After showing artifacts can't be fully removed, he warns that we "might be
reaching theoretical limits." He cut the junctions section because it "still needs a
bit of work," sharing clips labeled work-in-progress instead of a polished claim.

**How to implement:**
- Separate "verified," "improved," and "work-in-progress" claims in any report or
  release.
- Defer components that need work; publish them visibly labeled when you do share.

**When it applies:** Public-facing results and release scoping.
**When it does not:** —

**Source:** lines 210–217, 311–321.

## Open items

- **No timestamps.** The DownSub captions carry no timecodes; Sources are line
  ranges, not clock positions.
- **Load method omitted.** "For legal reasons, I don't want to show how the engine
  was loaded" (lines 44–47) — the loading method ("wood and a lot of smoke") is
  never described, so loaded-condition data collection can't be fully replicated.
  (A friction brake is a plausible reading — unconfirmed.)
- **Dissipation surplus → deficit unexplained.** The early solver has *too much*
  artificial dissipation (muffled output), yet after the valve fix the sim suddenly
  has *too little* (excessive resonance, lines 236–238). The transcript never
  explains why the balance flips [my suggestion: the sharper solver preserves
  energy the improved boundary model now traps — the transcript doesn't say].
- **Limiter artifact mechanism unexplained.** Why gradient-limited output carries
  audible high-frequency artifacts while looking cleaner (lines 150–159) is stated
  but never mechanistically explained.
- **Reflection theory is hypothesis, not proof.** "My theory is that the simulation
  of the tube boundary is too perfect" (line 288) — demonstrated only by the
  improved model it produced.
- **No quantitative similarity metric.** Despite calibrated amplitude, final
  validation stays perceptual (alternating clips to isolate exhaust from
  mechanical noise, lines 297–302); no numeric match figure is ever given.
- **Oscillation paradox.** Earlier, spurious oscillations "don't negatively impact
  the audio" (lines 121–122) while the stable, limited output carries the audible
  artifacts (lines 155–159). Intentional and consistent with the clean≠better
  point, but easy to misread as contradiction.
- **Solver details withheld.** His custom non-linear valve-boundary solver (100+
  hours) is not explained — "might discuss in its own video" (lines 227–235). The
  lesson is to expect this cost, but no algorithm is given.
- **Which limiters.** "Pretty much all commonly used variants" implemented, none
  named (lines 160–163); no per-limiter comparison given.
- **Heat-transfer bug unspecified.** He says the model was "implemented
  incorrectly" (line 243) but never says what the error was — only the consequence.
- **Turbulence model unspecified.** "A simple model" (line 264) — no formulation
  given; described only as subtle and needing tweaking.
- **Reflection model unspecified.** The frequency-dependent boundary-reflection
  model is described only by its theory (lines 287–295), not its equations.
- **Governor bypass warning, unquantified.** "Not designed to rev past 3800 rpm"
  (line 36) — a safety note, not a sim parameter.
- **Junction simulation deferred.** Larger engines/junction work is acknowledged
  unfinished (lines 311–318); clips exist but no method is described.
- **Garbled token.** "understænd" (line 78) — caption artifact, meaning unaffected.
- **Contradiction to note, not resolve:** he says mic/recording chain "may" be
  non-linear yet "accurate enough" (lines 11–13) — a stated assumption, and
  calibrated amplitude later "did help" confirm predictions; the tension is
  deliberate, not an error.

## Pass log

**Pass 1** (notes: appendix below): Section-by-section path recorded; 16 lessons
drafted.

**Pass 2** — independent extraction by a fresh read-only agent that saw only the
transcript (50 items + contradiction notes), compared against the draft:

Added:
- New lesson 6, *Diagnose sound defects precisely* — the draft had folded the
  "muffled → missing HF detail → low-passed" reasoning into the solver lesson; the
  second pass showed it is a distinct taught practice that selects the remedy.
- "Start with the simplest subject (single-cylinder)" in lesson 1, and explicit
  complexity-escalation ordering (single-cylinder → Harley → deferred junctions) in
  lesson 16.
- Hypothesis-status caveat on the boundary-reflection theory ("my theory") in
  lesson 15.
- Open items: dissipation surplus→deficit flip unexplained; limiter-artifact
  mechanism unexplained; reflection theory unproven; no quantitative match metric;
  the oscillation-sounds-fine / stabilized-sounds-worse inversion flagged for
  careful reading; "wood and smoke" marked as unconfirmed inference.

Corrected:
- Cross-reference renumbering after the inserted lesson.

Not changed (verified, not missed):
- The convergence-of-independent-methods argument, ~7000-clip listening effort,
  governor warning, Benson solver rewrite cost, heat-transfer literature caveat,
  turbulence approximation, WIP deferral — all already covered; second pass
  confirmed rather than extended them.

Changes were refinements, not a missing layer — no third pass needed.

---

## Appendix — Pass 1 notes (section-by-section path)

Section-by-section reasoning path.

### Lines 1–29: The measurement setup
Question: how do you get trustworthy ground truth for a sound simulator?
- Buys a POWERFIST 212 single-cylinder engine (Canadian Predator 212 clone) purely as a test instrument.
- Buys a measurement microphone. Assumption stated: microphones are linear (pressure → voltage); possible non-linearity in USB interface/chain, but "accurate enough" for his purposes. He accepts a known error bound rather than chasing perfection.
- Calibrates with a sound-level calibrator: 1 kHz sine, known pressure in a cavity → record a few seconds → compute mic pressure sensitivity → calibrate readings.
- Caveat he volunteers: he's more interested in waveform than amplitude, BUT calibrated amplitude is what let him confirm the sim's predictions match real engines. So calibration wasn't optional decoration.

### Lines 30–51: Collecting reference data across conditions
Question: what data do you actually need?
- Stock muffler first. Governor mentioned: bypassing it is easy but he advises against it — engine not designed past 3800 rpm. (Safety/design-limit caveat embedded in a tangent.)
- Swaps OEM muffler for straight pipe → sound changes considerably, MORE obvious at low RPM. (Variable: exhaust path.)
- Load vs no-load at same RPM → difference in absolute magnitude. (Variable: load.) Load method deliberately not shown "for legal reasons."
- Key structure: he varies ONE factor at a time (exhaust, load) so each can be mapped to a sonic consequence.

### Lines 52–78: Framing — where the old sim fails, why the rewrite
Question: what exactly needs fixing?
- Old Engine Simulator played first as baseline. Verdict: "not that bad" given its simplicity, BUT inaccuracies show most at idle and deceleration → conclusion: those are the regimes where exhaust gas dynamics dominate.
- His earlier high-res fluid sim worked and made decent audio, but was built under time pressure and he "didn't fully understand" it → that blocked him from improving it or adding tube junctions.
- Response: go back to basics, study fluid sim rigorously — hundreds of hours. The rest of the video walks the new sim "layer by layer."

### Lines 79–117: Layer 1 — simplest interior solver; dissipation problem
Question: why does the simplest correct sim sound muffled?
- Architecture stated: interior of tube = simplistic PDE solver; ends of tube = "counterintuitively the most difficult part" → starts with the approximate valve/outlet model from the previous video.
- Comparison vs calibrated POWERFIST recording: output is missing high-frequency detail, as if low-pass filtered.
- Diagnosis: artificial dissipation — the cheap solver rounds/erodes the signal's edges. A mathematical property of the method, not a bug.
- Two candidate fixes: (a) finer grid — simpler but cost grows non-linearly with resolution, quickly impractical ("brute forcing a bad technique"); (b) better solver — high-resolution methods cost more per cell but need fewer cells → net faster AND sharper. Chooses (b).

### Lines 117–150: The instability tradeoff and gradient limiters
Question: why do better solvers blow up, and how do you tame them?
- High-res methods are unstable by default: spurious oscillations form near large gradients. They don't hurt the audio directly, but they GROW → numerical instability → spreads through the sim. Unavoidable — mathematically provable.
- Fix: flux/gradient limiters — pre-process input to filter large discontinuities (oversimplification; they can also exaggerate features).
- Explanation via finite-volume reconstruction: piecewise-constant = stable but diffusive (soft, detail lost); piecewise-linear = accurate but oscillatory; limiter applied to slopes = accurate except extreme gradients get attenuated → stable, visually correct.

### Lines 150–164: Limiters have an audible cost
Question: is the stable, clean-looking solution actually better?
- Demo: signal transmitted through a tube. Naive unstable method sounds "fairly clean," like low-passed. Gradient-limited solution has noticeable high-frequency artifacts.
- "Just because a signal looks clean and stable, does not necessarily mean it sounds better."
- He implemented "pretty much all commonly used" limiter variants — all exhibit some artifacting. Conclusion: mathematical limits to sharpness/accuracy.

### Lines 164–180: Bug or limit? The convergence test
Question: how do you know remaining artifacts aren't implementation errors?
- Implemented multiple fluid-sim techniques that must theoretically converge to the same solution — they do, at different rates. No code/conceptual commonality → extremely unlikely all wrong the same way → rules out major implementation error.
- Remaining artifacts: need much more advanced methods or clever workarounds.
- With the high-res solver: no longer muffled... but now sounds like "an alien intergalactic vessel."

### Lines 180–218: The correct-but-wrong phase; the real cost
Question: what do you do when a verified-correct sim produces absurd output?
- He stresses the sim IS implemented correctly — not staged for effect. Confusion is genuine: hundreds of hours, verified math, absurd sound → something missing, unknown what.
- Trial-and-error discovery of what to add is where the vast majority of time went: ~7000 rendered audio clips, ~30 hours of listening. Doubt: sometimes believed goals impossible; part of why the video took long.
- Expectation management: wait until the end for final form; it's still a simulation; "might be reaching theoretical limits."

### Lines 218–236: Fix 1 — valve/outlet boundary model (Benson)
Question: what's the most logical first fix?
- Valves/outlets: the previous boundary condition was "definitely wrong and I knew it" — a temporary placeholder.
- Replaced with classic valve model by Benson ("forefather of engine simulations"). Benson also published a solver for the non-linear equations, but the lecturer "couldn't get it to work well" → wrote his own algorithm with better performance/convergence. Casually noted: this alone took 100+ hours.
- Result: slightly better, BUT excessive resonance → sim doesn't have enough dissipation.

### Lines 237–256: Fix 2 — friction and heat transfer
Question: where does the missing dissipation come from?
- Real tubes lose energy via friction and heat loss. Ported friction+heat-transfer model from last prototype → better.
- Discovered his heat-transfer model was implemented INCORRECTLY — overlooked because he believed (with support from papers) that heat transfer didn't significantly affect sound. Verdict: maybe true for overall accuracy, but it significantly affects SUBJECTIVE sound quality.
- Capability detail: sim handles different materials' heat conductance and surface finish — can model e.g. cast-iron manifolds.

### Lines 256–266: Fix 3 — turbulence
Question: what produces the fuzzy pulsing character?
- Turbulence forms at valve, within pipe, at outlet; he believes it's partially responsible for the characteristic fuzzy pulsing.
- Impossible to fully simulate in 1-D → implemented a simple model anyway. Subtle, needs tweaking, "fine for now." (Accepting approximation where full fidelity is impossible.)

### Lines 267–296: Beyond the literature — the over-resonant boundary
Question: why does driving a signal into a tube sound wrong — and WORSE at higher quality?
- Literature path exhausted, but driving audio into a tube still sounds strange; paradoxically worsens as sim quality increases.
- Spectrogram: regularly-spaced lines = tube resonant frequencies (set by length; demos long vs short tube).
- Physical sanity check: talking into real tubing doesn't resonate that intensely. POWERFIST data agrees: clear peak at fundamental, other harmonics absent.
- Theory: simulated tube boundary is "too perfect" — any input excites all resonant frequencies; in reality HF components reflect less efficiently → no HF standing waves.
- Built a frequency-dependent reflection model → predicted waveform improved considerably.

### Lines 296–310: Validation against reality, second engine
Question: does it finally match?
- Compare final output to real recordings; mechanical noise complicates; he alternates muffled/unmuffled clips to mentally isolate the exhaust sound (listening technique).
- Harley Davidson engine: one of the worst in the old sim because it couldn't model exhaust-tube dynamics → improved in new sim. Picking the known-worst case as the test.

### Lines 311–321: Scope cut
- Junctions and larger engines deferred to a separate video — still needs work. Shares WIP clips anyway, labeled as such. "We've run out of time in this phase of development."

### Embedded meta-lessons noticed
- Sequence of fixes is discovery-driven: each fix reveals the next defect (solver → boundary model → dissipation → turbulence → reflection model).
- Cheap physical experiments (talking into real tubing) used as sanity checks against simulation artifacts.
- Known-wrong temporary code is fine IF you treat it as temporary — the old valve model was a placeholder he later replaced.
- Published algorithms can fail in practice (Benson's solver) — budget for writing your own.
- Literature consensus ("heat transfer doesn't matter") can be true for one metric and false for the metric you care about (subjective quality).
