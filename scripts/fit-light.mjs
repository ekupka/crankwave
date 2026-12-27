// Fit a small set of crank-order and turbulence parameters on a virtual dyno.
// Only the full simulator runs here. The worklet never needs to run a dyno.
import {parentPort, workerData} from 'node:worker_threads';
import {PhysicsEngine} from '../src/physics.js';
import {steps, orders, bins, pedals, repetitions, resonators} from '../src/light.js';
import {fft} from '../src/fft.js';
import {spectrum} from './welch.mjs';

const rate = 48000;
const rolloff = 1-Math.exp(-2*Math.PI*1500/rate);
const square = x => x*x;
const power = x => x.reduce((sum,v) => sum + v*v, 0) / x.length;

function capture(physics, id, rpm, gas, turbo) {
    const p = physics.presets[id];
    const v = new PhysicsEngine(physics, id);
    // Dry outside mix. Keep the DC blocker, remove reflections, room and AGC.
    // Studio still applies the master volume and fixed gain. A low output
    // scale keeps the limiter out of the fit, even on full-load bursts.
    const scale = .01;
    const tuning = [1,.55,.8,0,1,0,173,191,0,.8,0,scale,.6,30,2600,...p.defaults,900,100,1.6];
    // Use whole engine cycles so the phase is relative to crank zero at all speeds.
    const period = Math.round(rate * 60 * p.count / (p.firingsPerRev * rpm));
    const warm = Math.ceil(rate * (turbo ? 2.5 : 1.4) / period) * period;
    const cycles = Math.max(8, 2 * Math.ceil(rate * .4 / period));
    const y = new Float64Array(cycles * period);
    let sum = 0, readings = 0;
    v.controls({rpm: rate * 60 * p.count / (p.firingsPerRev * period), gas, tuning, revision:1});
    for (let i = -warm; i < y.length; i += 512) {
        v.engine.render(512);
        if (i >= 0) {
            v.engine.telemetry();
            sum += v.dash[3];
            ++readings;
        }
        for (let j = Math.max(-i, 0); j < Math.min(512, y.length-i); ++j)
            y[i+j] = (v.stereo[j*2] + v.stereo[j*2+1]) * .5 / (scale * .24 * .8);
    }
    // An isolated afterfire isn't part of the steady noise floor. Compare
    // brightness across whole cycles so ordinary valve events are retained.
    const energy = Array.from({length:cycles}, (_,i) => {
        let e = 0;
        for (let j = i*period+2; j < (i+1)*period; ++j)
            e += square(y[j]-2*y[j-1]+y[j-2]);
        return e;
    });
    const limit = 5 * [...energy].sort((a,b) => a-b)[cycles/2];
    let kept = 0;
    for (let i = 0; i < cycles; ++i) if (energy[i]<=limit) {
        y.copyWithin(kept*period, i*period, (i+1)*period);
        ++kept;
    }
    return {period, y:y.subarray(0, (kept & ~1)*period), manifold:sum/readings};
}

// Average over many cycles, split into two groups to reject random peaks.
// Keep the strongest phase-coherent orders, including uneven firing intervals.
function fitOrders(y, period) {
    const n = 2048;
    function fold(start) {
        const re = new Float64Array(n), im = new Float64Array(n);
        for (let i = start; i < y.length; i += 2*period) {
            for (let j = 0; j < period; ++j) {
                const u = j * n / period, k = Math.floor(u);
                re[k] += (1 - (u-k)) * y[i+j];
                re[(k+1)%n] += (u-k) * y[i+j];
            }
        }
        fft(re, im);
        return {re, im};
    }
    const a = fold(0), b = fold(period);
    const tones = [];
    for (let k = 1; k <= Math.min(192, 2400 * period / rate); ++k) {
        const x = a.re[k]+b.re[k], z = a.im[k]+b.im[k];
        const level = x*x + z*z;
        const random = square(a.re[k]-b.re[k]) + square(a.im[k]-b.im[k]);
        if (level > 2*random) tones.push([k, 2*Math.sqrt(level-random)/y.length, Math.atan2(z,x)]);
    }
    tones.sort((a,b) => b[1] - a[1]);
    tones.length = Math.min(orders, tones.length);
    const wave = new Float64Array(period);
    for (const [k,amp,phase] of tones) {
        const w = 2*Math.PI*k/period;
        for (let i = 0; i < period; ++i) wave[i] += amp*Math.cos(i*w + phase);
    }
    for (let i = 0; i < y.length; ++i) y[i] -= wave[i%period];
    return tones;
}

// Approximate the residual spectrum with independent band-pass noise sources.
// Measure the transfer of each resonator in log-spaced bands, then fit nonnegative powers.
function fitNoise(y, filters) {
    const {hz, band, total} = spectrum(y,rate);
    const targets = [], matrix = [];
    for (let lo = 25; lo < 20000; lo *= 2**.25) {
        const hi = lo * 2**.25;
        targets.push(band(lo, hi) / (total || 1));
        matrix.push(filters.map(([b,a1,a2]) => {
            let sum = 0;
            for (let k = Math.round(lo/hz); k < Math.round(hi/hz); ++k) {
                const w = 2*Math.PI*k*hz/rate;
                const loss = square(rolloff)/(square(rolloff)+2*(1-rolloff)*(1-Math.cos(w)));
                sum += loss*square(2*b*Math.sin(w)) /
                    (square((1-a2)*Math.cos(w)-a1) + square((1+a2)*Math.sin(w)));
            }
            return sum * 2*hz/rate;
        }));
    }
    const gains = filters.map(()=>1/filters.length);
    // Multiplicative updates keep every fitted power nonnegative.
    for (let t = 0; t < 24; ++t) {
        const ratios = matrix.map((row,j) =>
            targets[j] / (1e-15 + row.reduce((sum,x,k)=>sum+x*gains[k],0)));
        for (let k = 0; k < gains.length; ++k) {
            let num = 0, den = 0;
            for (let j = 0; j < ratios.length; ++j) {
                num += matrix[j][k]*ratios[j];
                den += matrix[j][k];
            }
            gains[k] *= num/den;
        }
    }
    const rms2 = power(y);
    return gains.map(g => Math.sqrt(g * rms2));
}

// Mechanical and exhaust bursts peak at different crank angles. Measure their
// energy envelopes separately, so a long interval between firings isn't filled with hiss.
function envelopes(y, period, repeats) {
    const out = Array.from({length:3},()=>new Float64Array(bins));
    // Split the residual with zero-phase filters so the onset in each
    // band stays at the same crank angle.
    function below(hz) {
        const a = 1-Math.exp(-2*Math.PI*hz/rate);
        const result = y.slice();
        let v = 0;
        for (let i = 0; i < result.length; ++i) result[i] = v += a*(result[i]-v);
        for (let i = result.length-1; i >= 0; --i) result[i] = v += a*(result[i]-v);
        return result;
    }
    const bass = below(650), mid = below(3000);
    for (let i = 0; i < y.length; ++i) {
        const j = Math.floor((i%period)*repeats*bins/period) % bins;
        out[0][j] += square(bass[i]);
        out[1][j] += square(mid[i]-bass[i]);
        out[2][j] += square(y[i]-mid[i]);
    }
    return out.map(row => {
        // Recover some contrast lost to averaging and linear interpolation.
        const shape = row.map(v => v**.61);
        const rms = Math.sqrt(power(shape));
        return Array.from(shape, v => rms ? v/rms : 1);
    });
}

function fit(physics, id, spec) {
    const p = physics.presets[id], filters = resonators(spec);
    const repeats = repetitions(spec);
    const grid = [];
    for (let j = 0; j < steps; ++j) {
        const rpm = p.idle + (p.redline-p.idle)*j/(steps-1);
        for (const gas of pedals) {
            const {period, y, manifold} = capture(physics, id, rpm, gas, spec.blown === 'Turbo');
            const tones = fitOrders(y, period);
            const gains = fitNoise(y, filters);
            const env = envelopes(y, period, repeats);
            grid.push({tones, gains, env, manifold});
        }
    }
    return grid;
}

// 1/16 octave per amplitude code, 1/256 turn per phase. Store envelope
// gains at 2.5 dB intervals. They are normalized again after decoding.
function encode(grid) {
    const bytes = [];
    function code(x, max) {
        if (!Number.isFinite(x)) throw Error('Non-finite light parameter');
        return Math.max(0, Math.min(max, Math.round(x)));
    }
    const level = v => code(192+16*Math.log2(Math.max(v,1e-10)),255);
    for (const {tones, gains, env, manifold} of grid) {
        bytes.push(tones.length);
        for (const [k, amp, phase] of tones)
            bytes.push(k, level(amp), code((phase/Math.PI+1)*128,256)&255);
        bytes.push(...gains.map(level));
        const gain = v => code(9+8*Math.log10(Math.max(v,1e-5)),15);
        for (const row of env) for (let i = 0; i < bins; i += 2)
            bytes.push(gain(row[i]) | gain(row[i+1])<<4);
        bytes.push(code(manifold*40,255));
    }
    return Uint8Array.from(bytes);
}

if (workerData?.fitLight) {
    const {physics, specs, jobs} = workerData;
    for (const id of jobs) {
        const model = encode(fit(physics, id, specs[id]));
        parentPort.postMessage({id, model}, [model.buffer]);
    }
}
