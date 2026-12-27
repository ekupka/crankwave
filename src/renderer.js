import {LightEngine, PhysicsEngine} from './physics.js';

export class EngineRenderer {
    constructor(physics, controls, sampleRate) {
        // A traffic voice keeps one preset. Let the worklet's copy of the
        // decoded tables go as soon as they have been copied into WASM.
        if (physics.light) this.synth = new LightEngine(physics);
        else this.physics = physics;
        this.sampleRate = sampleRate;
        this.report = 0;
        this.setControls(controls);
        this.previous = controls;
        this.last = [0, 0];
        this.correction = [0, 0];
        this.ramp = Math.ceil(0.003 * sampleRate);
        this.remaining = 0;
    }

    message(data) {
        if (data?.shift) this.synth.engine.shift(data.shift);
        else this.setControls(data);
    }

    setControls(c) {
        const prev = this.controls;
        this.controls = c;
        if (!c) return;
        const sameEngine = prev?.id === c.id;
        if (!sameEngine && this.physics) this.synth = new PhysicsEngine(this.physics, c.id);
        this.synth.controls(c, !c.demo && c.driving && !(sameEngine && prev.driving && !prev.demo));
    }

    render(out, report) {
        const c = this.controls;
        if (!c) return false;
        const {engine, stereo} = this.synth;
        for (let offset = 0; offset < out[0].length; offset += 512) {
            const n = Math.min(512, out[0].length - offset);
            engine.render(n);
            if (c.id !== this.previous.id || c.revision !== this.previous.revision || c.mic !== this.previous.mic) {
                // Smooth only the boundary step. The simulation keeps running.
                for (let ch = 0; ch < 2; ++ch) this.correction[ch] = this.last[ch] - stereo[ch];
                this.remaining = this.ramp;
            }
            this.previous = c;
            // Studio already limits both channels.
            for (let i = 0; i < n; ++i) {
                out[0][offset + i] = stereo[2*i];
                out[1][offset + i] = stereo[2*i+1];
            }
            for (let ch = 0; ch < 2; ++ch) {
                for (let i = 0; i < Math.min(n, this.remaining); ++i) {
                    const x = stereo[2*i+ch] + this.correction[ch] * (this.remaining - i) / this.ramp;
                    out[ch][offset + i] = Math.max(-1, Math.min(1, x));
                }
                this.last[ch] = out[ch][offset + n - 1];
            }
            this.remaining = Math.max(0, this.remaining - n);
        }
        if ((this.report -= out[0].length) <= 0) {
            this.report = this.sampleRate / 30;
            engine.telemetry();
            report(this.synth.dash);
        }
        return true;
    }
}
