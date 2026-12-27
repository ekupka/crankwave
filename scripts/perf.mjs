import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {PhysicsEngine,catalog} from '../src/physics.js';
import {loadProfiles} from './profiles.mjs';
import assert from 'node:assert/strict';

const dirs = process.argv.slice(2);
const approximate = dirs[0] === '--approx';
if (approximate) dirs.shift();
if (!dirs.length) dirs.push('wasm');
console.log('Microseconds per 128 frames', ...dirs);
const modules = dirs.map(dir => new WebAssembly.Module(readFileSync(join(dir,'physics.wasm'))));
const profiles = await loadProfiles();
const catalogs = modules.map(module => {
    const start = performance.now();
    const result = catalog(module, profiles);
    console.log('Catalog (ms)', (performance.now()-start).toFixed(2));
    return result;
});
const presets = catalogs[0];
const specs = list => approximate ? list.map(({gains,...spec})=>spec) : list;
for (const other of catalogs.slice(1)) assert.deepEqual(specs(other),specs(presets));
const median = samples => samples.sort((a,b)=>a-b)[Math.floor(samples.length/2)];

function compare(label, voices, blocks) {
    const times = voices.map(()=>[]);
    const energy = voices.map(()=>({signal:0,error:0}));
    for (let round = -4; round < 11; round++) {
        for (let i = 0; i < voices.length; i++) {
            const k = (i+round+4)%voices.length;
            const start = performance.now();
            for (let j = 0; j < blocks; j++) voices[k].render();
            if (round >= 0) times[k].push((performance.now()-start)*1000/blocks);
        }
        const reference = voices[0].audio;
        for (const [k,v] of voices.entries()) {
            if (!approximate) {
                if (k) assert.deepEqual(v.audio,reference,label);
                continue;
            }
            for (let i=0; i<reference.length; ++i) {
                assert(Math.abs(v.audio[i]) <= 1,label);
                energy[k].signal += v.audio[i] ** 2;
                energy[k].error += (v.audio[i] - reference[i]) ** 2;
            }
        }
    }
    console.log(label,...times.map(t=>median(t).toFixed(2)));
    if (approximate && energy.length > 1) {
        for (const {signal,error} of energy.slice(1)) {
            console.log('  level change (dB)', (10*Math.log10(signal/energy[0].signal)).toFixed(4),
                'SNR (dB)', (10*Math.log10(energy[0].signal/error)).toFixed(2));
        }
    }
}
for (const [id,p] of presets.entries()) {
    const rpm = Math.round(p.redline*.7);
    compare(p.name,modules.map((module,k)=>{
        const v = new PhysicsEngine({module,presets:catalogs[k]},id);
        v.engine.controls(rpm,.8,0,0,0,0);
        return {render:()=>v.engine.render(128),audio:v.stereo.subarray(0,256)};
    }),64);
}

compare(presets[0].name + ' driving',modules.map((module,k)=>{
    const v = new PhysicsEngine({module,presets:catalogs[k]});
    v.engine.controls(-1,0,0,0,0,0);
    return {render:()=>v.engine.render(128),audio:v.stereo.subarray(0,256)};
}),512);
