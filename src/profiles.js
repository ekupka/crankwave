// scripts/build.mjs generates the WASM field assignments in this same order.
export const scalarDefaults = {
    kind: 'FourStroke', diesel: false,
    litres: 2, boreStroke: 1, compression: 10.5, rodRatio: 1.7,
    idle: 850, redline: 6500, inertia: 0.12, breath: 1,
    evo: 128, evc: 374, ivo: 346, ivc: 588,
    friction: 1, burnVar: 0.03, burnDur: 52, flap: false,
    headerDia: 0.042, crossAfter: -1, crossMix: 0, steep: 1, exNoise: 1, airHz: 11000,
    runnerLen: 0.32, plenum: 3, ductLen: 0.45,
    blown: 'None', boostBar: 0, spool: 1, whistle: 1, bov: 'None',
    crackle: 0, exLevel: 1, inLevel: 0.35, mechLevel: 0.18, gearWhine: 0,
    mass: 1400, vmax: 260, gears: 6, spread: 4.2, shiftTime: 0.22,
    grip: 0.9, squeal: 1, pedalTime: 0.2,
    propeller: false, propGear: 1, propBlades: 3, propLevel: 0.5,
    bodyHz: 0, panelHz: 0, shellHz: 0, tipHighpassHz: 80, rattleHz: 0,
    pilotShare: 0, pilotSpacing: 8, twinPilot: false, lateShare: 0, lateDelay: 28,
    caseHz: 0, shellMm: 0, burnDilution: 0, accessory: 0
};

const enums = {
    kind: ['FourStroke', 'TwoStroke', 'Rotary'],
    blown: ['None', 'Turbo', 'Roots'],
    bov: ['None', 'BlowOff', 'Flutter']
};

const defaults = {...scalarDefaults, block: [850, 1900, 3600]};
const fields = new Set([...Object.keys(defaults), 'preset', 'name', 'blurb', 'category', 'cyl', 'borePositions', 'exhaust']);
const validId = id => typeof id === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id);

// The manifest defines public IDs. Resolve parents independently of that order.
export async function readProfiles(readFile, {legacy = false} = {}) {
    const read = file => readFile(legacy ? 'legacy_profiles/' + file : file);
    const ids = await read('index.json');
    if (!Array.isArray(ids) || !ids.length || !ids.every(validId) || new Set(ids).size !== ids.length)
        throw Error('engines/index.json must list unique engine IDs');
    const files = new Map(await Promise.all(ids.map(async id => [id, await read(id + '.json')])));
    const resolved = new Map();

    function resolve(id, chain = []) {
        if (resolved.has(id)) return resolved.get(id);
        if (chain.includes(id)) throw Error('Circular preset: ' + [...chain, id].join(' -> '));
        const file = files.get(id);
        if (!file || typeof file !== 'object' || Array.isArray(file))
            throw Error(id + '.json must contain an object');
        for (const key of Object.keys(file))
            if (!fields.has(key)) throw Error(id + '.json: unknown field ' + key);
        const {preset, ...overrides} = file;
        if (preset !== undefined && !files.has(preset))
            throw Error(id + '.json: unknown preset ' + preset);
        const parent = preset === undefined ? defaults : resolve(preset, [...chain, id]);
        const spec = {...parent, ...overrides, key: id};
        validate(id, spec);
        resolved.set(id, spec);
        return spec;
    }
    return ids.map(id => resolve(id));
}

function validate(id, s) {
    function check(ok, field) {
        if (!ok) throw Error(id + '.json: invalid ' + field);
    }
    check(typeof s.name === 'string' && s.name.trim(), 'name');
    check(s.blurb === undefined || typeof s.blurb === 'string', 'blurb');
    check(s.category === undefined || typeof s.category === 'string', 'category');
    for (const [key, value] of Object.entries(scalarDefaults)) {
        if (enums[key]) check(enums[key].includes(s[key]), key);
        else if (typeof value === 'boolean') check(typeof s[key] === 'boolean', key);
        else check(Number.isFinite(s[key]), key);
    }
    for (const key of ['litres','boreStroke','idle','inertia','breath','burnDur','headerDia',
        'runnerLen','plenum','ductLen','spool','mass','vmax','spread','shiftTime','pedalTime'])
        check(s[key] > 0, key);
    check(s.pilotShare >= 0 && s.pilotShare <= 0.25, 'pilotShare');
    check(s.pilotSpacing >= 3 && s.pilotSpacing <= 20, 'pilotSpacing');
    check(!s.twinPilot || s.pilotShare > 0, 'twinPilot requires pilotShare');
    check(s.lateShare >= 0 && s.lateShare <= 0.2, 'lateShare');
    check(s.lateDelay >= 10 && s.lateDelay <= 70, 'lateDelay');
    if (s.pilotShare || s.lateShare) {
        check(s.diesel, 'split injection requires diesel');
        // Leave room for the late burn before even a two-stroke wraps at 180 degrees.
        check(s.burnDur >= 1 && s.burnDur <= 150, 'burnDur');
    }
    check(s.compression > 1, 'compression');
    check(s.rodRatio > 0.5, 'rodRatio');
    check(s.redline > s.idle, 'redline');
    for (const key of ['gears','propBlades'])
        check(Number.isInteger(s[key]) && s[key] > 0 && s[key] <= 0x7fffffff, key);
    check(s.blown === 'None' || s.boostBar > 0, 'boostBar');
    for (const key of ['bodyHz','panelHz','shellHz','tipHighpassHz','rattleHz','caseHz'])
        check(s[key] >= 0 && s[key] < 24000, key);
    check(!s.caseHz || (s.kind === 'FourStroke' && !s.diesel), 'caseHz requires a four-stroke gasoline engine');
    check(s.burnDilution >= 0 && s.burnDilution <= 4, 'burnDilution');
    check(!s.burnDilution || (s.kind === 'FourStroke' && !s.diesel), 'burnDilution requires a four-stroke gasoline engine');
    check(s.accessory >= 0, 'accessory');
    check(s.shellMm === 0 || (s.shellHz > 0 && s.shellMm >= 0.1), 'shellMm');
    check(!s.panelHz || s.bodyHz > 0, 'panelHz requires bodyHz');
    check(Array.isArray(s.block) && s.block.length === 3 &&
        s.block.every(hz => Number.isFinite(hz) && hz > 0 && hz < 24000), 'block');

    check(Array.isArray(s.cyl) && s.cyl.length > 0, 'cyl');
    if (s.borePositions !== undefined)
        check(Array.isArray(s.borePositions) && s.borePositions.length === s.cyl.length &&
            s.borePositions.every(x => Number.isFinite(x) && Math.abs(x) <= 1), 'borePositions');
    if (s.kind === 'Rotary') check(s.cyl.length % 3 === 0, 'rotor face count');
    const headers = [], banks = new Set();
    const cycle = s.kind === 'Rotary' ? 1080 : s.kind === 'TwoStroke' ? 360 : 720;
    for (const [i, row] of s.cyl.entries()) {
        const key = 'cyl[' + i + ']';
        check(Array.isArray(row) && [3,4].includes(row.length) && row.every(Number.isFinite), key);
        const [angle, bank, len, header = -1] = row;
        check(angle >= 0 && angle < cycle && Number.isInteger(bank) && bank >= 0 && len > 0, key);
        banks.add(bank);
        check(Number.isInteger(header) && header >= -1 && header <= headers.length, key + ' header');
        if (header === -1 || header === headers.length) headers.push(row);
        else check(headers[header][1] === bank && headers[header][2] === len, key + ' shared header');
    }
    check([...banks].every(b => b < banks.size), 'bank numbering');
    check(Array.isArray(s.exhaust) && s.exhaust.length > 0, 'exhaust');
    for (const [i, row] of s.exhaust.entries()) {
        check(Array.isArray(row) && row.length === 4 && row.every(Number.isFinite) &&
            row[0] > 0 && row[1] > 0 && row[2] > 0 && row[3] >= 0 && row[3] <= 1, 'exhaust[' + i + ']');
    }
    check(Number.isInteger(s.crossAfter) && s.crossAfter >= -1 && s.crossAfter < s.exhaust.length - 1, 'crossAfter');
}

// Without explicit geometry, space bores in row order within each bank.
function defaultPositions(cyl) {
    const counts = [], next = [];
    for (const [, bank] of cyl) {
        counts[bank] = (counts[bank] ?? 0) + 1;
        next[bank] = 0;
    }
    return cyl.map(([, bank]) => counts[bank] === 1 ? 0 : 2 * next[bank]++ / (counts[bank] - 1) - 1);
}

// Only numeric data crosses into WASM. A missing header ID gives a cylinder its own pipe.
export function pack(s) {
    const values = Object.keys(scalarDefaults).map(k => enums[k] ? enums[k].indexOf(s[k]) : Number(s[k]));
    values.push(...s.block);
    const positions = s.borePositions ?? defaultPositions(s.cyl);
    for (const [i, [angle, bank, len, header = -1]] of s.cyl.entries())
        values.push(angle, bank, len, header, positions[i]);
    for (const pipe of s.exhaust) values.push(...pipe);
    return values;
}
