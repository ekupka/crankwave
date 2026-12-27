// Render paired before/after listening clips for two WASM builds, so a sound
// change can be judged by ear instead of by numbers alone (perf.mjs compares
// numerically only). Usage:
//   node scripts/compare.mjs [beforeDir] [afterDir] [engine ...]
// Dirs hold a physics.wasm (default: wasm and wasm — a byte-identical smoke
// test). Each selected engine writes wav/compare/<id>-before.wav and
// <id>-after.wav with the same 4 s program as catalog.wav: idle, loaded
// sweep, lift-off. Filter by profile id substring; all engines if omitted.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {PhysicsEngine, catalog} from '../src/physics.js';
import {loadProfiles} from './profiles.mjs';

const [before = 'wasm', after = 'wasm', ...filter] = process.argv.slice(2);
const index = file => JSON.parse(readFileSync(new URL('../src/engines/' + file, import.meta.url), 'utf8'));
const ids = [...index('legacy_profiles/index.json'), ...index('index.json')];
const profiles = [...await loadProfiles({legacy: true}), ...await loadProfiles()];
const selected = ids.map((id, i) => [id, i]).filter(([id]) =>
    !filter.length || filter.some(f => id.includes(f)));
if (!selected.length) throw Error('No engine matches: ' + filter.join(', '));

const modules = [before, after].map(dir =>
    new WebAssembly.Module(readFileSync(join(dir, 'physics.wasm'))));
const tags = ['before', 'after'];

function waveFile(frames, rate) {
    const wav = Buffer.alloc(44 + frames * 4);
    wav.write('RIFF');
    wav.writeUInt32LE(wav.length - 8, 4);
    wav.write('WAVEfmt ', 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(2, 22);
    wav.writeUInt32LE(rate, 24);
    wav.writeUInt32LE(rate * 4, 28);
    wav.writeUInt16LE(4, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36);
    wav.writeUInt32LE(frames * 4, 40);
    return wav;
}

const rate = 48000, slot = 4 * rate;
mkdirSync('wav/compare', {recursive: true});
for (const [id, i] of selected) {
    for (const [k, module] of modules.entries()) {
        const presets = catalog(module, profiles);
        const p = presets[i];
        const v = new PhysicsEngine({module, presets}, i);
        const wav = waveFile(slot, rate);
        for (let pos = 0; pos < slot; pos += 128) {
            const t = Math.min(1, Math.max(0, (pos / rate - 0.4) / 3.35));
            const rpm = p.idle + (p.redline - p.idle) * Math.sin(t * Math.PI) ** 2;
            v.engine.controls(rpm, t === 0 ? 0 : t < 0.5 ? 0.95 : 0.05, 0, 0, 0, 0);
            v.engine.render(128);
            for (let j = 0; j < 256; ++j) {
                const frame = pos + (j >> 1);
                const fade = Math.min(1, frame / 2400, Math.max(0, slot - frame - 4800) / 7200);
                const x = v.stereo[j];
                if (!Number.isFinite(x) || Math.abs(x) > 1) throw Error(p.name + ': bad sample ' + x);
                wav.writeInt16LE(Math.round(32767 * x * fade), 44 + pos * 4 + j * 2);
            }
        }
        const file = 'wav/compare/' + id + '-' + tags[k] + '.wav';
        writeFileSync(file, wav);
        console.log(file, p.name);
    }
}
