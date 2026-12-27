import {LightEngine, PhysicsEngine, configure} from '../src/physics.js';
import {batches, stageShares} from './profiling.js';

function measure(engine, label) {
    for (let i = 0; i < 256; ++i) engine.render(128);
    const samples = [];
    for (let batch = 0; batch < batches; ++batch) {
        const start = performance.now();
        for (let i = 0; i < 64; ++i) engine.render(128);
        samples.push((performance.now() - start) * 1000 / 64);
        if (batch % 4 === 3) postMessage({label, samples});
    }
}

async function breakdown(preset, rpm, gas) {
    const response = await fetch('../wasm/profile.wasm');
    if (!response.ok) throw Error('Cannot load profile.wasm');
    const {instance} = await WebAssembly.instantiate(await response.arrayBuffer(),
        {env:{now:performance.now.bind(performance)}});
    const probe = instance.exports;
    probe._initialize();
    configure(probe, preset);
    probe.prepare(...preset.gains);
    probe.controls(rpm, gas, 0, 0, 0, 0);
    for (let i = 0; i < 256; ++i) probe.render(128);
    const time = new Float64Array(probe.memory.buffer, probe.timings(), 16);
    time.fill(0);
    for (let batch = 0; batch < batches; ++batch) {
        probe.timings();
        for (let i = 0; i < 64; ++i) probe.render(128);
        if (batch % 4 === 3) postMessage({label:'stages', completed:batch + 1});
    }
    return stageShares(time, preset.count);
}

self.onmessage = async ({data:{module, preset, light, rpm, gas}}) => {
    try {
        if (module) {
            const normal = new PhysicsEngine({module, presets:[preset]});
            normal.controls({rpm, gas});
            measure(normal.engine, 'full');
        }
        if (light) {
            const traffic = new LightEngine(light);
            traffic.controls({rpm, gas});
            measure(traffic.engine, 'light');
        }
        const shares = module && await breakdown(preset, rpm, gas);
        postMessage({done:true, shares});
    } catch (error) {
        postMessage({error:error.message});
    }
};
