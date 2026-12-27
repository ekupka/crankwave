import {createNode, defaultBase, loadLibrary, loadWorklet} from './loader.js';

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const microphones = ['outside', 'engineBay', 'cabin'];

export class Crankwave {
    static async load(context, {baseUrl = defaultBase, legacy = false, light = false} = {}) {
        if (!context.audioWorklet) throw Error('AudioWorklet needs HTTPS or localhost');
        // The simulation and its mastering run at a fixed 48 kHz output rate.
        if (context.sampleRate !== 48000) throw Error('Create the AudioContext with {sampleRate: 48000}');
        const base = new URL(baseUrl, globalThis.location?.href).href;
        const [library] = await Promise.all([loadLibrary(base, {legacy, light}), loadWorklet(context, base)]);
        return new Crankwave(context, library);
    }

    constructor(context, {physics, enableLight}) {
        this.context = context;
        this.physics = physics;
        this.enableLight = enableLight;
        this.presets = physics.presets.map(({key, name, idle, redline, cylinders, litres, top, gears}, id) =>
            ({id, key, name, idle, redline, cylinders, litres, topSpeed: top, gears}));
    }

    createVoice(options) {
        return new EngineVoice(this, options);
    }
}

/** @deprecated Use Crankwave. */
export {Crankwave as EngineSounds};

export class EngineVoice {
    constructor(sounds, {preset = 0, mode = 'full', drivetrain = false, volume = 1, ...controls} = {}) {
        this.preset = Number.isInteger(preset) ? sounds.presets[preset]
            : sounds.presets.find(p => p.key === preset);
        if (!this.preset) throw RangeError('Unknown preset ' + preset);
        if (mode !== 'full' && mode !== 'light') throw RangeError('Unknown engine mode ' + mode);
        if (mode === 'light' && drivetrain) throw Error('Light mode requires game-controlled RPM');
        this.mode = mode;
        this.context = sounds.context;
        this.drivetrain = drivetrain;
        this.telemetry = null;
        this.disposed = false;
        this.state = {mic: 'outside', rpm: this.preset.idle, throttle: 0, brake: 0, clutch: 0, gear: 0,
            speed: 0, automatic: true};
        this.merge(controls);
        // A game voice stays on one engine. Only clone that profile into its worklet.
        const {module, presets, lightVoice} = sounds.physics;
        const {id} = this.preset;
        if (mode === 'light' && !lightVoice) throw Error('Await sounds.enableLight() or load with {light: true} first');
        const rig = mode === 'light' ? lightVoice(id) : {module, presets: {[id]: presets[id]}};
        this.node = createNode(this.context, rig, this.message());
        this.node.port.onmessage = ({data: [rpm, speed, gear, manifold, throttle]}) => {
            this.telemetry = {rpm, speed, gear, manifold, throttle};
        };
        this.output = this.context.createGain();
        this.output.gain.value = 0;
        this.output.gain.setTargetAtTime(volume, this.context.currentTime, 0.012);
        this.node.connect(this.output);
    }

    update(controls) {
        if (this.disposed) return;
        this.merge(controls);
        this.node.port.postMessage(this.message());
    }

    shift(direction) {
        if (!this.drivetrain) throw Error('shift() needs drivetrain: true');
        if (!this.disposed) this.node.port.postMessage({shift: Math.sign(direction)});
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.output.gain.setTargetAtTime(0, this.context.currentTime, 0.008);
        setTimeout(() => {
            this.node.port.postMessage(null);
            this.node.disconnect();
            this.output.disconnect();
        }, 70);
    }

    merge(controls) {
        for (const [key, value] of Object.entries(controls)) {
            if (!(key in this.state)) throw TypeError('Unknown control ' + key);
            if (key === 'mic') {
                if (!microphones.includes(value)) throw RangeError('Unknown microphone ' + value);
                if (this.mode === 'light' && value !== 'outside') throw RangeError('Light mode uses the outside microphone');
                continue;
            }
            // One NaN would stay in the simulation for good.
            if (!Number.isFinite(Number(value))) throw TypeError(key + ' must be a finite number');
        }
        Object.assign(this.state, controls);
    }

    // The message format of worklet.js.
    message() {
        const s = this.state, {id, idle, redline, gears} = this.preset;
        return {
            id, mic: microphones.indexOf(s.mic), rpm: clamp(s.rpm, idle, redline), gas: clamp(s.throttle, 0, 1),
            brake: clamp(s.brake, 0, 1), clutch: clamp(s.clutch, 0, 1),
            gear: clamp(Math.trunc(s.gear), 0, gears), kmh: Math.max(0, s.speed), automatic: !!s.automatic,
            driving: this.drivetrain
        };
    }
}
