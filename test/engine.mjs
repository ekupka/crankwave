import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import {PhysicsEngine, catalog, configure, gainKey} from '../src/physics.js';
import {readBank, repetitions, prepareLight, steps, pedals, stride} from '../src/light.js';
import {loadProfiles} from '../scripts/profiles.mjs';
import {spectrum} from '../scripts/welch.mjs';
import {AutoDrive, driveCatalog, LightDrive} from '../demo/drive.js';
import {stageShares, summarize} from '../demo/profiling.js';
import {Controls, keys, readPad, ThrottleSlide} from '../demo/controls.js';
import {createCompatNode} from '../demo/compat.js';

const load = file => new WebAssembly.Module(readFileSync(new URL('../wasm/' + file, import.meta.url)));
const module = load('physics.wasm'), profile = load('profile.wasm');
assert.deepEqual(WebAssembly.Module.imports(module), []);
// Keep the original reference engines at the front for the desktop and profiler checks.
const legacy = await loadProfiles({legacy: true});
const current = await loadProfiles();
const light = load('light.wasm');
assert.deepEqual(WebAssembly.Module.imports(light), []);
const wasm = new WebAssembly.Instance(light).exports;
assert.equal(wasm.patches(1), 0);
assert.equal(wasm.coefficients(1), 0);
assert(wasm.patches(steps * pedals.length * stride) > 0);
assert(wasm.coefficients(36) > 0);
for (const [key, count] of [['vw-kombi-1500', 4], ['yamaha-mt-07', 1], ['lamborghini-huracan', 5]])
    assert.equal(repetitions(current.find(p => p.key === key)), count);
const bank = readFileSync(new URL('../wasm/light.bin', import.meta.url));
assert.throws(() => readBank(bank.subarray(0, -1)), /Invalid light model size/);
const model = readBank(bank).models.values().next().value;
assert.throws(() => prepareLight(current[0], model.subarray(0, -1)), /Invalid light parameters/);
const presets = catalog(module, [...legacy, ...current]);
const physics = {module, presets};
{
    const modern = {presets:presets.slice(legacy.length)};
    const original = {presets:presets.slice(0, legacy.length)};
    const engines = driveCatalog(modern, original);
    assert.equal(engines[0].preset.key, 'chevrolet-350-ho');
    assert.deepEqual(engines.map(e => e.preset.key),
        [...current, ...legacy].filter(p => !p.propeller).map(p => p.key));
    for (const entry of engines) {
        assert.equal(entry.physics, entry.legacy ? original : modern);
        assert.equal(entry.physics.presets[entry.id], entry.preset);
    }
}
const rx7 = current.find(p => p.key === 'mazda-rx-7');
assert.equal(rx7.kind, 'Rotary');
assert.equal(presets.find(p => p.key === rx7.key).firingsPerRev, 2);
// Each rotor fires once per shaft revolution through its own shared header.
assert.deepEqual([...rx7.cyl].sort((a, b) => a[0] - b[0]).map(([angle, , , header]) => [angle, header]),
    [[0, 0], [180, 1], [360, 0], [540, 1], [720, 0], [900, 1]]);
mkdirSync('wav', {recursive: true});

function waveFile(frames, rate) {
    const wav = Buffer.alloc(44 + frames * 4);
    wav.write('RIFF');
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(2, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 4, 28);
    wav.writeUInt16LE(4, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(frames * 4, 40);
    return wav;
}

for (let id = 0; id < 4; ++id) {
    const {idle, redline} = presets[id];
    const drive = new AutoDrive(presets[id]);
    const replay = new AutoDrive(presets[id]);
    for (let frame = 1; frame <= 1800; ++frame) {
        assert.equal(drive.advance(frame / 60), frame === 1800);
        assert(drive.rpm >= idle && drive.rpm <= redline);
        if (frame === 840) {
            replay.advance(14);
            assert.deepEqual(drive, replay);
            assert(drive.gear >= 3);
        }
        if (frame === 855) assert.equal(drive.gear, replay.gear - 1);
        if (frame === 1440) assert(drive.brake > 0);
    }
    assert.equal(drive.speed, 0);
    assert.equal(drive.gear, 0);
    assert.equal(Math.round(drive.rpm), idle);
}

for (const preset of presets.slice(legacy.length)) {
    if (preset.prop) continue;
    const drive = new AutoDrive(preset);
    for (let frame = 1; frame <= 1800; ++frame) {
        drive.advance(frame / 60);
        assert(drive.rpm >= preset.idle && drive.rpm <= preset.redline, preset.name);
        assert(drive.gear >= 0 && drive.gear <= preset.gears, preset.name);
    }
}

// Sweep and drive the V8. Pin the 0.4.0 outlet model at a fixed operating point.
const rate = 48000;
for (const label of ['sweep', 'desktop', 'reference']) {
    const v8 = new PhysicsEngine(physics);
    const v = v8.engine;
    const frames = rate * (label === 'desktop' ? 30 : label === 'reference' ? 5 : 8);
    const wav = waveFile(frames, rate);
    const steady = new Float32Array(rate);
    let sum = 0, gear = 0, speed = 0;
    for (let pos = 0; pos < frames; pos += 128) {
        const t = pos / frames;
        if (label === 'desktop') v.controls(-1, 0, 0, 0, 0, 0);
        else if (label === 'reference') v.controls(4620, +(pos < 3 * rate), 0, 0, 0, 0);
        else v.controls(680 + 5920 * Math.sin(Math.PI * t) ** 2, t < 0.5 ? 0.95 : 0.05, 0, 0, 0, 0);
        v.render(128);
        v.telemetry();
        gear = Math.max(gear, v8.dash[2]);
        speed = Math.max(speed, v8.dash[1]);
        for (let i = 0; i < 256; ++i) {
            const x = v8.stereo[i];
            assert(Number.isFinite(x) && Math.abs(x) < 1);
            if (pos >= 2 * rate && pos < 3 * rate) {
                sum += x * x;
                steady[pos - 2 * rate + (i >> 1)] += 0.5 * x;
            }
            const fade = Math.min(1, (frames - pos - (i >> 1)) / (rate * 0.1));
            wav.writeInt16LE(Math.round(32767 * x * fade), 44 + pos * 4 + i * 2);
        }
    }
    const rms = Math.sqrt(sum / (2 * rate));
    console.log(label, 'RMS', rms, 'top gear', gear, 'km/h', speed);
    assert(rms > 0.01);
    if (label === 'reference') {
        assert(Math.abs(rms - 0.14525524) < 0.003);
        // The flywheel may ripple within each cycle but must not drift
        // away from commanded RPM. Check the firing line against its neighbors.
        const hz = 4620 * 8 / 120;
        assert(tonePower(steady, hz) > 100 * Math.max(tonePower(steady, hz-3), tonePower(steady, hz+3)));
    } else writeFileSync('wav/' + label + '-v8.wav', wav);
    if (label === 'desktop') assert(gear >= 3 && speed > 80);
}

// Exercise the live worklet with engine changes, tuning, driving and the demo.
globalThis.sampleRate = rate;
globalThis.AudioWorkletProcessor = class { port = {}; };
let Processor;
globalThis.registerProcessor = (_, implementation) => { Processor = implementation; };
await import('../src/worklet.js');
const stereo = [new Float32Array(128), new Float32Array(128)];
const tune = p => [1,.55,.8,.6,1,.3,173,191,.16,.8,.55,1.15,.6,30,2600,...p.defaults,900,100,1.6];
let controls = {id: 0, rpm: 3000, gas: 0.6, revision: 0};
const live = new Processor({processorOptions: {physics, controls}});
live.port.postMessage = data => assert(data.every(Number.isFinite));
const tuning = tune(presets[0]);
tuning[0] = 0.5;
for (const change of [{}, {revision: 1, tuning}, {driving: true, kmh: 0, gear: 0}, {demo: true}, {demo: false},
                      {driving: false}, {id: 1, rpm: 4000, revision: 2, tuning: tune(presets[1])},
                      {id: 2, rpm: 9000, tuning: tune(presets[2])}]) {
    const last = stereo.map(ch => ch[127]), {synth} = live.renderer;
    controls = {...controls, ...change};
    live.port.onmessage({data: controls});
    assert.equal(live.renderer.synth === synth, !change.id);
    for (let i = 0; i < 100; ++i) {
        assert(live.process([], [stereo]));
        // Engine and tuning changes must not click.
        if (!i && (change.revision || change.id)) for (let ch = 0; ch < 2; ++ch)
            assert(Math.abs(stereo[ch][0] - last[ch]) < 1e-6);
        for (const ch of stereo) assert(ch.every(x => Number.isFinite(x) && Math.abs(x) <= 1));
    }
    assert(stereo[0].some(x => x !== 0));
}
live.port.onmessage({data: null});
assert.equal(live.process([], [stereo]), false);

// Linear pedal travel drives a progressive throttle, independent of event rate.
{
    const driver = new Controls();
    driver.automatic = false;
    const slide = new ThrottleSlide(200, 120);
    assert.equal(slide.gas, .25);
    assert.deepEqual(driver.set(1, {gas:slide.gas}), ['gas']);
    driver.set(2, {clutch:1});
    const move = y => {
        slide.move(y);
        return driver.set(1, slide.gas ? {gas:slide.gas} : {});
    };
    assert.deepEqual(move(188), []);
    assert.equal(slide.position, .5);
    assert.equal(driver.pedals.gas, .34375);
    move(158);
    const direct = new ThrottleSlide(200, 120);
    direct.move(158);
    assert.equal(driver.pedals.gas, direct.gas);
    move(0);
    assert.equal(driver.pedals.gas, 1);
    move(30);
    assert.equal(driver.pedals.gas, .6328125);
    move(200);
    assert.equal(driver.pedals.gas, 0);
    move(170);
    assert.equal(driver.pedals.gas, .1328125);
    driver.set('KeyW', {gas:1});
    driver.set('KeyW', {});
    assert.equal(driver.pedals.gas, .1328125);
    driver.set(1, {});
    assert.equal(driver.pedals.gas, 0);
    assert.equal(driver.pedals.clutch, 1);
}

// Drive the same worklet as the interactive dashboard, including a clutch-in
// launch, an assisted shift, an automatic upshift and a full stop.
{
    const driver = new Controls();
    assert.equal(keys.get('KeyF'), 'ignition');
    assert.equal(keys.get('KeyE'), 'up');
    assert.equal(keys.get('KeyQ'), 'down');
    const buttons = Array.from({length:17}, () => ({pressed:false, value:0}));
    buttons[7].value = .65;
    buttons[5].pressed = true;
    const pad = readPad({buttons});
    assert.deepEqual(pad, {gas:.65, up:1});
    assert.deepEqual(driver.set('pad', pad), ['gas', 'up']);
    assert.deepEqual(driver.set('pad', pad), []); // a held bumper shifts once
    assert.equal(driver.canShift, false);
    driver.set('KeyW', {[keys.get('KeyW')]:1});
    assert.equal(driver.pedals.gas, 1);
    driver.set('KeyW', {});
    assert.equal(driver.pedals.gas, .65);
    driver.clear();
    assert.equal(driver.pedals.gas, 0);

    driver.automatic = driver.assist = false;
    assert.equal(driver.canShift, false);
    const id = presets.findIndex(p => p.key === 'ferrari-458-italia');
    const state = () => ({id, driving:true, rpm:presets[id].idle, kmh:0, gear:0, mic:0, ...driver.pedals});
    const car = new Processor({processorOptions:{physics, controls:state()}});
    let dash, pos = 0;
    car.port.postMessage = data => { dash = data; };
    const wav = waveFile(rate * 12, rate);
    function drive(seconds, pedals, shift = 0) {
        driver.set('pad', pedals);
        car.port.onmessage({data:state()});
        if (shift) {
            assert(driver.canShift);
            car.port.onmessage({data:{shift}});
        }
        for (let block = 0; block < seconds * rate / 128; ++block) {
            assert(car.process([], [stereo]));
            for (let i = 0; i < 128; ++i, ++pos)
                for (let ch = 0; ch < 2; ++ch)
                    wav.writeInt16LE(Math.round(32767 * stereo[ch][i]), 44 + pos * 4 + ch * 2);
        }
        assert(dash.every(Number.isFinite));
    }
    drive(1, {});
    drive(1, {clutch:1, gas:.45}, 1);
    assert.equal(dash[2], 1);
    assert(dash[0] > 2000 && dash[1] < 1);
    drive(2, {gas:1});
    assert(dash[1] > 25);
    driver.assist = true;
    drive(1, {gas:1}, 1);
    assert.equal(dash[2], 2);
    driver.automatic = true;
    drive(3, {gas:1, clutch:1});
    assert.equal(driver.pedals.clutch, 0);
    assert(dash[2] >= 3);
    drive(4, {brake:1});
    assert(dash[1] < 2);
    writeFileSync('wav/drive.wav', wav);
}

// Normal: sample the manual gearbox every 10 ms. RPM per km/h tracks the
// engaged ratio even when the car gains speed during a shift.
function rollingShift(key) {
    const id = presets.findIndex(p => p.key === key);
    const {top, spread, redline} = presets[id];
    const {engine, dash} = new PhysicsEngine(physics, id);
    const firstLimit = top / spread;
    function advance(ticks) {
        for (let i = 0; i < ticks; ++i) engine.render(480);
        engine.telemetry();
        assert(dash.every(Number.isFinite) && dash[1] > 0, key);
        return dash[0] / dash[1];
    }
    engine.engage(.7 * redline, .7 * firstLimit, 1);
    engine.controls(0, .15, 0, 0, 0, 0);
    const first = advance(20);
    const pressure = dash[3];
    assert.equal(dash[2], 1, key);
    engine.shift(1);
    let ticks = 0;
    while (dash[2] === 1 && ticks < 100) {
        advance(1);
        ++ticks;
    }
    assert.equal(dash[2], 2, key);
    // On a gentle Kombi shift, selecting second leaves the engine unloaded
    // for a moment. It should still be losing revs as the clutch takes up.
    const during = advance(20), unloaded = dash[3];
    const second = advance(80);
    if (key === 'vw-kombi-1500') {
        assert(during > second * 1.12 && during < first, 'progressive clutch take-up');
        assert(unloaded < pressure * .65 && dash[3] > 2 * unloaded, 'lift and power recovery');
    }
    assert(second < .9 * first, key + ' upshift');
    engine.shift(-1);
    assert(advance(10) > 1.06 * second, key + ' rev-matching blip');
    assert(Math.abs(advance(100) / first - 1) < .08, key + ' downshift');
    assert.equal(dash[2], 1, key);

    engine.controls(0, 1, 0, 1, 0, 0);
    advance(15);
    const speed = dash[1];
    engine.shift(1);
    assert(advance(100) > 1.25 * second && dash[1] <= speed * 1.02, key + ' clutch held');
    assert.equal(dash[2], 2, key);

    const fast = 1.15 * firstLimit;
    engine.engage(fast * second, fast, 2);
    engine.controls(0, .15, 0, 0, 0, 0);
    advance(20);
    assert(dash[1] > firstLimit && dash[0] < redline, key);
    engine.shift(-1);
    for (let i = 0; i < 100; ++i) {
        advance(1);
        assert.equal(dash[2], 2, key + ' over-rev protection');
    }
    return ticks;
}
assert(rollingShift('vw-kombi-1500') > 1.5 * rollingShift('ferrari-458-italia'),
    'classic upshift should take longer than a quick shift');

// Light uses external RPM. Replay a launch and shift with the same controls as Drive.
{
    const spec = current.find(p => p.key === 'ferrari-458-italia');
    const preset = presets.find(p => p.key === spec.key);
    const {idle, redline, count, firingsPerRev} = preset;
    const data = readBank(bank).models.get(gainKey(preset));
    const rig = {module:light, light:{...prepareLight(spec, data), idle, redline, count, firingsPerRev}, seed:0};
    const car = new Processor({processorOptions:{physics:rig, controls:{rpm:idle, gas:0}}});
    const drive = new LightDrive(preset, [idle, 0, 0]);
    car.port.postMessage = dash => assert.equal(dash[0], Math.fround(drive.rpm));
    const driver = new Controls();
    driver.automatic = false;
    const wav = waveFile(rate * 12, rate);
    let pos = 0;
    function advance(seconds, pedals) {
        driver.set('pad', pedals);
        for (let frame = 0; frame < seconds * 75; ++frame) {
            drive.advance(1/75, driver.pedals);
            assert(drive.rpm >= idle && drive.rpm <= redline);
            car.port.onmessage({data:{rpm:drive.rpm, gas:drive.gas}});
            for (let block = 0; block < 5; ++block) {
                assert(car.process([], [stereo]));
                for (let i = 0; i < 128; ++i, ++pos)
                    for (let ch = 0; ch < 2; ++ch)
                        wav.writeInt16LE(Math.round(32767 * stereo[ch][i]), 44 + pos * 4 + ch * 2);
            }
        }
    }
    advance(1, {});
    drive.shift(1);
    advance(1, {clutch:1, gas:.45});
    assert(drive.rpm > 2000 && drive.speed === 0);
    advance(2, {gas:1});
    assert(drive.speed > 25 && drive.gear === 1);
    drive.shift(1);
    advance(1, {gas:1});
    assert.equal(drive.gear, 2);
    driver.automatic = true;
    advance(3, {gas:1});
    assert(drive.gear >= 3);
    advance(4, {brake:1});
    assert.equal(drive.speed, 0);
    assert(wav.subarray(44).some(x => x !== 0));
    writeFileSync('wav/drive-light.wav', wav);
}

// A LAN HTTP callback spans four WASM buffers. Compare with worklet blocks.
const compat = createCompatNode({sampleRate: rate, createScriptProcessor: () => ({})}, physics, controls);
const reference = new Processor({processorOptions: {physics, controls}});
let reports = 0;
compat.port.onmessage = ({data}) => { assert(data.every(Number.isFinite)); reports++; };
reference.port.postMessage = () => {};
const channels = [new Float32Array(2048), new Float32Array(2048)];
for (const id of [controls.id, legacy.length]) {
    const data = {...controls, id, tuning: tune(presets[id])};
    compat.port.postMessage(data);
    reference.port.onmessage({data});
    compat.onaudioprocess({outputBuffer: {getChannelData: i => channels[i]}});
    for (let offset = 0; offset < 2048; offset += 128) {
        reference.process([], [stereo]);
        stereo.forEach((ch, i) => assert.deepEqual(channels[i].subarray(offset, offset + 128), ch));
    }
}
assert.equal(reports, 2);
compat.port.postMessage(null);
assert.equal(compat.onaudioprocess, null);

const check = new WebAssembly.Instance(module).exports;
check._initialize();
const [stored] = WebAssembly.Module.customSections(module, 'gains');
const cached = JSON.parse(new TextDecoder().decode(stored));
assert.equal(new Set(presets.map(p => p.name)).size, presets.length);
for (const [id,p] of presets.entries()) {
    configure(check, p);
    assert.deepEqual(cached[gainKey(p)], Array.from(p.gains), p.name + ' needs calibration');
    const gains = check.calibrate(); // Can grow WASM memory.
    assert.deepEqual(p.gains, new Float64Array(check.memory.buffer, gains, 3), p.name);
    const original = new PhysicsEngine(physics,id);
    const adjusted = new PhysicsEngine(physics,id);
    const tuning = [1,.55,.8,.6,1,.3,173,191,.16,.8,.55,1.15,.6,30,2600,...p.defaults,900,100,1.6];
    const control = {rpm:p.redline*.7,gas:1,revision:1};
    original.controls(control);
    adjusted.controls({...control,tuning});
    const wav = waveFile(48000,48000);
    let peak = 0;
    for (let n=0;n<375;n++) {
        original.engine.render(128);
        adjusted.engine.render(128);
        assert.deepEqual(original.stereo,adjusted.stereo,p.name);
        for (let j=0;j<256;j++) {
            const x = adjusted.stereo[j];
            peak = Math.max(peak,Math.abs(x));
            wav.writeInt16LE(Math.round(x*32767),44+n*512+j*2);
        }
    }
    assert(peak > .01 && peak < 1,p.name);
    const filename = id < legacy.length ? 'legacy-' + (id + 1) : 'engine-' + (id - legacy.length + 1);
    writeFileSync('wav/' + filename + '.wav', wav);
    tuning[11] = 0;
    adjusted.controls({...control,tuning,revision:2});
    adjusted.engine.render(128);
    assert(adjusted.stereo.subarray(0,256).every(x => x === 0));
}
console.log('Verified all', presets.length, 'presets and Studio defaults');

// One four-second slot per current engine, in bench order. Sweep up under load,
// then lift off and fade to silence before the next engine starts.
const slot = 4 * rate;
const sampler = waveFile(slot * current.length, rate);
for (const [i, p] of current.entries()) {
    const v = new PhysicsEngine(physics, legacy.length + i);
    for (let pos = 0; pos < slot; pos += 128) {
        const t = Math.min(1, Math.max(0, (pos / rate - 0.4) / 3.35));
        const rpm = p.idle + (p.redline - p.idle) * Math.sin(t * Math.PI) ** 2;
        v.engine.controls(rpm, t === 0 ? 0 : t < 0.5 ? 0.95 : 0.05, 0, 0, 0, 0);
        v.engine.render(128);
        for (let j = 0; j < 256; ++j) {
            const frame = pos + (j >> 1);
            const fade = Math.min(1, frame / 2400, Math.max(0, slot - frame - 4800) / 7200);
            const sample = v.stereo[j];
            assert(Number.isFinite(sample) && Math.abs(sample) <= 1, p.name);
            sampler.writeInt16LE(Math.round(32767 * sample * fade), 44 + (i * slot + pos) * 4 + j * 2);
        }
    }
}
writeFileSync('wav/catalog.wav', sampler);

// At idle, a strong sub-bass fundamental alone can hide missing firing pulses.
// Compare the two main bass harmonics in the outside mic (see docs/PROFILES.md).
function tonePower(samples, hz) {
    let re = 0, im = 0;
    for (let i = 0; i < samples.length; ++i) {
        const phase = 2 * Math.PI * hz * i / rate;
        re += samples[i] * Math.cos(phase);
        im += samples[i] * Math.sin(phase);
    }
    return re * re + im * im;
}

// Two passes each of high- and low-pass filtering.
function bandpass(samples, from, to) {
    const band = samples.slice();
    for (const hz of [from, from, to, to]) {
        const a = 1 - Math.exp(-2 * Math.PI * hz / rate);
        let low = 0;
        for (let i = 0; i < band.length; ++i) {
            low += a * (band[i] - low);
            band[i] = hz === from ? band[i] - low : low;
        }
    }
    return band;
}

// Check both the midrange level and the gaps between 3 ms bursts.
function checkPulses(samples, name) {
    const band = bandpass(samples, 160, 1200);
    const energy = x => x.reduce((sum, s) => sum + s*s, 0);
    const width = 0.003 * rate, bins = [];
    for (let i = 10 * width; i + width <= band.length; i += width)
        bins.push(energy(band.subarray(i, i + width)));
    bins.sort((a,b) => a-b);
    const range = 10 * Math.log10(bins[Math.floor(.95*bins.length)] / bins[Math.floor(.1*bins.length)]);
    const level = 10 * Math.log10(energy(band) / energy(samples));
    assert(level > -9.5 && range > 7 && range < 19, name + ' midrange level/contrast ' + [level, range]);
}

function steady(id, rpm, gas, mic = 0, rig = physics) {
    const v = new PhysicsEngine(rig, id);
    v.controls({rpm, gas, mic});
    const samples = new Float32Array(2 * rate);
    for (let pos = -2 * rate; pos < samples.length; pos += 128) {
        v.engine.render(128);
        if (pos < 0) continue;
        for (let j = 0; j < 128; ++j)
            samples[pos+j] = (v.stereo[2*j] + v.stereo[2*j+1]) * 0.5;
    }
    return samples;
}

// Compare clatter to the bass independently of automatic gain. Fold
// first-difference energy by firing interval to reject steady hiss.
function clatterDb(samples) {
    const {band} = spectrum(samples, rate);
    return 10 * Math.log10(band(1000, 4000) / band(20, 160));
}

function checkClatter(samples, firing, name) {
    const level = clatterDb(samples);
    const bins = new Float64Array(16);
    for (let i = 1; i < samples.length; ++i) {
        const phase = (i * firing / rate) % 1;
        bins[Math.floor(phase * bins.length)] += (samples[i] - samples[i-1]) ** 2;
    }
    const depth = 10 * Math.log10(Math.max(...bins) / Math.min(...bins));
    assert(level > -5.5 && level < 7 && depth > 6 && depth < 18,
        name + ' idle clatter level/depth ' + [level, depth]);
}

for (const id of [14, 15, 16, 17, 3, 4, 20, 25, 26, 27]) {
    const p = current[id];
    const rpm = id === 3 ? 710 : p.idle;
    const samples = steady(legacy.length + id, rpm, 0);
    const firing = rpm * p.cyl.length / 120;
    const order = p.diesel ? 2 : 3;
    const db = 10 * Math.log10(tonePower(samples, order * firing) / tonePower(samples, (order-1) * firing));
    console.log(p.name, 'idle harmonic balance (dB)', db.toFixed(1));
    assert(db > -4 && db < 9, p.name);
    checkPulses(samples, p.name);
    if (p.diesel) checkClatter(samples, firing, p.name);
}

// Warm idle, outside mic. Keep the 1–4 kHz tail below the firing bass
// while retaining some mechanical texture on the single and flat-four.
// A recorded 125 cc bike idles at -6.2 dB (see docs/PROFILES.md).
for (const [key, min, max] of [
    ['fiat-punto-1200', -25, -17],
    ['toyota-corolla-le', -26, -18],
    ['honda-grom', -12, -4],
    ['vw-beetle-1200', -11, -4],
]) {
    const id = presets.findIndex(p => p.key === key);
    const db = clatterDb(steady(id, presets[id].idle, 0));
    assert(db > min && db < max, key + ' idle clatter (dB) ' + db);
}

// A single has long firing gaps. Keep a distinct beat without dropping
// back to isolated clicks. Use the same 3 ms windows as the flat-fours.
for (const key of ['honda-cg-160', 'honda-super-cub', 'honda-grom']) {
    const id = presets.findIndex(p => p.key === key);
    checkPulses(steady(id, presets[id].idle, 0), key);
}

// At idle the bikes used to end each burn below atmospheric pressure. The
// exhaust gulped, then returned one tall spike. A slow burn blows down
// outward, and real singles swing about evenly both ways.
for (const key of ['honda-cg-160', 'honda-super-cub', 'honda-grom', 'honda-gx390-kart', 'yamaha-mt-07', 'honda-cb750']) {
    const id = presets.findIndex(p => p.key === key), p = presets[id];
    const v = new PhysicsEngine(physics, id), tuning = tune(p);
    tuning[1] = tuning[2] = tuning[3] = 0;                     // exhaust only, no room
    v.controls({rpm: p.idle, gas: 0, tuning, revision: 1});
    let square = 0, cube = 0, n = 0;
    for (let pos = -2 * rate; pos < 2 * rate; pos += 128) {
        v.engine.render(128);
        if (pos < 0) continue;
        for (let j = 0; j < 128; ++j, ++n) {
            const s = v.stereo[2*j] + v.stereo[2*j+1];
            square += s*s; cube += s*s*s;
        }
    }
    const skew = cube / n / (square / n) ** 1.5;
    assert(skew > -1.3 && skew < 0.9, key + ' idle exhaust pulse is one-sided ' + skew);
}

// A partially open throttle used to bypass the inlet and dominate the
// treble on the V10. Still require some broadband exhaust texture.
{
    const id = presets.findIndex(p => p.key === 'grand-prix-v10');
    const {band} = spectrum(steady(id, 8000, 0.2), rate);
    const hiss = 10 * Math.log10(band(8000, 16000) / band(200, 1600));
    assert(hiss > -30 && hiss < -19, 'V10 part-throttle treble (dB) ' + hiss);
}

// A body mode changes knock and calibration, but should not restore
// the large high-frequency rattle of a flexible air-cooled engine.
for (const key of ['fiat-punto-1200', 'toyota-corolla-le']) {
    const p = current.find(p => p.key === key);
    const rig = {module, presets: catalog(module, [p, {...p, bodyHz: 78}])};
    const power = id => spectrum(steady(id, p.idle, 0, 0, rig), rate).band(1000, 4000);
    const rise = 10 * Math.log10(power(1) / power(0));
    assert(rise < 4.5, key + ' body mode raised idle rattle by ' + rise + ' dB');
}

// Matched operating points from the Ducato and Scania recordings.
const ducato = presets.findIndex(p => p.key === 'fiat-ducato-23-multijet');
const bay = steady(ducato, 806, 0, 1), cabin = steady(ducato, 800, 0, 2);
assert(Math.abs(clatterDb(bay) - 2.2) < 2, 'Ducato open-bay clatter');
assert(Math.abs(clatterDb(cabin) + 20.1) < 4, 'Ducato cabin isolation');
assert(tonePower(bay, 5 * 806/30) > tonePower(bay, 2 * 806/30));
assert(tonePower(cabin, 2 * 800/30) > 10 * tonePower(cabin, 800/30));
// With the governor out of idle fuel, a lift must let the head die away.
assert(clatterDb(steady(ducato, 1320, .25)) > clatterDb(steady(ducato, 1320, 0)) + 10);

// Match gains and seeds so the first changed sample locates the first
// changed burn. At 800 rpm, eight crank degrees take about 80 samples.
{
    const van = current.find(p => p.key === 'fiat-ducato-23-multijet');
    const pilot = {...van, pilotShare: .08, pilotSpacing: 8, lateShare: 0};
    const main = {...pilot, pilotShare: 0};
    const variants = catalog(module, [main, pilot, {...pilot, twinPilot: true}, {...main, lateShare: .04}]);
    const [single, one, two, late] = variants.map(p => {
        const v = new PhysicsEngine({module, presets: [{...p, gains: variants[0].gains}]});
        v.controls({rpm: 800, gas: 0, mic: 1});
        const left = new Float32Array(4096);
        for (let i = 0; i < left.length; i += 128) {
            v.engine.render(128);
            for (let j = 0; j < 128; j++) left[i+j] = v.stereo[2*j];
        }
        return left;
    });
    // A late shot takes fuel out of the main, so it first differs there.
    const onset = x => single.findIndex((s, i) => Math.abs(x[i] - s) > 1e-5);
    const start = onset(late);
    assert(onset(two) > 0 && Math.abs(start - onset(two) - 160) < 15, 'first of two pilots');
    assert(onset(one) > 0 && Math.abs(start - onset(one) - 80) < 10, 'single pilot');
}

for (const key of ['scania-v8-open-pipe', 'scania-r730', 'semi-truck-diesel', '1-9-tdi']) {
    const id = presets.findIndex(p => p.key === key);
    const {name, idle, firingsPerRev} = presets[id];
    checkClatter(steady(id, idle, 0), idle * firingsPerRev / 60, name);
}
const scania = presets.findIndex(p => p.key === 'scania-r730');
// At the old 2.4x idle cutoff, the bay should still pick up the 1290 Hz
// head mode under load. Compare with coasting at the same crank speed.
const headPower = samples => spectrum(samples, rate).band(1000, 1800);
const loadedBay = steady(scania, 1344, .35, 1);
assert(headPower(loadedBay) > 5 * headPower(steady(scania, 1344, 0, 1)), 'R730 running-speed combustion clatter');
// At 1,344 rpm both idle governors supply zero fuel. Changing the idle
// target alone must not change the sound at the same RPM and load.
const highIdle = {...current.find(p => p.key === 'scania-r730'), idle: 800};
assert.deepEqual(loadedBay, steady(0, 1344, .35, 1, {module, presets: catalog(module, [highIdle])}),
    'R730 combustion sound depends on the idle setting under load');
// At 1,680 rpm the second crank order passes through the 56 Hz body mode.
assert(clatterDb(steady(scania, 1680, .9, 2)) > -31, 'R730 cab resonance masks the engine');
const cab = steady(scania, 560, 0, 2);
assert(Math.abs(clatterDb(cab) + 23.7) < 4, 'R730 cabin isolation');
for (const hz of [28, 56]) assert(tonePower(cab, hz) > tonePower(cab, 560 / 15));
// Equal headers cancel the exhaust moment, but the cylinder pressure
// still excites cab pitch and bending through the inherited bore layout.
const road = current.find(p => p.key === 'scania-r730');
const equalHeaders = {...road, cyl: road.cyl.map(([angle, bank]) => [angle, bank, .5])};
const equalCab = steady(0, 560, 0, 2, {module, presets: catalog(module, [equalHeaders])});
for (const hz of [28, 56]) assert(tonePower(equalCab, hz) > tonePower(equalCab, 560 / 15));
// Cabin peaks move with the pressure cycles, even away from resonance.
const faster = steady(scania, 600, 0, 2);
for (const hz of [30, 60]) assert(tonePower(faster, hz) > 100 * tonePower(faster, hz * 560 / 600));

// The Kombi's unequal headers excite one pulse per revolution. Under load
// that used to mask the two firings per revolution as the block and tip
// cancelled. At idle the second harmonic should carry above the sub-bass.
const kombi = presets.findIndex(p => p.key === 'vw-kombi-1500');
for (const [rpm, gas] of [[800, 0], [1800, 0.5], [1950, 1], [2100, 0.2]]) {
    const samples = steady(kombi, rpm, gas);
    const hz = rpm / 30 * (gas ? 1 : 2);
    const db = 10 * Math.log10(tonePower(samples, hz) / tonePower(samples, hz / 2));
    assert(db > 3, `Kombi at ${rpm} rpm, pedal ${gas}: ${db} dB above half frequency`);
    if (gas) assert(tonePower(samples, hz) > tonePower(samples, 2 * hz),
        `Kombi at ${rpm} rpm: the second harmonic masks the firing line`);
}

// The worst historical failure was an uneven-firing twin through a merged
// exhaust, so validate it directly: the Cruiser V-twin (legacy) fires 315 deg
// apart and the Yamaha MT-07 (current 7) 270 deg. Even spacing concentrates
// all energy at multiples of the firing rate, so the half-order at 1.5 x
// firing must stay far above the even-firing floor; the same engine doctored
// to fire at 360 deg measures -32 dB here.
for (const id of [3, legacy.length + 7]) {
    const p = presets[id];
    const samples = steady(id, p.idle, 0);
    const firing = p.idle * p.count / 120;
    const db = 10 * Math.log10(tonePower(samples, 1.5 * firing) / tonePower(samples, firing));
    console.log(p.name, 'uneven firing half-order (dB)', db.toFixed(1));
    assert(db > -5 && db < 15, p.name);
}

// Release the crank in neutral. Average over many firings so singles and
// uneven firing orders can vary in speed within a cycle.
for (const [id,p] of presets.entries()) {
    const v = new PhysicsEngine(physics, id);
    v.controls({rpm: 0, gas: 0});
    let sum = 0;
    for (let block = 0; block < 5*375; ++block) {
        v.engine.render(128);
        v.engine.telemetry();
        if (block >= 3*375) sum += v.dash[0];
    }
    const rpm = sum / (2*375);
    assert(Math.abs(rpm - p.idle) < 0.08 * p.idle, p.name + ' idle ' + rpm);
}

for (const [id,p] of presets.entries()) {
    assert(p.gains.every(x=>Number.isFinite(x) && x>0),p.name);
    const synth = new PhysicsEngine(physics,id);
    synth.engine.controls(.7*p.redline,.8,0,0,0,0);
    for (let i=0; i<96; i++) {
        synth.engine.render(128);
        assert(synth.stereo.subarray(0,256).every(x=>Number.isFinite(x) && Math.abs(x)<=1),p.name);
    }
    assert(synth.stereo.some(x=>x!==0),p.name);
}

// Under load at low rpm the treble must come in bursts from the exhaust pulses.
// A steady level is hiss.
for (const id of [0,1,2,3]) {
    const v = new PhysicsEngine(physics,id);
    const cycle = Math.round(120 * rate / (.4 * presets[id].redline));
    v.engine.controls(120 * rate / cycle,1,0,0,0,0);
    const bins = new Float64Array(16);
    let a = 0, b = 0;
    for (let pos=0; pos<8*rate; pos+=128) {
        v.engine.render(128);
        for (let i=0;i<128;i++) {
            const x = v.stereo[2*i], treble = x - 2*a + b;
            b = a; a = x;
            if (pos >= 6*rate) bins[Math.floor((pos+i) % cycle * 16 / cycle)] += treble ** 2;
        }
    }
    const [quiet,loud] = [Math.min(...bins),Math.max(...bins)];
    const depth = 10 * Math.log10(loud / quiet);
    console.log(presets[id].name,'treble pulse depth (dB)',depth.toFixed(1));
    assert(depth > 4,presets[id].name);
}

// Flat out, most of a real exhaust's upper midrange is turbulence that differs in
// every cycle. A synthetic waveform that repeats sounds like a buzzer. Compare
// each cycle with the next.
for (const id of [0,1,2,legacy.length,legacy.length+9]) {
    const {name, redline} = presets[id];
    const cycle = Math.round(120 * rate / (.9 * redline));
    const band = bandpass(steady(id, 120 * rate / cycle, 1), 1600, 3200);
    let energy = 0, repeated = 0;
    for (let i = rate / 2; i < band.length; ++i) {
        energy += band[i] ** 2;
        repeated += band[i] * band[i - cycle];
    }
    console.log(name, 'repeating share at 1.6-3.2 kHz', (repeated / energy).toFixed(2));
    assert(repeated < 0.75 * energy, name + ' exhaust repeats every cycle');
}

// Each clock call advances one eighth of a millisecond.
let clock = 0;
const probe = new WebAssembly.Instance(profile,{env:{now:()=>clock+=0.125}}).exports;
probe._initialize();
configure(probe, presets[0]);
const pointer = probe.prepare(...presets[0].gains);
const profiled = new Float32Array(probe.memory.buffer,pointer,256);
const normal = new PhysicsEngine(physics);
for (const v of [probe,normal.engine]) v.controls(4620,.8,0,0,0,0);
const timings = new Float64Array(probe.memory.buffer,probe.timings(),16);
for (let block=0;block<128;block++) {
    probe.render(128);
    normal.engine.render(128);
    assert.deepEqual(profiled,normal.stereo.subarray(0,256));
}
assert.deepEqual(Array.from(timings,x=>x/(128*128*.125)),
    [8,1,1,8,8,8,8,1,1,1,1,1,1,1,1,1]);
console.log('Verified V8 stage counts and profiled audio');

// A constant fake clock measures only timer overhead, whatever the engine layout.
for (const p of presets) {
    configure(probe, p);
    probe.prepare(...p.gains);
    probe.controls(p.idle, .8, 0, 0, 0, 0);
    const time = new Float64Array(probe.memory.buffer, probe.timings(), 16);
    time.fill(0);
    probe.render(128);
    const n = p.count;
    assert.deepEqual(Array.from(time, x => x / (128 * .125)),
        [n,1,1,n,n,n,n,1,1,1,1,1,1,1,1,1], p.key);
    assert.throws(() => stageShares(time, p.count), /timing unavailable/);
    time[4] += 1;
    time[12] += 3;
    const shares = stageShares(time, p.count);
    assert.equal(shares[3], .25);
    assert.equal(shares[11], .75);
}
const stats = summarize(Array.from({length:48}, (_, i) => 48 - i));
assert.equal(stats.mean, 24.5);
assert.equal(stats.tail, 46);

// Vary one operating condition at a time: hold RPM fixed and flip only the
// pedal, so the level change is attributable to load alone. The catalog sweeps
// RPM while the pedal moves, and the reference clip fixes a single loaded
// point — neither separates the load variable. Assert the loaded render is
// louder at the same RPM for a spread of engines, and leave an alternating
// unloaded/loaded clip of the V8 for paired listening (wav/load-ab.wav).
for (const id of [0, 2, 6, 12]) {
    const p = current[id];
    const rpm = Math.round((p.idle + p.redline) / 2);
    const levels = [];
    for (const gas of [0, 1]) {
        const v = new PhysicsEngine(physics, legacy.length + id);
        v.engine.controls(rpm, gas, 0, 0, 0, 0);
        let sum = 0, count = 0;
        for (let pos = 0; pos < 4 * rate; pos += 128) {
            v.engine.render(128);
            if (pos < 2 * rate) continue; // skip the transient
            for (let j = 0; j < 256; ++j) { sum += v.stereo[j] ** 2; ++count; }
        }
        levels.push(Math.sqrt(sum / count));
    }
    const ratio = levels[1] / levels[0];
    console.log(p.name, 'load contrast at fixed', rpm, 'rpm: x' + ratio.toFixed(2));
    assert(ratio > 1.05, p.name + ' loaded vs unloaded at fixed rpm');
}
{
    const p = current[0];
    const rpm = Math.round((p.idle + p.redline) / 2), secs = 8;
    const v = new PhysicsEngine(physics, legacy.length);
    const ab = waveFile(secs * rate, rate);
    for (let pos = 0; pos < secs * rate; pos += 128) {
        v.engine.controls(rpm, Math.floor(pos / (2 * rate)) % 2, 0, 0, 0, 0);
        v.engine.render(128);
        for (let j = 0; j < 256; ++j) {
            const fade = Math.min(1, (secs * rate - pos - (j >> 1)) / (rate * 0.1));
            ab.writeInt16LE(Math.round(32767 * v.stereo[j] * fade), 44 + pos * 4 + j * 2);
        }
    }
    writeFileSync('wav/load-ab.wav', ab);
    console.log('Wrote wav/load-ab.wav:', p.name, 'held at', rpm, 'rpm, alternating pedal every 2 s');
}
