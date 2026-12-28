# <img src="demo/mark.svg" alt="" width="32"> Crankwave

**From combustion to sound.**

Crankwave synthesizes engine audio in real time for 3D web games. It models
combustion, gas flow and exhaust pipes in C++ compiled to WebAssembly and
runs in an AudioWorklet. No audio samples or runtime dependencies.

Split from [Firing Order](https://github.com/Meenic/firing-order) by Meenic, a desktop
engine simulator. MIT licensed.

## Try it

[Start driving](https://ekupka.github.io/crankwave/) ·
[Studio](https://ekupka.github.io/crankwave/demo/) ·
[Garage](https://ekupka.github.io/crankwave/demo/garage.html) ·
[Lab](https://ekupka.github.io/crankwave/demo/performance.html)

### Run locally

```sh
npm start
```

Use Node 22. The WASM files are included, so there is nothing to build or install.

| Demo | What you can do |
|---|---|
| [Crankwave Drive](http://127.0.0.1:8766/demo/drive.html) | Drive by sound with a keyboard, controller or touch. |
| [Crankwave Studio](http://127.0.0.1:8766/demo/) | Tune engines, compare microphones and try the [legacy profiles](http://127.0.0.1:8766/demo/?legacy). |
| [Crankwave Garage](http://127.0.0.1:8766/demo/garage.html) | Search the current catalog and open an engine in Studio, Lab or Drive. |
| [Crankwave Lab](http://127.0.0.1:8766/demo/performance.html) | Compare Normal and Light render times for any current or legacy profile and export CSV. |

Drive, Studio and Lab accept a preset key in the URL. For example, you can
[drive the Kombi](http://127.0.0.1:8766/demo/drive.html?engine=vw-kombi-1500)
and select Studio to tune the same engine.

### Drive by sound

Choose a vehicle and press **Start engine**. In Automatic, hold the throttle to
pull away. In Manual, shift up from neutral into first. Release the throttle
to coast or hold the clutch to rev freely. Switching modes keeps your speed
and gear. Choosing another engine starts it at rest. The picker groups road
vehicles under **Current** and **Legacy** and skips propeller engines.
Try the [legacy Muscle V8](http://127.0.0.1:8766/demo/drive.html?legacy&engine=muscle-v8)
in Normal or Light mode.

| Action | Keyboard | Standard controller |
|---|---|---|
| Throttle / brake | W / S or ↑ / ↓ | RT / LT (analog) |
| Shift up / down in Manual | E / Q | RB / LB |
| Clutch in Manual | V | B |
| Toggle transmission | G | Y |
| Start / stop | F | A |
| Previous / next engine | ← / → | D-pad left / right |

Press a controller button to make it visible to the browser. You may need to
click Start engine once to enable audio. The guide follows the last input and
doubles as touch controls. Settings lets you change listening position, choose
km/h or mph, or turn off clutch assist to require the clutch for manual shifts.
The drivetrain still handles rev matching and protects against over-revving.
Switching to another tab stops the engine.

In **Settings → Engine quality**, **Normal** runs the full simulation.
**Light** uses the outside microphone and a simplified gearbox in the demo
to supply RPM. You can switch while driving and keep your speed and gear.
Switching back to Normal restores your listening position.

In Normal, try a gentle upshift in the Kombi, then accelerate hard in the
Ferrari 458. The Kombi lifts off the throttle and eases the clutch back in
as the revs fall. The Ferrari keeps the throttle open, cuts ignition briefly
and brings the spark timing back over the next few firings. On downshifts,
the drivetrain blips the throttle to match the lower gear before taking up
the load. Games using `drivetrain: true` get the same behavior.

### Compare renderers

Open **Lab** from Drive or Studio to test the selected profile at its stock
settings. The first run compares both renderers at 70% of redline and 80%
throttle. Choose a catalog and engine to run another profile, or set quality,
RPM and throttle and press **Run profile**. Both runs use the outside microphone.
The chart shows time per block, averaged over each batch. Normal also has a
15-stage breakdown. **Download CSV** exports the results and available stage estimates.

### Try it on a phone

On a trusted Wi-Fi network, start the server with your computer's LAN address.
For example, in PowerShell, replace the example IP with your Wi-Fi IPv4 address.

```powershell
$env:HOST = '192.168.1.102'
npm start
```

Open the printed Drive or Studio URL on the phone using the same Wi-Fi. In Drive,
press **Throttle** to start at 25%. Slide up to accelerate harder or down to ease
off. Travel scales with pedal height. A Bézier curve gives finer control near
idle and a stronger response near full throttle. Hold still to maintain pressure
and lift to coast. You can use the brake, clutch or shifter with another finger.
The same gesture works with a mouse. In Studio, pick an engine, then
tap Start engine or hold Gas to rev. Tap + to engage first gear or Auto for
automatic shifting. Release Gas to coast.

Use **Microphone** to compare Outside, Engine bay and Cabin. For a warm
idle, select **Free idle** with the pedal released. Try the Ducato in the
engine bay and the Scania R730 in the cabin.

Plain HTTP on a LAN usually has no AudioWorklet. Both demos can still
browse profiles and use ScriptProcessor for playback when available. This
runs on the main thread, so heavy UI activity can cause audio glitches.
Use trusted HTTPS for smoother playback or if the browser lacks this fallback.
The game API still requires AudioWorklet on HTTPS or localhost.

## Use it in a game

Install this checkout from your game directory with
`npm install --no-save ../crankwave`. Substitute the actual path to your
checkout if the directory has a different name. The package is private.

### Migrating from Engine Sound

Replace the `engine-sound` package specifier with `crankwave` and the
`engine-sound-assets` command with `crankwave-assets`. The old `EngineSounds`
export remains an alias for `Crankwave`. Copy the runtime assets again so
the worklet and loader agree on the processor name. Existing preset keys,
numeric IDs, voice controls and custom asset directories still work.

### Create a voice

```js
import {Crankwave} from 'crankwave';

const context = new AudioContext({sampleRate: 48000});   // required rate
const sounds = await Crankwave.load(context);

const engine = sounds.createVoice({preset: 'vw-kombi-1500'});
const panner = new PannerNode(context, {panningModel: 'HRTF'});
engine.output.connect(panner).connect(context.destination);

// Each game frame
engine.update({rpm: car.rpm, throttle: car.throttle});

// When the car leaves the scene
engine.dispose();
```

The default `mic` is `'outside'`. Pass `mic: 'engineBay'` or `mic: 'cabin'`
to `createVoice`, or call `engine.update({mic: 'cabin'})` to change the
listening position while the engine runs. Studio's Outside mixer controls
apply to the outside microphone.

Browsers keep audio suspended until the player clicks or presses a key. Call
`context.resume()` from that event.

With three.js, set the context before creating the listener:

```js
THREE.AudioContext.setContext(context);
const listener = new THREE.AudioListener();
camera.add(listener);

const sound = new THREE.PositionalAudio(listener);
sound.setNodeSource(engine.output);
carMesh.add(sound);
```

### Who owns the RPM

- **The game** (default): send `rpm` and `throttle` from your vehicle physics.
- **The simulation**: create a voice with `drivetrain: true`, send `throttle`,
  `brake` and `clutch`, and call `shift(1)` or `shift(-1)`. Read RPM, speed and gear
  from `engine.telemetry`.

### Crankwave Lite for traffic

Load the optional light renderer once to mix a full player engine with
lower-cost traffic voices in the same context. On a Ryzen 7 7800X3D, the
three test vehicles used 3.8% to 6.9% of the full renderer's CPU time on
the scripted drive in the Node worklet benchmark.

```js
const sounds = await Crankwave.load(context, {light: true});
const player = sounds.createVoice({preset: 'vw-kombi-1500'});
const bus = sounds.createVoice({preset: 'mercedes-of-1721', mode: 'light'});
player.output.connect(playerPanner);
bus.output.connect(busPanner);
bus.update({rpm: 1680, throttle: 0.8});
```

Light voices use the **outside** microphone and require game-controlled RPM.
They accept the same RPM, throttle, volume and disposal calls. They estimate
manifold pressure and omit the drivetrain. Choose the mode when creating a
voice. The default is always `'full'`, even with light assets loaded.

To defer the extra download, use the default `Crankwave.load(context)`
and call `await sounds.enableLight()` when the first nearby car appears.
Concurrent calls share the same download. If it fails, full voices keep
working and you can retry later.

Both catalogs support light mode. It requires WebAssembly SIMD. The first
light voice of each preset prepares its tone tables on the game thread.
Later voices reuse those tables and start with independent crank and noise
phases. See [how it works and the A/B benchmarks](docs/LIGHT.md).

### Cost

Each full voice simulates gas flow, combustion, pipes and drivetrain at 48 kHz,
and works out its own engine load. On a Ryzen 7 7800X3D the legacy Muscle V8
took about 3.6% of the audio budget per voice.
See [the measurements](docs/PERFORMANCE.md).

`sounds.presets` lists each engine's stable string `key`, numeric `id`, name, idle and redline.
Use either the key or the numeric ID in `createVoice`. For example, the Kombi
is `'vw-kombi-1500'` or `20` in the current catalog. Keys match manifest entries
exactly, including for inherited profiles. Unknown keys throw a `RangeError`.
[index.d.ts](src/index.d.ts) documents every option.

### Bundlers

For reproducible deployments, pin a Git commit or install a
tarball made with `npm pack` and keep it available to the build. The package
includes the compiled simulator. The game needs no Zig installation.

The worklet, WASM and JSON profiles are fetched at run time. With Vite, add
these npm scripts to the game, merging any existing hooks:

```json
{
  "scripts": {
    "assets:engines": "crankwave-assets public/crankwave",
    "predev": "npm run assets:engines",
    "prebuild": "npm run assets:engines"
  }
}
```

Use a dedicated generated directory and ignore it in Git. The command
copies the worklet and its imports, both catalogs, `wasm/physics.wasm` and
the optional light assets. It replaces matching files and leaves unrelated
files alone. Setting `light: true` fetches `wasm/light.wasm` and just the
selected catalog's parameter bank, `wasm/light.bin` or `wasm/light-legacy.bin`.
Rerun the asset command after editing linked runtime assets.
Deploy the directory alongside the
game and use a new URL for each release if caching assets as immutable.
Pass the directory URL with a trailing slash:

```js
await Crankwave.load(context, {baseUrl: './crankwave/'});
```

## Engine profiles

The default catalog has 37 engines, including the Mazda RX-7 FD, Scania V8,
classic cars, bikes, rental karts,
supercars, compact hatchbacks, everyday sedans, SUVs, light and heavy diesels
and three aircraft variants. The [listening guide](docs/PROFILES.md) gives the
sources and modeling assumptions.

**Existing games** can keep the original numeric IDs by loading
`await Crankwave.load(context, {legacy: true})`. This selects
[legacy_profiles/](src/engines/legacy_profiles/) instead of the current catalog.
For example, ID 0 selects the Chevrolet 350 HO by default and the Muscle V8 in
legacy mode. Open the [legacy Muscle V8 in Lab](http://127.0.0.1:8766/demo/performance.html?legacy&engine=muscle-v8)
to repeat the reference run at 4,620 RPM.

Each engine lives in one JSON file in [src/engines/](src/engines/).
[index.json](src/engines/index.json) lists their filenames without the extension.
The position in this list is the numeric preset ID used by `createVoice`. Append new
engines to keep existing IDs stable. Keep published filenames stable too,
since they define string keys.

For example, save the following as `src/engines/track-v8.json`, append
`"track-v8"` to `index.json` and reload Studio.

```json
{
  "name": "Track V8",
  "preset": "chevrolet-zz6",
  "blurb": "5.7 L small-block with a higher rev limit",
  "idle": 900,
  "redline": 7200,
  "crackle": 0
}
```

The optional `preset` in a profile names another entry in the manifest. The loader
resolves the full chain, then applies each engine's overrides. Parents can appear
later in the list. Zero and false are valid overrides. Arrays replace the entire
inherited array. Unknown fields, missing parents and cycles fail during
`Crankwave.load()`, before any voice starts.

For a standalone profile, provide a unique `name`, `cyl` and `exhaust`.
See [Chevrolet 350 HO](src/engines/chevrolet-350-ho.json) for a full layout and
[profiles.js](src/profiles.js) for the field names and defaults.

| Field | Format |
|---|---|
| `category`, `blurb` | Optional bench label and description |
| `kind` | `FourStroke` (default), `TwoStroke` or `Rotary` |
| `cyl` | One row per cylinder or rotor face. Each row contains firing angle in crank degrees, zero-based bank, header length in metres and an optional shared header ID. Omit the ID for a separate pipe. |
| `borePositions` | Optional array in `cyl` row order. Each value locates a bore along its bank from −1 to +1. Defaults to equal spacing in row order within each bank. A single bore defaults to 0. |
| `exhaust` | One row per section from collector to tip, used for each bank. Each row contains length in metres, diameter in metres, loss cutoff in Hz and gain from 0 to 1. |
| `block` | Three resonance frequencies in Hz |
| `rattleHz` | Gasoline [rattle response](docs/PROFILES.md#gasoline-rattle) in Hz. Lower values let slower burns excite more rattle. The default of 0 uses the third block mode. Four-stroke gasoline engines scale the strike response by the same frequency ratio. |
| `caseHz` | Optional crankcase resonance in Hz for four-stroke gasoline engines. Also enables a damped valve-seat response through the head cover. Defaults to 0 (off). |
| `burnDilution` | How strongly leftover exhaust gas [slows the burn](docs/PROFILES.md#idle-burn-on-the-bikes) on four-stroke gasoline engines, from 0 to 4. Higher values burn later at idle and leave more pressure for the exhaust. Defaults to 0, which keeps the original mild stretch. |
| `accessory` | Shaft power in W taken by the alternator. Raises the idle load, mostly on small engines. Defaults to 0. |
| `bodyHz` | Optional low structural resonance in Hz. Positive values enable a softer knock response and a pressure-driven thump on the mechanical mic. Defaults to 0 (off). |
| `panelHz` | Optional second body resonance in Hz. Requires `bodyHz`. Combustion excites the panel. On twin-bank diesels, cylinder pressure drives cab pitch and bending instead. |
| `shellHz` | Optional muffler casing resonance in Hz, driven by the pressure in its lining. |
| `shellMm` | Steel muffler wall thickness in mm. A positive value (at least 0.1) requires `shellHz` and models radiation from the moving wall. Zero keeps the original casing response. |
| `tipHighpassHz` | High-pass cutoff in Hz for the radiated tailpipe signal. Leaves pipe reflections and casing radiation unchanged. Defaults to 80. Set it to 0 to turn it off. |
| `blown`, `bov` | Induction type (`None`, `Turbo`, `Roots`) and valve (`None`, `BlowOff`, `Flutter`) |

JSON edits take effect the next time the module loads. The full renderer
recalibrates changed profiles as needed. Run `npm run calibrate` to cache
gains in `wasm/physics.wasm` and generate light parameters for new or changed
profiles. A light voice with no matching calibration will throw at creation.
Run `npm test` to verify both renderers. Neither command needs Zig.

The new casing fields change the packed profile format. Deploy the profile
loader, worklet, engine JSON and WASM assets together. See the
[low-speed measurements](docs/PROFILES.md#gasoline-idle-and-throttle-noise).

### Diesel injection

Diesels default to a single main injection. Optional pilots and a late
injection draw from the same fuel charge. Enter shares as fractions of the
total charge and timing in crank degrees relative to the main burn.
Split injection requires a main burn duration (`burnDur`) of 1–150°.

| Field | Meaning | Default |
|---|---|---:|
| `pilotShare` | Combined pilot fraction, 0 to 0.25 | 0 |
| `pilotSpacing` | Degrees between successive pilot and main starts, 3 to 20 | 8 |
| `twinPilot` | Split a positive pilot share 40/60 across two pilots | `false` |
| `lateShare` | Late fraction, 0 to 0.20 | 0 |
| `lateDelay` | Degrees after main start, 10 to 70 | 28 |

For example, `pilotShare: 0.10`, `twinPilot: true`, `pilotSpacing: 6`
and `lateShare: 0.04` start two pilots at −12° and −6°. They use 4%
and 6% of the fuel. The main burn uses 86% and the late burn starts at
+28° with the remaining 4%. Each event releases its share over time.
To restore a single injection on an inherited profile, set both shares
to zero and `twinPilot` to `false`.

The packed cylinder format has changed. Deploy the JS loader, worklet,
profiles and WASM together. Existing three- and four-value `cyl` rows
keep their meaning.

### Exhaust behavior

The loss cutoff and gain describe a reference pipe of 1 m length and 60 mm
diameter. The simulation scales the losses with length and bore. Gain below
0.95 also increases absorption per metre. Each section tracks gas and wall
temperature separately. The gas entering the headers heats the downstream
sections, changing travel time, impedance and radiation as the engine runs.
Voices start warm. The model estimates forward heat transport and uses the
local header temperature for gas returning through the exhaust valve.

A section at least 25% wider than the pipes on both sides acts as a
muffler. Gas flows through a perforated tube of the narrower bore, and the
rest of the casing holds a packed lining. The lining passes the lowest bass
and takes out the treble. A lower gain means denser packing, which absorbs
sound that an empty casing would reflect. The effect shifts as the exhaust
heats up.

At the open end, mean flow and vortex shedding reduce reflection. The
radiated signal follows the rate of change of volume flow. Treble leaves a
wide pipe in a beam, so less of it reaches a listener beside the car.

Gas rushing past the exhaust valves is turbulent. Its noise rises and falls
with each pulse and grows with the speed of the jet, so it is strong under
load and faint at idle. Above about 1 kHz it makes up most of the sound of a
silenced exhaust and keeps it from buzzing. Collectors and diameter changes
add a little more. `exNoise` scales both. Straight runs of equal bore add none.

The thermal coefficients, seat restriction, lining dimensions and turbulence
strength are estimates. [Comparisons with recordings](docs/PROFILES.md#exhaust-texture-and-silencing)
guided the last two.

The Kombi uses the optional panel and casing settings, which default to zero,
and its own tip cutoff. Keep the JS loader, profiles, worklet and WASM
on the same release. Version 0.4.0 uses the 0.3.0 profile format and changes
the simulation for all engines. With game-controlled RPM the flywheel can
speed up and slow down within each cycle while telemetry follows the game.
Cyclic torque drives the mounts. On engines with a body mode, unequal
header lengths also couple exhaust pressure into the structure.

## Layout

| Folder | Contents |
|---|---|
| `src/` | Public API, profile loader, WASM interface and worklet |
| `src/engines/` | Engine JSON files and preset order |
| `cpp/` | `physics.cpp`, the WASM interface, `physics/`, the simulation, and `light.cpp`, the traffic synthesizer |
| `wasm/` | Full and light WASM, light parameter banks and `profile.wasm` for the profiler only |
| `demo/` | Drive, Studio, Garage and Lab |
| `scripts/` | Build, gain calibration, local server and timing |
| `test/` | Checks for the module and every engine |
| `docs/` | Measurements and a snapshot of the presets |

## Deployment

Each push to `main` runs `npm test` on Node 22. When the tests pass, the
[Pages workflow](.github/workflows/pages.yml) publishes the demo and its
runtime assets to [GitHub Pages](https://ekupka.github.io/crankwave/).
The root opens Drive and preserves preset links such as
[the Kombi](https://ekupka.github.io/crankwave/?engine=vw-kombi-1500).
For finer Lab timing resolution, use the local server with `npm start`.

## Build and test

Building needs [Zig 0.13](https://ziglang.org/download/) on the PATH, or its location
in the `ZIG` environment variable.

```sh
npm run build
npm test
npm run perf
npm run bench:light
```

`npm run bench:light` compares CPU time and audio for the VW Kombi 1500,
Honda Super Cub C125 and Mercedes-Benz OF-1721. Play
`wav/light/comparison.wav` to hear each pair, full first. The audio comparison
also runs in `npm test`. Only the benchmark enforces the 10× CPU target.

`npm run test:package` packs and installs the library offline in a temporary
game, runs the asset command and tests both catalogs from the copied files
with a simulated browser audio host. It runs as part of `npm test`.

`npm test` also writes sweeps and drives to `wav/` for listening, including
`drive.wav` and `drive-light.wav` with a Ferrari 458 clutch launch, manual and
automatic shifts and braking in each mode, and `catalog.wav` with four seconds
per current engine. To compare two
builds, copy `wasm/` to `build/before`, rebuild, then run
`node scripts/perf.mjs --approx build/before wasm`. Leave out `--approx` to require
identical sound. Use builds with the same WASM interface and the same profiles.

### Acoustic checks

`npm run acoustics` also runs during `npm test`. Open `wav/exhaust.html`
beside `wav/exhaust.wav` for exhaust-only spectrograms and audio. Each Honda
Grom clip holds idle for two seconds, runs loaded for three, then coasts for
three. The straight pipe uses the stock profile's gain and total exhaust
length. To hear two builds in order, run
`npm run acoustics -- build/before wasm`. The uniform tube check uses a
separate 1 m pipe at 5,200 rpm. It compares level and first-difference
energy relative to signal energy, a brightness proxy. Small differences
remain from delay interpolation, filter approximation and thermal mixing.

For isolated checks, run `node scripts/tube-reference.mjs` to compare a
finite-volume tube with analytical pulse travel time and quarter-wave
resonance. This offline experiment assumes small signals and omits wall
losses and mean flow. To test the runtime components directly, compile
`zig c++ -std=c++17 -O2 -UNDEBUG test/acoustics.cpp -o build/acoustics.exe`
after building, then run `build/acoustics.exe`. It checks heating and
cooling, silencer volume and absorption, outlet reflection, radiation and
beaming, flywheel response, jet scaling and ideal nozzle mass flow.
