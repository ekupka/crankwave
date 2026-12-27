# Crankwave browser audio performance

For traffic using game-controlled RPM, see the [full and light comparison](LIGHT.md).
It includes the worklet's JavaScript render path and a 12-voice test.

The simulation and its stereo output both run at 48 kHz. The audio budget is
2,667 µs per block of 128 frames. Timings exclude the audio device, worklet and
mixing overhead, and vary with machine load.

## Transport between the worklet and game

Each voice reports five numbers about 30 times per second. The dashboard
is a 40-byte view into the simulation's linear memory. Posting that view
directly clones its entire backing buffer, which was 16.25 MiB in 0.4.0.
That cost is invisible to the WASM benchmark and can stall the receiving
game thread during garbage collection.

Since 0.4.1 the worklet copies the values into a reusable, independent
40-byte buffer before posting. The port clones it synchronously. Keep the
simulation memory attached. The module test checks the received buffer
size after structured cloning, including in the installed package.

## Browser

[Crankwave Lab](http://127.0.0.1:8766/demo/performance.html) runs either renderer
or compares both at the same RPM and throttle. Select a current or legacy profile,
including aircraft. Normal stage times use a separate profiling build, with
timer overhead estimated for each cylinder or rotor face. Light reports total
render time only. The CPU cost of supplying RPM in a game is outside the test.

### [Legacy Muscle V8 reference](http://127.0.0.1:8766/demo/performance.html?legacy&engine=muscle-v8)

Headless Chrome on a Ryzen 7 7800X3D under Windows, Muscle V8, Outside microphone,
4,620 RPM, 80% throttle. After 256 warmup blocks the profiler timed 48 batches of
64 blocks. The percentile describes batch averages.

| Mean µs | 95th pct. µs | Budget used |
|---:|---:|---:|
| 94.8 | 99.8 | 3.56% |

A second run averaged 100.1 µs. These figures predate the split from
[Firing Order](https://github.com/Meenic/firing-order).

## Original 20 engines (legacy profiles)

These numbers were recorded before the catalog change. Today, `npm run perf` uses
the current profiles. The original run used Node 22.22.2 on the same processor.
Median µs per block at 70% of
redline and 80% throttle. The driving case runs the scripted demo.

| Engine | Median µs | Budget used |
|---|---:|---:|
| Muscle V8 | 90.91 | 3.41% |
| Boxer Four Turbo | 67.82 | 2.54% |
| Grand Prix V10 | 111.75 | 4.19% |
| Cruiser V-twin | 43.36 | 1.63% |
| Supercharged V8 | 102.16 | 3.83% |
| Flat-plane V8 | 92.70 | 3.48% |
| Exotic V10 | 101.92 | 3.82% |
| Grand Tourer V12 | 116.28 | 4.36% |
| Air-cooled Flat-six | 77.09 | 2.89% |
| Turbo Straight-six | 78.85 | 2.96% |
| Rally Five-cylinder | 78.51 | 2.94% |
| Hot Hatch Four | 54.79 | 2.05% |
| Twin-rotor Rotary | 67.36 | 2.53% |
| Superbike Four | 60.20 | 2.26% |
| Two-stroke Dirt Bike | 40.43 | 1.52% |
| Semi-truck Diesel | 74.79 | 2.80% |
| Radial Aircraft | 90.03 | 3.38% |
| Fighter-plane V12 | 148.64 | 5.57% |
| Fart Engine | 40.68 | 1.53% |
| 1.9 TDI | 65.43 | 2.45% |
| Muscle V8 driving | 95.85 | 3.59% |

## Sound compared with desktop C++

The desktop simulator takes two simulation steps per output frame, and this build
takes one. The tests held the V8 at 4,620 RPM and 80% throttle, swept it from 680 to
6,600 RPM and back over eight seconds, and compared the first six seconds of the demo
drive. Band changes are the largest absolute energy change across nine bands.

| Sweep RMS change | Band change, hold | Sweep | Drive |
|---:|---:|---:|---:|
| −0.163 dB | 4.208 dB | 4.151 dB | 3.664 dB |

The 308 Hz firing component was retained at fixed RPM. During the sweep the
12.8–24 kHz band was 4.15 dB above desktop. These metrics do not establish listener
preference. Free driving also varies in timing.
