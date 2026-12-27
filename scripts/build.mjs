import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {scalarDefaults} from '../src/profiles.js';
import {bins, pedals, size, steps, stride} from '../src/light.js';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const zig = process.env.ZIG || 'zig';
const run = (program, ...args) => execFileSync(program, args, {stdio:'inherit'});
const symbols = ['prepare','calibrate','engage','shift','controls','telemetry','render','input','preset','tune'];
mkdirSync('build',{recursive:true});
mkdirSync('wasm',{recursive:true});

// Share the scalar wire format with JS without compiling any engine data into the simulator.
const fields = Object.keys(scalarDefaults);
writeFileSync('build/fields.h', `constexpr unsigned fieldCount = ${fields.length};
static void readFields(EngineSpec& s, const double* data) {
${fields.map((key, i) => `    s.${key} = static_cast<decltype(s.${key})>(data[${i}]);`).join('\n')}
}
`);

// Keep the light renderer's interpolation grid and memory layout in sync with its JS decoder.
writeFileSync('build/light-fields.h', `constexpr int size = ${size}, bins = ${bins}, stride = ${stride};
constexpr int speeds = ${steps}, loads = ${pedals.length};
constexpr float stops[loads] = {${pedals.map(x => Number.isInteger(x) ? x : x+'f').join(', ')}};
`);

for (const name of ['physics','profile','light']) {
    const file = 'wasm/' + name + '.wasm', obj = 'build/' + name + '.o';
    const light = name === 'light';
    const exports = light ? ['patches','coefficients','prepare','controls','render','telemetry'] : symbols;
    console.log(file);
    run(zig,'c++','-target','wasm32-wasi','-std=c++17','-O3','-ffast-math',
        ...(name === 'profile' ? ['-DPROFILE_STAGES'] : []),
        ...(light ? ['-msimd128'] : []),
        '-mllvm','-inline-threshold=1000','-Wall','-Wextra','-fno-exceptions','-fno-rtti',
        '-c',light ? 'cpp/light.cpp' : 'cpp/physics.cpp','-o',obj);
    run(zig,'cc','-target','wasm32-wasi','-mexec-model=reactor','-O3',
        ...exports.map(s=>'-Wl,--export='+s), ...(light ? ['-Wl,-z,stack-size=16384'] : []),
        '-fvisibility=default','-s',obj,'-o',file);
}
run(process.execPath,'scripts/calibrate.mjs');
