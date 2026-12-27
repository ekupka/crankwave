import {catalog, gainKey} from './physics.js';
import {readProfiles} from './profiles.js';

// Holds src/ and wasm/. Override it when a bundler moves this file.
export const defaultBase = new URL('..', import.meta.url).href;

async function load(url) {
    const response = await fetch(url);
    if (!response.ok) throw Error('Cannot load ' + url + ' (' + response.status + ')');
    return response;
}

async function wasm(base, name) {
    const response = await load(new URL('wasm/' + name + '.wasm', base));
    const bytes = await response.arrayBuffer();
    return {module: await WebAssembly.compile(bytes), size: bytes.byteLength};
}

async function loadLight(base, legacy) {
    const file = legacy ? 'light-legacy.bin' : 'light.bin';
    const [{module}, bytes, {readBank, prepareLight}] = await Promise.all([
        wasm(base, 'light'),
        load(new URL('wasm/' + file, base)).then(r => r.arrayBuffer()),
        import('./light.js')
    ]);
    const {models} = readBank(new Uint8Array(bytes));
    const cache = new Map();
    return (p, spec) => {
        if (!cache.has(p)) {
            const data = models.get(gainKey(p));
            if (!data) throw Error('No light calibration for ' + p.key + '. Run npm run calibrate.');
            const {idle, redline, count, firingsPerRev} = p;
            const light = {...prepareLight(spec, data), idle, redline, count, firingsPerRev};
            cache.set(p, {light, voices:0});
        }
        // Cars starting together should not fire in lockstep or share noise.
        const entry = cache.get(p);
        return {module, light:entry.light, seed:Math.imul(entry.voices++, 0x9e3779b9)};
    };
}

export async function loadLibrary(base = defaultBase, options = {}) {
    const profiles = readProfiles(async file => {
        const url = new URL('src/engines/' + file, base);
        const response = await load(url);
        try { return await response.json(); }
        catch (error) { throw Error('Invalid JSON in ' + url + ': ' + error.message); }
    }, options);
    const [physics, specs, light] = await Promise.all([
        wasm(base, 'physics'), profiles, options.light && loadLight(base, options.legacy)
    ]);
    const presets = physics.presets = catalog(physics.module, specs);
    function install(factory) {
        physics.lightVoice = id => factory(presets[id], specs[id]);
    }
    if (light) install(light);

    // A game can add traffic later without registering a second worklet or
    // loading the full catalog again. A failed download leaves full voices intact.
    let pending;
    async function enableLight() {
        if (physics.lightVoice) return;
        pending ??= loadLight(base, options.legacy).then(install);
        try { await pending; }
        finally { pending = undefined; }
    }
    return {physics, enableLight};
}

// The bench sends this object through structured clone without the game API.
export async function loadPhysics(base, options) {
    return (await loadLibrary(base, options)).physics;
}

export const loadWorklet = (context, base = defaultBase) =>
    context.audioWorklet.addModule(new URL('src/worklet.js', base).href);

export function createNode(context, physics, controls) {
    return new AudioWorkletNode(context, 'crankwave', {
        numberOfInputs: 0, outputChannelCount: [2],
        processorOptions: {physics, controls}
    });
}
