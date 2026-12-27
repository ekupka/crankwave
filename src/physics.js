import {pack} from './profiles.js';

function instance(module) {
    const v = new WebAssembly.Instance(module).exports;
    v._initialize();
    return v;
}

export function configure(v, {input, count, pipes}) {
    const ptr = v.input(input.length);
    new Float64Array(v.memory.buffer, ptr, input.length).set(input);
    const params = v.preset(count, pipes);
    if (!params) throw Error('Incompatible engine profile and WASM');
    return params;
}

function calibrate(module, preset) {
    const v = instance(module);
    configure(v, preset);
    const ptr = v.calibrate();
    return new Float64Array(v.memory.buffer, ptr, 3).slice();
}

// Match the entire numeric spec, including the boundary between cylinders and pipes.
// Edits to a parent invalidate only the descendants whose effective values change.
export const gainKey = p => JSON.stringify([p.count, ...p.input]);

export function catalog(module, profiles) {
    const [stored] = WebAssembly.Module.customSections(module, 'gains');
    const table = stored ? JSON.parse(new TextDecoder().decode(stored)) : {};
    return profiles.map(s => {
        const {name,idle,redline,litres,vmax,gears,spread,crossAfter,propeller} = s;
        const count = s.cyl.length;
        const preset = {
            key: s.key, name, blurb: s.blurb, category: s.category, idle, redline, litres, top: vmax, gears, spread,
            cross: crossAfter, prop: propeller,
            cylinders: count * (s.kind === 'TwoStroke' ? 2 : 1),
            firingsPerRev: count / (s.kind === 'Rotary' ? 3 : s.kind === 'TwoStroke' ? 1 : 2),
            defaults: [s.burnVar,s.steep,s.exNoise,s.crackle,s.crossMix,s.gearWhine,
                s.exLevel,s.inLevel,s.mechLevel,s.airHz],
            count, pipes: s.exhaust.length, input: pack(s)
        };
        const gains = table[gainKey(preset)] ??= calibrate(module, preset);
        if (gains.length !== 3 || !gains.every(x => Number.isFinite(x) && x > 0))
            throw Error('Invalid calibration for ' + name);
        preset.gains = new Float64Array(gains);
        return preset;
    });
}

export class PhysicsEngine {
    constructor({module, presets}, id = 0) {
        const v = this.engine = instance(module);
        const preset = presets[id];
        const params = configure(v, preset);
        const ptr = v.prepare(...preset.gains);
        this.params = new Float64Array(v.memory.buffer, params, 28);
        this.stereo = new Float32Array(v.memory.buffer, ptr, 1024);
        this.dash = new Float64Array(v.memory.buffer, v.telemetry(), 5);
    }

    controls(c, enteringDrive) {
        const v = this.engine;
        if (c.tuning && this.revision !== c.revision) {
            this.params.set(c.tuning);
            v.tune();
            this.revision = c.revision;
        }
        if (enteringDrive) v.engage(c.rpm, c.kmh, c.gear);
        v.controls(c.demo ? -1 : c.driving ? 0 : c.rpm, c.gas, c.brake ?? 0, c.clutch ?? 0, c.automatic, c.mic ?? 0);
    }
}

export class LightEngine {
    constructor({module, light, seed}) {
        const v = this.engine = instance(module);
        const {idle, redline, count, firingsPerRev, repeats, coefficients, patches, pedalTime, diesel, spool} = light;
        const ptrs = [v.coefficients(coefficients.length), v.patches(patches.length)];
        if (!ptrs[0] || !ptrs[1]) throw Error('Incompatible light model and WASM');
        new Float32Array(v.memory.buffer, ptrs[0], coefficients.length).set(coefficients);
        new Float32Array(v.memory.buffer, ptrs[1], patches.length).set(patches);
        const ptr = v.prepare(idle, redline, pedalTime, repeats, count/firingsPerRev, diesel, spool, seed);
        this.stereo = new Float32Array(v.memory.buffer, ptr, 1024);
        this.dash = new Float64Array(v.memory.buffer, v.telemetry(), 5);
    }

    controls(c) {
        this.engine.controls(c.rpm, c.gas);
    }
}
