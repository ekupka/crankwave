import {readFileSync, writeFileSync} from 'node:fs';
import {catalog, gainKey} from '../src/physics.js';
import {loadProfiles} from './profiles.mjs';
import {calibrateLight, checkLightBanks} from './light-bank.mjs';

// Custom section, unsigned LEB128 size, then name and payload.
function gainsSection(data) {
    const name = Buffer.from('gains');
    let size = data.length + 1 + name.length;
    const header = [0];
    while (size >= 128) {
        header.push((size & 127) | 128);
        size >>>= 7;
    }
    header.push(size, name.length);
    return Buffer.concat([Buffer.from(header), name, data]);
}

// Keep calibration with the exact module that produced it. Profile-only changes
// can replace the trailing section without recompiling the simulation.
const file = new URL('../wasm/physics.wasm', import.meta.url);
let bytes = readFileSync(file);
const [stored] = WebAssembly.Module.customSections(new WebAssembly.Module(bytes), 'gains');
if (stored) {
    const old = gainsSection(Buffer.from(stored));
    if (!bytes.subarray(-old.length).equals(old)) throw Error('Unexpected WASM layout. Run npm run build.');
    bytes = bytes.subarray(0, -old.length);
}
if (process.argv.includes('--check')) {
    checkLightBanks(bytes);
} else {
    const current = await loadProfiles();
    const specs = [...current, ...await loadProfiles({legacy: true})];
    const module = new WebAssembly.Module(bytes);
    const presets = catalog(module, specs);
    const table = Object.fromEntries(presets.map(p => [gainKey(p), Array.from(p.gains)]));
    writeFileSync(file, Buffer.concat([bytes, gainsSection(Buffer.from(JSON.stringify(table)))]));
    await calibrateLight(bytes, {module, presets}, specs, current.length);
}
