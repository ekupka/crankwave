import {fft} from '../src/fft.js';

// Welch-averaged power spectrum with a Hann window.
export function spectrum(x, rate) {
    const n = Math.min(16384, 1 << Math.floor(Math.log2(x.length)));
    if (n < 64) throw Error('too few samples');
    const win = new Float64Array(n);
    for (let i = 0; i < n; ++i) win[i] = 0.5 - 0.5 * Math.cos(2*Math.PI*i/n);
    const p = new Float64Array(n/2), re = new Float64Array(n), im = new Float64Array(n);
    let count = 0;
    for (let start = 0; start + n <= x.length; start += n/2) {
        for (let i = 0; i < n; ++i) { re[i] = x[start+i] * win[i]; im[i] = 0; }
        fft(re, im);
        for (let i = 0; i < n/2; ++i) p[i] += re[i]*re[i] + im[i]*im[i];
        ++count;
    }
    for (let i = 0; i < p.length; ++i) p[i] /= count;
    const hz = rate / n;
    const bin = f => Math.min(p.length - 1, Math.max(1, Math.round(f / hz)));
    const total = p.reduce((a,v) => a+v, 0);
    const band = (l,h) => p.subarray(bin(l), bin(h)).reduce((a,v) => a+v, 0);
    return {p, hz, bin, total, band};
}
