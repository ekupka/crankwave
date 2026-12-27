# Crankwave Lite

## Plan and acceptance criteria

1. Measure the shipping simulator at 48 kHz with the outside mic. Use the VW
   Kombi 1500, Honda Super Cub C125 and Mercedes-Benz OF-1721. Compare the
   same 128-frame stereo render path and game-supplied controls on each side.
2. Keep the original simulator as the default. For other cars, synthesize
   crank orders, firing-synchronous turbulence and mechanical noise from a
   compact set of parameters fitted to the simulator. Ship no recordings or
   rendered loops. Keep vehicle physics in the game.
3. Compare warm idle, a loaded hold and a drive with changing RPM, pedal,
   gear changes and lift-off. Measure thread CPU time separately from elapsed
   render time. Require at least a 10× reduction for each engine. Exclude
   one-time preparation and file I/O from both render times and report setup
   separately.
4. Check firing frequencies, level, spectral balance and short-time dynamics.
   Tune the worst matches while maintaining the CPU budget. Test the public
   API, asset copy, both catalogs and the original full renderer. Provide
   stereo A/B WAVs with identical playback gains for human evaluation.

## Using light voices

```js
import {Crankwave} from 'crankwave';

const sounds = await Crankwave.load(context, {light: true});
const bus = sounds.createVoice({preset: 'mercedes-of-1721', mode: 'light'});
bus.output.connect(panner);
bus.update({rpm: 1680, throttle: 0.8});
```

The same library still creates full voices by default. Both modes run at
48 kHz. Light requires WebAssembly SIMD, the outside microphone and RPM from
the game. It accepts the same preset IDs and keys, volume, RPM, throttle,
output and disposal API. The dashboard reports the commanded RPM, pedal
position and an estimate of manifold pressure. Gear and speed stay zero.
Select the mode when creating the voice. Use full for drivetrain simulation,
other microphones or close-up detail.

### Reproduce the comparison

```sh
npm run bench:light
```

This uses the shipped assets and writes to `wav/light/`. Run on an otherwise
idle machine for timing. The benchmark fails if any timed case falls below
10× CPU speedup. `npm test` runs the acoustic checks independently of timing.

- `comparison.wav` is a 50.1 s stereo reel. Listen to the idle, pull, shift,
  second pull and coast. Each take is 8 s. Both versions have the same 20 ms
  edge fades and no loudness normalization.
- Each key also has `-ab.wav`, `-full.wav` and `-light.wav` files. The last
  two are the complete 30 s drives at the same gain.
- `results.json` contains the host, timing, setup and audio measurements.
  The audio-only run writes `audio.json` and preserves the timing report.

| Vehicle | Preset key | Full starts | Light starts |
|---|---|---:|---:|
| VW Kombi 1500 | `vw-kombi-1500` | 0.0 s | 8.3 s |
| Honda Super Cub C125 | `honda-super-cub` | 16.9 s | 25.2 s |
| Mercedes-Benz OF-1721 | `mercedes-of-1721` | 33.8 s | 42.1 s |

## Render cost

Windows, AMD Ryzen 7 7800X3D, Node 22.22.2. Mean thread CPU microseconds per
voice per 128 stereo frames. The deadline for a block is 2,667 µs. Ratios
use unrounded measurements. The last column is a separate elapsed-time
measurement.

| Vehicle | Case | Full µs | Light µs | CPU speedup | Elapsed speedup |
|---|---|---:|---:|---:|---:|
| Kombi | Idle | 67.69 | 2.76 | 24.55× | 24.10× |
| Kombi | Load | 71.53 | 2.89 | 24.79× | 24.98× |
| Kombi | Drive | 67.71 | 2.84 | 23.82× | 23.93× |
| Super Cub | Idle | 47.93 | 3.15 | 15.24× | 15.29× |
| Super Cub | Load | 42.36 | 2.84 | 14.90× | 14.84× |
| Super Cub | Drive | 40.62 | 2.80 | 14.51× | 14.32× |
| OF-1721 | Idle | 80.91 | 2.82 | 28.68× | 28.90× |
| OF-1721 | Load | 82.62 | 3.04 | 27.19× | 27.34× |
| OF-1721 | Drive | 76.42 | 2.88 | 26.49× | 26.42× |
| 12 interleaved voices | Drive | 60.07 | 3.08 | 19.49× | 19.91× |

[The harness](../scripts/compare-light.mjs) runs the deployed worklet's
`process()` in a simulated Node host. It includes WASM, stereo buffer copying,
60 Hz control dispatch and structured cloning of telemetry. File I/O,
compilation, the game loop, browser message transport, device scheduling,
panners and mixing are excluded. Results depend on hardware and JS engine.

Both renderers warm up for two seconds, then receive identical controls.
Idle has a closed pedal. Load holds 70% of redline at 80% throttle. The drive
uses [AutoDrive](../demo/drive.js) with blips, shifts, cruise, overtake,
engine braking and a return to idle. Each single-voice case gets an untimed
pass followed by four alternating rounds. To average out coarse CPU clock
ticks, each round repeats whole traces for 30 s of full audio and 480 s of
light audio. Total CPU time divided by total blocks gives the costs above.
The 12-voice test uses one round and rotates through four of each vehicle,
staggering their drives by 2.5 s. The benchmark reports a process clock
fallback on versions of Node without `process.threadCpuUsage()`.

| One-time setup, elapsed ms | First light preset preparation | Full voice | Light voice |
|---|---:|---:|---:|
| Kombi | 8.22 | 0.68 | 0.22 |
| Super Cub | 5.24 | 0.71 | 0.18 |
| OF-1721 | 4.39 | 0.84 | 0.15 |

Preparation is one observation per preset in the order shown, on the game
thread. Voice times are medians of 15 subsequent creations, including the
processor options clone. Each light WASM instance reserves 448 KiB of linear
memory. The full instance starts with 16,448 KiB. The game thread also
caches about 343 KiB of tables per prepared light preset.

## Audio comparison

[Audio analysis](../scripts/light-audio.mjs) uses the float output before
WAV fades and quantization. RMS change is light minus full in stereo.
The 100 ms column is mean absolute level error across consecutive windows.
Spectral columns compare absolute power in nine bands of the mono sum
divided by two, as used for a point source. Edges in Hz are 30, 60, 125,
250, 500, 1,000, 2,000, 4,000, 8,000 and 16,000.

| 30 s drive, dB | RMS change | 100 ms error | Mean band error | Worst band | Short-time mean | Short-time p90 |
|---|---:|---:|---:|---:|---:|---:|
| Kombi | +0.014 | 0.324 | 0.175 | 0.330 | 0.840 | 1.911 |
| Super Cub | −0.134 | 0.388 | 0.208 | 0.547 | 0.840 | 2.066 |
| OF-1721 | −0.080 | 0.430 | 0.294 | 0.875 | 1.070 | 2.400 |

Whole-drive spectra use Welch averaging with 16,384-sample Hann windows.
Short-time errors compare corresponding 8,192-sample Hann windows with 50%
overlap, across all bands and times. The script also checks the stereo side
level and pulse contrast, the difference between the 95th and 10th
percentiles of 3 ms energy in a roughly 800–4,000 Hz band.

The table uses the first voice of each preset. In a separate check, five
starting phases per vehicle kept the absolute drive RMS change below 0.14 dB,
mean band error below 0.31 dB and short-time mean error below 1.08 dB across
all 15 drives.

For each 2 s hold the analysis measures levels at multiples of the engine
cycle frequency, up to 192 orders or 2,400 Hz. Both renderers picked the
same strongest order on all six holds. The error columns average absolute
level differences for the five strongest orders of the full engine.

| Vehicle | Idle RPM | Strongest Hz | Error dB | Load RPM | Strongest Hz | Error dB |
|---|---:|---:|---:|---:|---:|---:|
| Kombi | 800 | 53.33 | 0.073 | 3,080 | 308.00 | 0.462 |
| Super Cub | 1,400 | 81.67 | 0.181 | 5,950 | 49.58 | 0.127 |
| OF-1721 | 650 | 21.67 | 0.789 | 1,680 | 56.00 | 1.861 |

These metrics can miss audible differences. Listen especially for the bus
under load, quieter mechanical sounds and the response to sudden pedal
changes. Individual combustion events, changes in exhaust temperature,
turbo noise and bank separation are approximated. The fitter rejects
isolated afterfire bursts. A prolonged closed-throttle hold near redline
can therefore miss distinct pops present in the full engine.

## How it works

- [Offline fitting](../scripts/fit-light.mjs) holds the full engine at 19
  speeds and seven pedal positions. It measures the dry outside mix over
  whole engine cycles. Alternating cycles distinguish repeatable tones from
  noise. The fit retains up to 96 stable orders and models the remainder
  with 12 noise-band powers, three crank-angle envelopes and a pressure
  estimate. Uneven firing patterns keep their longer pulse intervals.
- [Preset preparation](../src/light.js) synthesizes one periodic table for
  each operating point by summing the fitted sinusoids with an FFT. The
  shipped banks contain quantized parameters only. The optional WASM is
  about 8 KB. Only the selected catalog's bank loads, about 1.26 MB for 36
  current presets or 0.57 MB for 20 legacy presets.
- [The renderer](../cpp/light.cpp) advances crank phase at the game's RPM.
  It blends adjacent operating points and shapes live noise with SIMD
  resonators. Pedal travel, charge delay and turbo lag smooth the load.
  Separate stereo ground reflections, four room delays, automatic level
  control and a soft limiter approximate the full outside mic. Each voice
  has its own noise, phase and filter state.
- The 96-order fit reduced the Super Cub's idle pulse-contrast error from
  3.16 dB with 32 orders to 0.01 dB. Table lookup keeps the render cost
  independent of the number of retained orders. Settling tiny pedal values
  avoids a slowdown during long coasts. Separate synthesis and room passes
  keep the room state out of the oscillator loop.

Run `npm run calibrate` after changing profiles. [Bank generation](../scripts/light-bank.mjs)
reuses records by packed numeric spec and invalidates the banks when the
full WASM or fitting code changes. Run `npm run build` with Zig 0.13.0 for
C++ or grid changes. Deploy JS, WASM, banks and profiles together. The
full simulator and profiler rebuilt byte for byte. The full simulator also
passed the strict audio comparison with its pre-change build.
