import {writeFileSync} from 'node:fs';
import {spectrum} from './welch.mjs';

const rate = 48000;
const db = x => 10*Math.log10(Math.max(1e-15,x));
const mean = xs => xs.reduce((a,b)=>a+b,0)/xs.length;
export const edges = [30,60,125,250,500,1000,2000,4000,8000,16000];

// Stereo RMS and peak, plus a mono analysis of what reaches a positional panner.
// Compare absolute band energies. No loudness normalization on either side.
export function analyze([left,right], firing, count) {
    const mid = new Float32Array(left.length);
    const pulses = [], levels = [], orders = [];
    let interval = 0;
    let energy = 0, side = 0, peak = 0, low = 0, high = 0, burst = 0;
    const a = 1-Math.exp(-2*Math.PI*800/rate), b = 1-Math.exp(-2*Math.PI*4000/rate);
    for (let i=0; i<mid.length; ++i) {
        const l = left[i], r = right[i];
        peak = Math.max(peak,Math.abs(l),Math.abs(r));
        const value = (l*l+r*r)/2;
        energy += value;
        interval += value;
        if ((i+1)%4800 === 0) {
            levels.push(db(interval/4800));
            interval = 0;
        }
        side += (l-r)**2/4;
        const x = mid[i] = (l+r)*.5;
        low += a*(x-low);
        high += b*(x-high);
        burst += (high-low)**2;
        if ((i+1)%144===0) { pulses.push(burst); burst = 0; }
    }
    if (!(peak <= 1 && energy > 0)) throw Error('Silent, nonfinite or clipped output');
    pulses.sort((x,y)=>x-y);
    const percentile = f => db(pulses[Math.floor(pulses.length*f)]);
    const bands = x => {
        const {band,p} = spectrum(x,rate);
        // Undo the Hann window power gain and one-sided FFT scaling.
        const scale = 4/(3*p.length*p.length);
        return edges.slice(1).map((hi,i)=>band(edges[i],hi)*scale);
    };
    const series = [];
    const window = 8192;
    for (let i=0; i+window<=mid.length; i+=window/2)
        series.push(bands(mid.subarray(i,i+window)).map(db));
    const summary = {
        rms:db(energy/mid.length), peak, side:db(side/energy), pulseContrast:percentile(.95)-percentile(.1),
        bands:bands(mid).map(db)
    };
    if (firing) {
        // Goertzel power at every multiple of the full cycle rate, including
        // weaker orders between firing harmonics. Avoid snapping to FFT bins.
        const power = hz => {
            const c = 2*Math.cos(2*Math.PI*hz/rate);
            let a = 0, b = 0;
            for (let i=0; i<mid.length; ++i) {
                const next = mid[i] + c*a - b;
                b = a;
                a = next;
            }
            return (a*a+b*b-c*a*b)*2/(mid.length*mid.length);
        };
        let top = 0;
        for (let k = 1; k <= 192 && k*firing/count <= 2400; ++k) {
            const hz = k*firing/count;
            const value = power(hz);
            orders.push({hz, level:db(value)});
            if (value > top) {top = value; summary.dominantHz = hz;}
        }
        summary.firingHz = firing;
        summary.firingDB = db(power(firing));
        summary.firingProminence = summary.firingDB-db(Math.max(power(firing-2),power(firing+2)));
    }
    return {series, levels, orders, summary};
}

export function compareAudio(full, light) {
    const a = full.summary, b = light.summary;
    const errors = full.series.flatMap((row,i) => row.map((x,j) => Math.abs(x-light.series[i][j])));
    errors.sort((x,y)=>x-y);
    const delta = a.bands.map((x,i)=>b.bands[i]-x);
    const strongest = full.orders.map(({hz,level},i) => ({
        hz, fullDB:level, lightDB:light.orders[i].level
    })).sort((x,y) => y.fullDB - x.fullDB).slice(0,5);
    return {
        levelErrorDB:mean(full.levels.map((x,i) => Math.abs(x - light.levels[i]))),
        orderErrorDB:strongest.length ? mean(strongest.map(x => Math.abs(x.fullDB - x.lightDB))) : null,
        strongest,
        rmsDB:b.rms-a.rms, bandErrorDB:mean(delta.map(Math.abs)), maxBandDB:Math.max(...delta.map(Math.abs)),
        shortErrorDB:mean(errors), shortP90DB:errors[Math.floor(.90*errors.length)],
        contrastDB:b.pulseContrast-a.pulseContrast, sideDB:b.side-a.side,
        full:a, light:b
    };
}

// Each argument is a stereo clip or a duration of silence in seconds. Both
// versions get the same short edge fades, with their original relative levels.
export function writeAudio(file,...clips) {
    const length = clip => typeof clip === 'number' ? Math.round(rate*clip) : clip[0].length;
    const size = 4*clips.reduce((n,c)=>n+length(c),0);
    const wav = Buffer.alloc(44+size);
    wav.write('RIFF'); wav.writeUInt32LE(size+36,4); wav.write('WAVEfmt ',8);
    wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(2,22);
    wav.writeUInt32LE(rate,24); wav.writeUInt32LE(4*rate,28); wav.writeUInt16LE(4,32);
    wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(size,40);
    let offset = 44;
    for (const clip of clips) {
        const n = length(clip);
        if (typeof clip === 'number') {offset += 4*n; continue;}
        for (let i=0; i<n; ++i) {
            const fade = Math.min(1,i/960,(n-1-i)/960);
            for (let ch=0; ch<2; ++ch) {
                wav.writeInt16LE(Math.round(clip[ch][i]*fade*32767),offset);
                offset += 2;
            }
        }
    }
    writeFileSync(file,wav);
}
