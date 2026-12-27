import {EngineRenderer} from './renderer.js';

class EngineProcessor extends AudioWorkletProcessor {
    constructor({processorOptions: {physics, controls}}) {
        super();
        this.renderer = new EngineRenderer(physics, controls, sampleRate);
        this.port.onmessage = ({data}) => this.renderer.message(data);
        // postMessage clones a typed array's whole backing buffer. The
        // dashboard is a view into WASM memory, so stage just its five values.
        const telemetry = new Float64Array(this.renderer.synth.dash.length);
        this.report = data => {
            telemetry.set(data);
            this.port.postMessage(telemetry);
        };
    }

    process(inputs, outputs) {
        return this.renderer.render(outputs[0], this.report);
    }
}
registerProcessor('crankwave', EngineProcessor);
