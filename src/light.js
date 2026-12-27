import {fft} from './fft.js';

// Shared with the offline dyno and scripts/build.mjs. Keep these and the
// record layout in step with the version on the bank header.
export const format = 2;
export const steps = 19, orders = 96, bins = 32, size = 512;
export const pedals = [0, .04, .11, .21, .38, .68, 1];
export const stride = 12 + (bins + 1)*4 + size + 4; // See Patch in cpp/light.cpp.

// Average only over identical firing intervals. For example, a 270° twin
// needs the entire 720° cycle to retain the long gap between pulses.
export function repetitions(spec) {
    const cycle = spec.kind === 'Rotary' ? 1080 : spec.kind === 'TwoStroke' ? 360 : 720;
    const angles = spec.cyl.map(([angle]) => angle).sort((a,b) => a-b);
    const n = angles.length;
    for (let count = n; count > 1; --count) {
        if (n%count) continue;
        const step = n/count;
        if (angles.slice(step).every((a,i) => Math.abs(a - angles[i] - cycle/count) < 1e-6))
            return count;
    }
    return 1;
}

export function resonators(spec) {
    const modes = [85, 250, 420, 650, 950, 1400, 2100, 3100, 4600, 6900, 10000, 15000];
    const impact = Math.max(180, Math.min(620, spec.block[0] * .42));
    const closest = modes.slice(1).reduce((a,b) => Math.abs(a - impact) < Math.abs(b - impact) ? a : b);
    return modes.map(freq => {
        // Unit RMS with white noise of unit variance.
        const w = 2 * Math.PI * (freq === closest ? impact : freq) / 48000;
        const alpha = Math.sin(w) / (2 * (freq === closest ? 5 : freq <= 85 ? .9 : freq >= 6900 ? 1.4 : 3));
        return [Math.sqrt(alpha / (1 + alpha)), 2 * Math.cos(w) / (1 + alpha), (alpha - 1) / (1 + alpha)];
    });
}

const level = Float32Array.from({length:256}, (_,i) => i === 0 ? 0 : 2**((i-192)/16));
const amplitude = Float32Array.from({length:16}, (_,i) => 10**((i-9)/8));

// Synthesize all selected crank orders together, once per operating point
// on the game thread. With negative phases, the real output of a forward
// FFT is the sum of amplitude * cos(order * angle + phase).
export function prepareLight(spec, data) {
    const filters = resonators(spec);
    const coefficients = new Float32Array(36);
    for (let i = 0; i < 12; ++i) for (let j = 0; j < 3; ++j)
        coefficients[(i>>2)*12 + j*4 + (i&3)] = filters[i][j];

    const patches = new Float32Array(steps * pedals.length * stride);
    const re = new Float64Array(size), im = new Float64Array(size);
    let cursor = 0;
    for (let pos = 0; pos < patches.length; pos += stride) {
        const start = pos + 12 + (bins+1)*4;
        const count = data[cursor++];
        if (count > orders || cursor + 3*count + 12 + 3*bins/2 + 1 > data.length)
            throw Error('Invalid light parameters');
        re.fill(0);
        im.fill(0);
        for (let i = 0; i < count; ++i) {
            const order = data[cursor++], gain = level[data[cursor++]];
            const phase = (data[cursor++] - 128) * Math.PI / 128;
            re[order] = gain * Math.cos(phase);
            im[order] = -gain * Math.sin(phase);
        }
        fft(re, im);
        patches.set(re, start);
        // Duplicate the first point for branch-free wraparound interpolation.
        patches[start+size] = patches[start];
        for (let i = 0; i < 12; ++i) patches[pos+i] = level[data[cursor++]];
        for (let g = 0; g < 3; ++g) {
            const base = pos + 12 + g;
            let sum = 0;
            for (let i = 0; i < bins; i += 2) {
                const byte = data[cursor++];
                const a = amplitude[byte&15], b = amplitude[byte>>4];
                patches[base+4*i] = a;
                patches[base+4*i+4] = b;
                sum += a*a + b*b;
            }
            const scale = Math.sqrt(bins/sum);
            for (let i = 0; i < bins; ++i) patches[base+4*i] *= scale;
            patches[base+4*bins] = patches[base];
        }
        patches[start+size+1] = data[cursor++]/40;
    }
    if (cursor !== data.length) throw Error('Invalid light model size');
    return {coefficients, patches, repeats:repetitions(spec), pedalTime:spec.pedalTime,
        diesel:spec.diesel, spool:spec.blown === 'Turbo' ? spec.spool : 0};
}

export function readBank(bytes) {
    const end = bytes.indexOf(10);
    if (end < 0) throw Error('Missing light bank header');
    const {version, source, records} = JSON.parse(new TextDecoder().decode(bytes.subarray(0,end)));
    if (version !== format || !Array.isArray(records)) throw Error('Incompatible light bank');
    const models = new Map();
    let pos = end + 1;
    for (const [key, length] of records) {
        if (!Number.isInteger(length) || length <= 0 || pos + length > bytes.length)
            throw Error('Invalid light model size');
        models.set(key, bytes.subarray(pos, pos + length));
        pos += length;
    }
    if (pos !== bytes.length) throw Error('Invalid light bank size');
    return {source, models};
}
