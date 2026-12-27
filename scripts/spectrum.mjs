import {readFileSync} from 'node:fs';
import {spectrum} from './welch.mjs';

// Restate an audible defect in signal terms before fixing it: print each
// file's level, band-energy shares and spectral peaks, or the per-band
// difference between two files. "Muffled" should come out as the top bands
// losing share, "added hiss" as a rising floor between peaks.
// Usage: node scripts/spectrum.mjs a.wav [b.wav]

const names = process.argv.slice(2);
if (!names.length || names.length > 2) {
    console.error('Usage: node scripts/spectrum.mjs a.wav [b.wav]');
    process.exit(1);
}

function readWave(path) {
    const b = readFileSync(path);
    if (b.toString('ascii',0,4) !== 'RIFF' || b.toString('ascii',8,12) !== 'WAVE')
        throw Error(path + ': not a RIFF/WAVE file');
    let fmt, data;
    for (let p = 12; p + 8 <= b.length; p += 8 + b.readUInt32LE(p+4) + (b.readUInt32LE(p+4) & 1)) {
        const id = b.toString('ascii',p,p+4);
        if (id === 'fmt ') fmt = p + 8;
        if (id === 'data') { data = p + 8; break; }
    }
    if (fmt === undefined || data === undefined) throw Error(path + ': missing fmt/data chunk');
    const format = b.readUInt16LE(fmt), channels = b.readUInt16LE(fmt+2);
    const rate = b.readUInt32LE(fmt+4), bits = b.readUInt16LE(fmt+14);
    const bytes = bits >> 3, frames = Math.floor((b.length - data) / (bytes * channels));
    const x = new Float32Array(frames);
    for (let i = 0; i < frames; ++i) {
        let s = 0;
        for (let c = 0; c < channels; ++c) {
            const o = data + (i * channels + c) * bytes;
            if (format === 3 && bits === 32) s += b.readFloatLE(o);
            else if (format === 1 && bits === 16) s += b.readInt16LE(o) / 32768;
            else if (format === 1 && bits === 8) s += (b.readUInt8(o) - 128) / 128;
            else if (format === 1 && bits === 32) s += b.readInt32LE(o) / 2147483648;
            else throw Error(path + ': unsupported format ' + format + '/' + bits);
        }
        x[i] = s / channels;
    }
    return {rate, x};
}

const db = v => 10 * Math.log10(v + 1e-20);
const edges = [25, 50, 100, 160, 400, 1000, 4000, 12000];

function analyze(path) {
    const {rate, x} = readWave(path);
    const {p, hz, bin, total, band} = spectrum(x, rate);
    let peak = 0, rms = 0;
    for (const s of x) { rms += s*s; peak = Math.max(peak, Math.abs(s)); }
    rms = Math.sqrt(rms / x.length);
    // Strongest local maxima, frequency refined by parabolic interpolation.
    const peaks = [];
    for (let i = bin(20); i < p.length - 1; ++i)
        if (p[i] > p[i-1] && p[i] >= p[i+1]) peaks.push(i);
    peaks.sort((a,b) => p[b] - p[a]);
    const top = peaks.slice(0,7).map(i => {
        const a = db(p[i-1]), c = db(p[i+1]), d = 0.5*(a-c)/(a-2*db(p[i])+c);
        return Math.round((i + (Number.isFinite(d) ? d : 0)) * hz) + ' Hz ' + db(p[i]/p[peaks[0]]).toFixed(0) + ' dB';
    });
    return {rate, x, p, total, band, rms, peak, top};
}

const reports = names.map(analyze);
for (const [i,r] of reports.entries())
    console.log(names[i] + ':', (r.x.length/r.rate).toFixed(1) + ' s', r.rate, 'Hz,',
        'RMS', db(r.rms*r.rms).toFixed(1), 'dB, peak', db(r.peak*r.peak).toFixed(1), 'dB');

const share = r => edges.slice(0,-1).map((l,k) => db(r.band(l, edges[k+1]) / r.total));
const shares = reports.map(share);
const col = (v,w=12) => String(v).padStart(w);
console.log('Band energy, dB of total'.padEnd(30), ...names.map(s => col(s.slice(-12))), names.length > 1 ? '       delta' : '');
for (const k in edges.slice(0,-1)) {
    const label = (edges[k] + '-' + edges[+k+1] + ' Hz').padEnd(30);
    const cols = shares.map(s => col(s[k].toFixed(1)));
    const delta = names.length > 1 ? col((shares[1][k]-shares[0][k]).toFixed(1)) : '';
    console.log(label, ...cols, delta);
}
console.log('25-160 / 160-4000 Hz (dB)'.padEnd(30), ...reports.map(r =>
    col(db(r.band(25,160)/r.band(160,4000)).toFixed(1))),
    names.length > 1 ? col((db(reports[1].band(25,160)/reports[1].band(160,4000)) -
        db(reports[0].band(25,160)/reports[0].band(160,4000))).toFixed(1)) : '');
console.log('Level (dB)'.padEnd(30), ...reports.map(r => col(db(r.rms*r.rms).toFixed(1))),
    names.length > 1 ? col((db(reports[1].rms**2) - db(reports[0].rms**2)).toFixed(1)) : '');
for (const [i,r] of reports.entries())
    console.log(names[i], 'peaks:', r.top.join('  '));
