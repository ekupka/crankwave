import {createHash} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {availableParallelism} from 'node:os';
import {Worker} from 'node:worker_threads';
import {format, readBank} from '../src/light.js';
import {gainKey} from '../src/physics.js';

// An edit to the simulator invalidates both banks. Profile changes only
// invalidate the affected numeric specs, including inherited overrides.
const files = ['light.bin', 'light-legacy.bin'].map(name => new URL('../wasm/' + name, import.meta.url));

function lightSource(bytes) {
    const hash = createHash('sha256').update(bytes);
    for (const file of ['fit-light.mjs', 'welch.mjs', '../src/fft.js', '../src/light.js'])
        hash.update(readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n'));
    return hash.digest('hex');
}

export function checkLightBanks(bytes) {
    const source = lightSource(bytes);
    for (const file of files) {
        if (readBank(readFileSync(file)).source !== source)
            throw Error('Outdated light calibration in ' + file.pathname + '. Run npm run calibrate.');
    }
}

export async function calibrateLight(bytes, physics, specs, currentCount) {
    const source = lightSource(bytes);
    const keys = physics.presets.map(gainKey);
    const catalogs = [keys.slice(0, currentCount), keys.slice(currentCount)];
    const models = new Map();
    for (const file of files) {
        if (!existsSync(file)) continue;
        try {
            const bank = readBank(readFileSync(file));
            if (bank.source === source)
                for (const [key,value] of bank.models) models.set(key,value);
        } catch {
            console.warn('Rebuilding incompatible bank', file.pathname);
        }
    }
    const jobs = keys.map((_,i) => i).filter(i => !models.has(keys[i]));
    if (!jobs.length) console.log('Light calibrations up to date');
    const count = Math.min(6, availableParallelism(), jobs.length);
    let done = 0;
    await Promise.all(Array.from({length:count}, (_,k) => new Promise((resolve,reject) => {
        const worker = new Worker(new URL('fit-light.mjs', import.meta.url), {
            workerData: {fitLight:true, physics, specs, jobs:jobs.filter((_,j) => j%count === k)}
        });
        worker.on('message', ({id,model}) => {
            models.set(keys[id],model);
            console.log('Light calibration', ++done, '/', jobs.length, specs[id].name);
        });
        worker.on('error', reject);
        worker.on('exit', code => code ? reject(Error('Calibration worker exited with '+code)) : resolve());
    })));
    for (const [i, file] of files.entries()) {
        const keys = catalogs[i];
        const records = keys.map(key => [key, models.get(key).length]);
        const header = Buffer.from(JSON.stringify({version:format, source, records})+'\n');
        writeFileSync(file, Buffer.concat([header, ...keys.map(key => models.get(key))]));
    }
}
