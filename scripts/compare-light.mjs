// Exercise the deployed worklet path under Node. Use --audio to skip the
// CPU run (including when running acoustic regression checks in npm test).
import assert from 'node:assert/strict';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {cpus} from 'node:os';
import {loadPhysics} from '../src/loader.js';
import {AutoDrive} from '../demo/drive.js';
import {analyze, compareAudio, edges, writeAudio} from './light-audio.mjs';

const rate = 48000, block = 128, perSecond = rate/block;
const keys = ['vw-kombi-1500','honda-super-cub','mercedes-of-1721'];
const audioOnly = process.argv.includes('--audio');
const dir = 'wav/light';
mkdirSync(dir,{recursive:true});

let Processor;
globalThis.fetch = async url => new Response(readFileSync(url));
globalThis.sampleRate = rate;
globalThis.AudioWorkletProcessor = class {
    port = {postMessage(data) { this.last = structuredClone(data); }};
};
globalThis.registerProcessor = (_,type) => { Processor = type; };
await import('../src/worklet.js');
const physics = await loadPhysics(undefined,{light:true});
const output = [[new Float32Array(block),new Float32Array(block)]];
const inputs = [];
const print = n => Number(n.toFixed(3));

function audition(p,t) {
    // Idle, first pull, shift, second pull, part throttle, coast.
    const points = [[0,0,0],[1,0,.92],[3.5,.84,0],[3.8,.46,.84],[5,.74,.3],
        [5.5,.74,0],[7.5,0,0],[8,0,0]];
    const i = points.findIndex(([end])=>end>t);
    const [start,from,gas] = points[i-1], [end,to] = points[i];
    const rpm = p.idle+(p.redline-p.idle)*(from+(to-from)*(t-start)/(end-start));
    return {rpm,gas};
}

function trace(id, name) {
    const p = physics.presets[id], drive = new AutoDrive(p);
    const seconds = {idle:2,load:2,drive:30,audition:8}[name];
    const hold = name === 'load';
    const start = {id, mic:0, rpm:hold ? Math.round(.7*p.redline) : p.idle, gas:hold ? .8 : 0};
    const events = [];
    for (let frame=0; frame<seconds*60; ++frame) {
        const t = frame/60;
        let controls = start;
        if (name === 'drive') {
            drive.advance(t);
            controls = {...start, rpm:drive.rpm, gas:drive.gas};
        } else if (name === 'audition') controls = {...start,...audition(p,t)};
        events[Math.ceil(frame*perSecond/60)] = {data:controls};
    }
    events.length = seconds*perSecond;
    return {start,events,seconds};
}

function make(rig, start) {
    const processorOptions = structuredClone({physics:rig,controls:start});
    return new Processor({processorOptions});
}

function run(processor, events, dest) {
    for (let i=0; i<events.length; ++i) {
        if (events[i]) processor.port.onmessage(events[i]);
        processor.process(inputs,output);
        if (dest) {
            dest[0].set(output[0][0],i*block);
            dest[1].set(output[0][1],i*block);
        }
    }
}

function warm(rig, program) {
    const processor = make(rig,program.start);
    for (let i=0; i<2*perSecond; ++i) processor.process(inputs,output);
    return processor;
}

function capture(rig, program) {
    const out = [new Float32Array(program.seconds*rate),new Float32Array(program.seconds*rate)];
    run(warm(rig,program),program.events,out);
    return out;
}

const cpu = process.threadCpuUsage ?? process.cpuUsage;
function measure(cases) {
    // Windows reports thread CPU in coarse ticks. Accumulate seconds of
    // CPU per renderer and measure elapsed time independently. Both sides
    // always play complete traces. Repeat the faster one more often.
    const {events,seconds} = cases[0].program;
    const groups = [0,1].map(k=>cases.map(({pair,program})=>warm(pair[k],program)));
    const rows = groups.map(()=>({cpu:0,wall:0,blocks:0}));
    const offsets = cases.map((_,i)=>Math.floor(i*events.length/cases.length));
    function play(voices) {
        if (voices.length === 1) return run(voices[0],events);
        // One block per car in turn. Stagger the drives to exercise the
        // working set of a real mix instead of timing one car at a time.
        for (let i=0; i<events.length; ++i) for (let j=0; j<voices.length; ++j) {
            const event = cases[j].program.events[(i+offsets[j])%events.length];
            if (event) voices[j].port.onmessage(event);
            voices[j].process(inputs,output);
        }
    }
    for (const group of groups) if (cases.length === 1) play(group);
    for (let round=0; round<(cases.length === 1 ? 4 : 1); ++round) {
        for (const k of (round%2 ? [1,0] : [0,1])) {
            const repeats = (k ? 16 : 1)*30/seconds;
            const start = cpu(), time = performance.now();
            for (let j=0; j<repeats; ++j) play(groups[k]);
            const wall = performance.now()-time;
            const {user,system} = cpu(start);
            rows[k].wall += wall*1000;
            rows[k].cpu += user+system;
            rows[k].blocks += events.length*repeats*cases.length;
        }
    }
    const [full,light] = rows.map(r=>({cpuUs:r.cpu/r.blocks,wallUs:r.wall/r.blocks,blocks:r.blocks}));
    return {full,light,cpuSpeedup:full.cpuUs/light.cpuUs,wallSpeedup:full.wallUs/light.wallUs};
}

const report = {host:cpus()[0].model.trim(),node:process.version,platform:process.platform,
    cpuClock:process.threadCpuUsage ? 'thread' : 'process', rate, block, edges, setup:[], audio:[], performance:[]};
const reel = [], rigs = [];
for (const key of keys) {
    const id = physics.presets.findIndex(p=>p.key===key);
    const p = physics.presets[id];
    const full = {module:physics.module,presets:{[id]:p}};
    const start = performance.now();
    const light = physics.lightVoice(id);
    const prepareMs = performance.now()-start;
    const pair = [full,light];
    rigs.push({key,id,pair});
    const init = pair.map(rig=>{
        const controls = {id,rpm:p.idle,gas:0,mic:0};
        make(rig,controls);
        const times = Array.from({length:15},()=>{
            const t = performance.now();
            make(rig,controls);
            return performance.now()-t;
        });
        return times.sort((a,b)=>a-b)[7];
    });
    report.setup.push({key,prepareMs,fullVoiceMs:init[0],lightVoiceMs:init[1]});
    for (const name of ['idle','load','drive','audition']) {
        const program = trace(id,name);
        const clips = pair.map(rig=>capture(rig,program));
        const firing = ['idle','load'].includes(name) ? program.start.rpm*p.firingsPerRev/60 : 0;
        const comparison = compareAudio(...clips.map(clip=>analyze(clip,firing,p.count)));
        report.audio.push({key,name,...comparison});
        if (name==='audition') {
            if (reel.length) reel.push(.6);
            reel.push(clips[0],.3,clips[1]);
            writeAudio(dir+'/'+key+'-ab.wav',clips[0],.3,clips[1]);
        }
        if (name==='drive') {
            writeAudio(dir+'/'+key+'-full.wav',clips[0]);
            writeAudio(dir+'/'+key+'-light.wav',clips[1]);
        }
    }
}
writeAudio(dir+'/comparison.wav',...reel);
console.table(report.audio.map(r => ({
    key:r.key, name:r.name, 'RMS Δ':print(r.rmsDB), '100 ms MAE':print(r.levelErrorDB),
    'orders MAE':r.orderErrorDB === null ? '' : print(r.orderErrorDB),
    'band MAE':print(r.bandErrorDB), 'short MAE':print(r.shortErrorDB),
    'short p90':print(r.shortP90DB), 'pulse Δ':print(r.contrastDB),
    'dominant Hz':r.full.dominantHz ? [r.full,r.light].map(x => print(x.dominantHz)).join(' / ') : ''
})));
if (!audioOnly) {
    console.log(report.host,report.node,'microseconds per 128 stereo frames,',report.cpuClock,'CPU clock');
    console.table(report.setup);
    function time(key,name,cases) {
        const result = measure(cases);
        report.performance.push({key,name,...result});
        console.log(key,name,print(result.full.cpuUs),print(result.light.cpuUs),
            print(result.cpuSpeedup)+'x CPU',print(result.wallSpeedup)+'x elapsed');
    }
    for (const {key,id,pair} of rigs) for (const name of ['idle','load','drive'])
        time(key,name,[{pair,program:trace(id,name)}]);
    time('12 voices','drive',Array.from({length:12},(_,i)=>{
        const {id,pair} = rigs[i%rigs.length];
        return {pair:[pair[0],physics.lightVoice(id)],program:trace(id,'drive')};
    }));
}
writeFileSync(dir+'/'+(audioOnly?'audio':'results')+'.json',JSON.stringify(report,null,2)+'\n');
console.log('Wrote',dir+'/comparison.wav — full then light for each vehicle');
for (const r of report.audio) {
    const label = r.key+' '+r.name;
    assert(Math.abs(r.rmsDB) < .6 && r.levelErrorDB < 1, label+' level');
    assert(r.bandErrorDB < 1 && r.shortErrorDB < 1.8, label+' spectral balance');
    assert(Math.abs(r.contrastDB) < 2.5, label+' pulse contrast');
    assert(Math.abs(r.sideDB) < 1, label+' stereo width');
    if (r.full.dominantHz) {
        assert.equal(r.light.dominantHz,r.full.dominantHz,label+' strongest crank order');
        assert(r.orderErrorDB < 2.5, label+' level of strongest five orders');
        assert(Math.abs(r.light.firingDB-r.full.firingDB)<3, label+' firing level');
    }
}
for (const r of report.performance) {
    assert(r.cpuSpeedup>=10, r.key+' '+r.name+' missed the 10x CPU target');
}
