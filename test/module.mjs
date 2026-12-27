import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

// Run the public module against the real worklet and WASM without a browser.
let Processor;
globalThis.sampleRate = 48000;
globalThis.AudioWorkletProcessor = class { port = {postMessage: data => this.toMain?.(data)}; };
globalThis.registerProcessor = (name, type) => { assert.equal(name, 'crankwave'); Processor = type; };
const fetched = [];
globalThis.fetch = async url => {
    fetched.push(new URL(url).pathname.split('/').pop());
    return new Response(await readFile(new URL(url)));
};
globalThis.AudioWorkletNode = class {
    constructor(context, name, {processorOptions}) {
        assert.equal(name, 'crankwave');
        this.processor = new Processor({processorOptions: structuredClone(processorOptions)});
        this.port = {postMessage: data => this.processor.port.onmessage({data: structuredClone(data)})};
        this.processor.toMain = data => {
            const report = structuredClone(data);
            assert(report instanceof Float64Array);
            assert.equal(report.length, 5);
            assert.equal(report.buffer.byteLength, report.byteLength,
                'Telemetry must not clone the entire WASM heap');
            this.port.onmessage({data: report});
        };
    }
    connect(target) { return target; }
    disconnect() {}
};
const context = {
    sampleRate: 48000, currentTime: 0,
    audioWorklet: {addModule: url => import(url)},
    createGain: () => ({gain: {value: 0, setTargetAtTime(value) { this.value = value; }}, disconnect() {}})
};
const out = [new Float32Array(128), new Float32Array(128)];
function run(voice, blocks) {
    let energy = 0;
    for (let i = 0; i < blocks; i++) {
        assert(voice.node.processor.process([], [out]));
        for (const ch of out) for (const x of ch) {
            assert(Number.isFinite(x) && Math.abs(x) <= 1);
            energy += x * x;
        }
    }
    return Math.sqrt(energy / (blocks * 256));
}

const {Crankwave, EngineSounds} = await import('crankwave');
assert.equal(EngineSounds, Crankwave);
await assert.rejects(Crankwave.load({...context, sampleRate: 44100}), /48000/);

// The package smoke test supplies a separate deployed asset directory.
const baseUrl = process.argv[2];
const assets = baseUrl ?? new URL('../', import.meta.url);
const sounds = await Crankwave.load(context, {baseUrl});
const ids = JSON.parse(await readFile(new URL('src/engines/index.json', assets)));
assert.deepEqual(sounds.presets.map(p => p.key), ids);
assert.equal(sounds.presets.length, ids.length);
// Games persist these numeric IDs. New profiles can be appended freely.
const originalIds = [
    'muscle-v8', 'boxer-four-turbo', 'grand-prix-v10', 'cruiser-v-twin', 'supercharged-v8',
    'flat-plane-v8', 'exotic-v10', 'grand-tourer-v12', 'air-cooled-flat-six', 'turbo-straight-six',
    'rally-five-cylinder', 'hot-hatch-four', 'twin-rotor-rotary', 'superbike-four', 'two-stroke-dirt-bike',
    'semi-truck-diesel', 'radial-aircraft', 'fighter-plane-v12', 'fart-engine', '1-9-tdi'
];
const legacyIds = JSON.parse(await readFile(new URL('src/engines/legacy_profiles/index.json', assets)));
assert.deepEqual(legacyIds, originalIds);
const legacy = await Crankwave.load(context, {baseUrl, legacy: true});
assert.deepEqual(legacy.presets.map(p => p.key), legacyIds);
assert.equal(sounds.presets[20].key, 'vw-kombi-1500');
for (const preset of ['muscle-v8', 'length', '__proto__', 'constructor', 'missing', 1.5])
    assert.throws(() => sounds.createVoice({preset}), /Unknown preset/);
assert.throws(() => legacy.createVoice({preset: 'vw-kombi-1500'}), /Unknown preset/);
assert.equal(legacy.presets[0].name, 'Muscle V8');
assert.equal(legacy.presets.length, originalIds.length);
assert.equal(sounds.presets[0].name, 'Chevrolet 350 HO');
assert(!sounds.presets.some(p => legacy.presets.some(old => old.name === p.name)));

// Game and traffic voices can coexist. Check the optional assets in both
// the working tree and the published package's separate deployment folder.
const lightAssets = () => fetched.filter(name => /^light(?:-legacy)?\.(wasm|bin)$/.test(name)).sort();
assert.deepEqual(lightAssets(), []);
assert.throws(() => sounds.createVoice({mode:'light'}), /light: true/);
assert.throws(() => sounds.createVoice({mode:'invalid'}), /Unknown engine mode/);
const traffic = await Crankwave.load(context, {baseUrl, light:true});
assert.deepEqual(lightAssets(), ['light.bin','light.wasm']);
fetched.length = 0;
const oldTraffic = await Crankwave.load(context, {baseUrl, legacy:true, light:true});
assert.deepEqual(lightAssets(), ['light-legacy.bin','light.wasm']);
assert.deepEqual(traffic.presets, sounds.presets);
assert.deepEqual(oldTraffic.presets, legacy.presets);
assert.throws(() => traffic.createVoice({mode:'light', drivetrain:true}), /game-controlled RPM/);
assert.throws(() => traffic.createVoice({mode:'light', mic:'cabin'}), /outside/);
const player = traffic.createVoice({preset:20});
assert.equal(player.mode, 'full');
const comparison = sounds.createVoice({preset:20, mode:'full'});
assert.equal(run(player,80), run(comparison,80));
// Traffic can start after the player. A missing optional asset must not
// interrupt that voice or require a second catalog or worklet registration.
const originalFetch = globalThis.fetch;
globalThis.fetch = url => new URL(url).pathname.endsWith('/light.bin')
    ? new Response(null, {status:503}) : originalFetch(url);
try {
    await assert.rejects(sounds.enableLight(), /503/);
    assert.throws(() => sounds.createVoice({mode:'light'}), /enableLight/);
    assert.equal(run(player,80), run(comparison,80));
} finally {
    globalThis.fetch = originalFetch;
}
fetched.length = 0;
await Promise.all([sounds.enableLight(), sounds.enableLight(), traffic.enableLight()]);
await sounds.enableLight();
assert.deepEqual(fetched.sort(), ['light.bin','light.wasm']);
const nearby = sounds.createVoice({preset:20, mode:'light'});
assert.equal(nearby.mode, 'light');
assert(run(nearby,80)>0);
assert.equal(run(player,80), run(comparison,80));
nearby.dispose();
player.dispose();
comparison.dispose();

// The host may ask for a different render quantum, including more than
// one WASM output buffer. No samples should be skipped on the last chunk.
const long = traffic.createVoice({preset: 'mercedes-of-1721', mode:'light', rpm:1500, throttle:.7});
for (const length of [1, 64, 127, 128, 256, 512, 777, 1024]) {
    const stereo = [new Float32Array(length).fill(NaN), new Float32Array(length).fill(NaN)];
    assert(long.node.processor.process([], [stereo]));
    for (const ch of stereo) assert(ch.every(x => Number.isFinite(x) && Math.abs(x) <= 1));
}
long.dispose();

for (const library of [traffic,oldTraffic]) for (const p of library.presets) {
    const voice = library.createVoice({preset:p.key, mode:'light', volume:.3});
    assert.equal(voice.mode, 'light');
    assert.equal(voice.preset.id,p.id);
    assert.equal(voice.output.gain.value,.3);
    assert.equal(voice.telemetry,null);
    const idle = run(voice,100);
    // The legacy pressure flap has no continuous idle source.
    if (p.key !== 'fart-engine') assert(idle>0.0001,p.name+' light idle');
    assert.equal(voice.telemetry.rpm,p.idle);
    assert.throws(()=>voice.update({mic:'engineBay'}), /outside/);
    assert.throws(()=>voice.update({mode:'full'}), /Unknown control/);
    assert.throws(()=>voice.update({rpm:NaN}), /finite/);
    assert.throws(()=>voice.shift(1), /drivetrain/);
    voice.update({rpm:1e6, throttle:2, mic:'outside'});
    // Some legacy aircraft need 0.9 s for a full pedal stroke.
    assert(run(voice,375)>0.005,p.name+' light load');
    assert.equal(voice.telemetry.rpm,p.redline);
    assert.equal(voice.telemetry.throttle,1);
    assert(Object.values(voice.telemetry).every(Number.isFinite));
    voice.update({rpm:0, throttle:-1});
    run(voice,210);
    assert.equal(voice.telemetry.rpm,p.idle);
    assert.equal(voice.telemetry.throttle,0);
    voice.dispose();
}
const a = traffic.createVoice({preset:'vw-kombi-1500',mode:'light'});
const b = traffic.createVoice({preset:20,mode:'light'});
assert.notEqual(run(a,60),run(b,60),'simultaneous traffic voices must be independent');
a.dispose();
a.dispose();
b.dispose();
console.log('Verified light voices and optional assets for both catalogs');

// A mic change must reach the worklet without replacing the running engine.
const van = sounds.createVoice({preset: 'fiat-ducato-23-multijet', mic: 'engineBay'});
const renderer = van.node.processor.renderer;
const motor = renderer.synth;
assert.equal(renderer.controls.mic, 1);
run(van, 100);
for (const [mic, id] of [['cabin', 2], ['outside', 0]]) {
    const last = out.map(ch => ch[127]);
    van.update({mic});
    assert.equal(renderer.controls.mic, id);
    assert.equal(renderer.synth, motor);
    run(van, 1);
    out.forEach((ch, i) => assert(Math.abs(ch[0] - last[i]) < 1e-6));
    assert(run(van, 50) > 0.005);
}
assert.throws(() => van.update({mic: 'unknown'}), /Unknown microphone/);
van.dispose();

for (const library of [sounds, legacy]) for (const {id, key} of library.presets) {
    const voice = library.createVoice({preset: id});
    const named = library.createVoice({preset: key});
    assert.equal(named.preset, voice.preset);
    const {idle, redline} = voice.preset;
    assert.equal(run(named, 40), run(voice, 40));
    named.dispose();
    voice.update({rpm: idle + 0.7 * (redline - idle), throttle: 0.9});
    assert(run(voice, 200) > 0.005, voice.preset.name);
    assert(Math.abs(voice.telemetry.rpm - voice.state.rpm) < 1);
}

// The simulated car launches itself and hands back RPM, gear and speed.
const car = sounds.createVoice({drivetrain: true, throttle: 1, gear: 1});
run(car, 375 * 6);
assert(car.telemetry.speed > 40 && car.telemetry.gear > 1, JSON.stringify(car.telemetry));
car.update({automatic: false, throttle: 0.3});
// An automatic shift can already be in flight when the driver takes over.
// Let it finish and the worklet publish the gear before testing one upshift.
run(car, 375);
const {gear} = car.telemetry;
car.shift(1);
run(car, 375);
assert.equal(car.telemetry.gear, gear + 1);

const voice = sounds.createVoice({volume: 0.5});
assert.equal(voice.output.gain.value, 0.5);
assert.throws(() => voice.update({rpm: NaN}), /finite/);
assert.throws(() => voice.update({revs: 3000}), /Unknown control/);
assert.throws(() => voice.shift(1), /drivetrain/);
assert.throws(() => sounds.createVoice({preset: sounds.presets.length}), /Unknown preset/);
voice.update({rpm: 1e6});
run(voice, 30);
assert(voice.telemetry.rpm <= voice.preset.redline + 1);
voice.dispose();
voice.dispose();
await sleep(100);
assert.equal(a.node.processor.process([], [out]),false);
assert.equal(b.node.processor.process([], [out]),false);
assert.equal(voice.node.processor.process([], [out]), false);
voice.update({throttle: 1});
assert.equal(voice.node.processor.process([], [out]), false);

// Serve an extra profile and edit its parent without changing the WASM file.
const fetchFile = globalThis.fetch;
globalThis.fetch = async url => {
    if (url.pathname.endsWith('/engines/index.json')) return Response.json([...ids, 'custom']);
    if (url.pathname.endsWith('/engines/custom.json'))
        return Response.json({name: 'Custom', preset: 'chevrolet-350-ho', idle: 920});
    if (url.pathname.endsWith('/engines/chevrolet-350-ho.json')) {
        const parent = await (await fetchFile(url)).json();
        return Response.json({...parent, redline: 7300, litres: 6.8});
    }
    return fetchFile(url);
};
const edited = await Crankwave.load(context, {baseUrl, light:true});
for (const preset of ['custom','chevrolet-350-ho'])
    assert.throws(()=>edited.createVoice({preset,mode:'light'}), /No light calibration/);
const unchanged = edited.createVoice({preset:'honda-super-cub',mode:'light'});
assert(run(unchanged,100)>0.005);
unchanged.dispose();
const extra = edited.createVoice({preset: 'custom', rpm: 9000, throttle: 1});
assert.equal(extra.preset.id, ids.length);
assert.equal(extra.preset.name, 'Custom');
assert.equal(extra.preset.idle, 920);
assert.equal(extra.preset.litres, 6.8);
assert.equal(extra.preset.redline, 7300);
assert.notDeepEqual(edited.physics.presets[0].gains, sounds.physics.presets[0].gains);
assert(run(extra, 200) > 0.005);
assert(Math.abs(extra.telemetry.rpm - 7300) < 1);
console.log('Verified the module and runtime profile edits');
