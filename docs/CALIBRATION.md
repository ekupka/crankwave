# Calibration

Every engine profile gets three gains, one per microphone path: exhaust
(`gEx`), intake (`gIn`) and mechanical (`gMech`). They exist so `exLevel`,
`inLevel` and `mechLevel` mean the same thing on every engine — level knobs are
relative weights on calibrated paths, not raw output scales.

## The reference measurement

There is no physical microphone or calibrator tone. The known reference is the
simulation itself at a pinned operating point. `Engine::calibrateLevels()`
(`cpp/physics/simulation.h`) runs a throwaway instance of the profile on a
virtual dyno:

- RPM held at 70% of redline, full throttle, fully warmed, turbo spooled.
- All three level knobs forced to 1 and extras muted, so only the calibrated
  paths are measured.
- The intake and mechanical paths pass a 35 Hz high-pass. The exhaust passes a
  400 Hz one. A good muffler leaves mostly bass, which the ear barely notices,
  so an unweighted level would make the best-muffled engines sound quietest.
- After 0.45 s of warmup, the mean-square level is measured over the next 0.4 s.
- Each gain is set to `1/RMS`. The exhaust gain is also scaled by 0.785, which
  keeps the average loudness of the catalog where the unweighted level had it.

## Assumptions and accepted error

- **Scalar gain, single operating point.** One number per path is held constant
  across the whole envelope. We assume the level balance measured at full load
  and 70% redline is representative; it is not re-measured per RPM or load.
  Balance at idle and deceleration is therefore a perceptual tuning matter,
  not a calibrated one.
- **Level, not waveform.** Only RMS is normalized. The reference fixes absolute
  loudness and the cross-path balance; it says nothing about spectral shape.
- **Warm, full-load engine.** The measurement conditions deliberately match a
  dyno pull, not real driving.

## Where the data lives

`npm run calibrate` (`scripts/calibrate.mjs`) appends the gains as a `gains`
custom section in `wasm/physics.wasm`, keeping calibration with the exact
module that produced it. Each entry is keyed by the full numeric spec
(`gainKey` in `src/physics.js`), so any profile edit that changes the
effective spec invalidates only the affected engines. At load, `catalog()`
reuses matching cached gains and recalibrates the rest, so JSON edits work
without rebuilding.

`npm test` re-runs `calibrate()` per preset and asserts the cached values
match, so a stale section fails the build. Separately, `test/engine.mjs` pins
the V8 at 4,620 rpm to an absolute rendered RMS, catching silent drift in the
calibrated level itself.

## Real-world comparisons

Calibrated level is only half the lesson — the sim is also judged against real
recordings. `docs/PROFILES.md` documents the field recordings used for tuning
(Freesound links with licenses, RPM estimated from firing-harmonic spacing)
and the exact measurement procedure behind each published comparison: window
functions, frequency bands and which harmonics are compared. The idle
harmonic-balance check in `test/engine.mjs` automates the same measurement on
synthesized output. Recordings are references only; no recorded audio is used
in synthesis or shipped with the module.
