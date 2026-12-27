import assert from 'node:assert/strict';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {PhysicsEngine, catalog} from '../src/physics.js';
import {loadProfiles} from './profiles.mjs';

const rate = 48000;
const profiles = await loadProfiles();
const dirs = process.argv.slice(2);
if (!dirs.length) dirs.push('wasm');
mkdirSync('wav', {recursive:true});

// Hold the studio gain constant. No intake, mechanical, road, room or compressor.
function capture(module, preset, seconds, controls) {
    const v = new PhysicsEngine({module, presets:[preset]});
    v.params.set([1,0,0,0,1,0,173,191,0,.8,0,1,.6,30,2600,...preset.defaults,900,100,1.6]);
    v.engine.tune();
    const samples = new Float32Array(seconds * rate);
    for (let i = 0; i < samples.length; i += 128) {
        v.controls(controls(i / rate));
        v.engine.render(128);
        for (let j = 0; j < 128; j++) {
            const x = (v.stereo[2*j] + v.stereo[2*j+1]) / 2;
            assert(Number.isFinite(x) && Math.abs(x) <= 1, preset.name);
            samples[i+j] = x;
        }
    }
    return samples;
}

function measure(samples) {
    let power = 0, diff = 0, last = samples[0];
    for (const x of samples) {
        power += x*x;
        diff += (x-last)**2;
        last = x;
    }
    assert(power > 0 && diff > 0);
    return {rmsDB:10*Math.log10(power/samples.length), brightnessDB:10*Math.log10(diff/power)};
}

// Hann-windowed tone powers on a log frequency grid. Use a shared dB scale.
function spectrum(samples) {
    const n = 2048, window = Float64Array.from({length:n}, (_,i)=>.5-.5*Math.cos(2*Math.PI*i/n));
    return Array.from({length:96}, (_,k)=>{
        const c = 2*Math.cos(2*Math.PI*50*200**(k/95)/rate);
        const row = [];
        for (let start=0; start+n<=samples.length; start+=1200) {
            let a=0,b=0;
            for (let i=0; i<n; ++i) {
                const y = samples[start+i]*window[i]+c*a-b;
                b=a; a=y;
            }
            row.push(Math.round(10*Math.log10(1e-12+16*(a*a+b*b-c*a*b)/(n*n))));
        }
        return row;
    });
}

const clips = [], results = [], charts = [];
function add(label, x) {
    results.push({label, ...measure(x)});
    charts.push(spectrum(x));
    const fade = rate*.02;
    for (let i=0; i<fade; ++i) {
        x[i] *= i/fade;
        x[x.length-1-i] *= i/fade;
    }
    clips.push(x);
}

for (const dir of dirs) {
    const module = new WebAssembly.Module(readFileSync(join(dir,'physics.wasm')));
    const grom = profiles[6];
    const length = grom.exhaust.reduce((sum,p)=>sum+p[0],0);
    const [stock,straight] = catalog(module,[grom,{...grom,exhaust:[[length,.028,9200,.98]]}]);
    straight.gains = stock.gains;
    for (const p of [stock,straight]) {
        const x = capture(module,p,8,t=>({
            rpm: t<2 ? p.idle : t<5 ? 5200 : Math.max(p.idle,5200-1900*(t-5)),
            gas: +(t>=2 && t<5)
        }));
        add(dir+' / Grom '+(p===stock?'stock':'straight'),x);
    }
    const split = catalog(module,[1,2,4].map(n=>({...grom,steep:0,exNoise:0,
        exhaust:Array.from({length:n},()=>[1/n,.028,4500,1])})));
    const stats = split.map(p=>{
        p.gains = split[0].gains;
        const x = capture(module,p,4,()=>({rpm:5200,gas:1}));
        return {sections:p.pipes,...measure(x.subarray(2*rate))};
    });
    console.log(dir,'uniform tube at 5200 rpm');
    console.table(stats);
    if (dir === 'wasm') {
        const range = key => Math.max(...stats.map(s=>s[key]))-Math.min(...stats.map(s=>s[key]));
        assert(range('rmsDB') < 1, 'subdivision changed level');
        assert(range('brightnessDB') < 1, 'subdivision changed brightness');
    }
}
console.table(results);
const size = clips.reduce((s,x)=>s+x.length*2,0);
const wav = Buffer.alloc(44+size);
wav.write('RIFF'); wav.writeUInt32LE(size+36,4); wav.write('WAVEfmt ',8);
wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
wav.writeUInt32LE(rate,24); wav.writeUInt32LE(2*rate,28); wav.writeUInt16LE(2,32);
wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(size,40);
let pos=44;
for (const clip of clips) for (const x of clip) {
    wav.writeInt16LE(Math.round(32767*x),pos);
    pos+=2;
}
writeFileSync('wav/exhaust.wav',wav);
const escape = s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;');
const panels = results.map(({label,rmsDB},i)=>
    '<h2>'+escape(label)+' · '+rmsDB.toFixed(1)+' dBFS</h2><button onclick="player.currentTime='+8*i+';player.play()">Play from '+8*i+' s</button><canvas width="320" height="96"></canvas>').join('');
writeFileSync('wav/exhaust.html', '<!doctype html><meta charset="utf-8"><title>Crankwave Lab · Exhaust comparison</title>'+
    '<style>body{background:#101722;color:#eee;font:16px system-ui;max-width:900px;margin:auto}canvas{display:block;width:100%;margin:10px 0}h2{font-size:17px}audio{width:100%}</style>'+
    '<p style="color:#ff7138">Crankwave Lab</p><h1>Honda Grom exhaust</h1><audio id="player" controls src="exhaust.wav"></audio>'+
    '<p>Idle 0–2 s · Loaded 2–5 s · Lift and coast 5–8 s</p><p>Frequency runs from 50 Hz at the bottom to 10 kHz at the top on a log scale. Dark blue to gold spans −90 to −20 dBFS.</p>'+
    panels+'<script>const charts='+JSON.stringify(charts)+';document.querySelectorAll("canvas").forEach((el,i)=>{const ctx=el.getContext("2d");charts[i].forEach((row,y)=>row.forEach((db,x)=>{const t=Math.min(1,Math.max(0,(db+90)/70));ctx.fillStyle="rgb("+Math.round(10+245*t*t)+","+Math.round(22+190*t)+","+Math.round(54+105*Math.sin(t*Math.PI))+")";ctx.fillRect(x,95-y,1,1)}))})</script>');
