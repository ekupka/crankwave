import {PhysicsEngine} from '../src/physics.js';

self.onmessage = ({data}) => {
    const synth = new PhysicsEngine(data.physics, data.id);
    synth.controls({...data, driving: false, demo: false}, false);
    const times = [];
    for (let batch = -5; batch < 40; ++batch) {
        const start = performance.now();
        for (let i = 0; i < 64; ++i) synth.engine.render(128);
        if (batch >= 0) times.push((performance.now() - start) / 64);
    }
    times.sort((a, b) => a - b);
    postMessage({mean: times.reduce((a, b) => a + b) / times.length, tail: times[37]});
};
