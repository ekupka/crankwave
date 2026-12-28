import assert from 'node:assert/strict';
import {pack, readProfiles} from '../src/profiles.js';

const read = (files, ids = Object.keys(files)) =>
    readProfiles(file => file === 'index.json' ? ids : files[file.slice(0, -5)]);

const base = {
    name: 'Base', diesel: true, idle: 900, crackle: 0.5,
    cyl: [[0, 0, 0.4], [360, 0, 0.45]],
    exhaust: [[1, 0.05, 8000, 0.98], [0.5, 0.06, 7000, 0.95]]
};
const variant = {name: 'Variant', preset: 'base', idle: 800, exhaust: [[0.5, 0.07, 10000, 0.9]]};
const child = {name: 'Child', preset: 'variant', diesel: false, crackle: 0};
const [c, b, v] = await read({child, base, variant});
assert.equal(c.name, 'Child');
assert.equal(c.idle, 800);
assert.equal(c.redline, 6500);
assert.equal(c.diesel, false);
assert.equal(c.crackle, 0);
assert.deepEqual(c.cyl, base.cyl);
assert.deepEqual(c.exhaust, variant.exhaust);
assert.equal(b.exhaust.length, 2);
assert.equal(b.idle, 900);
assert.equal(v.diesel, true);
assert.equal(b.pilotShare, 0);
assert.equal(b.caseHz, 0);
assert.equal(b.shellMm, 0);
assert.equal(b.burnDilution, 0);
assert.equal(b.accessory, 0);
const [bike, short] = await read({
    bike: {...base, diesel: false, caseHz: 195, shellHz: 138, shellMm: 1},
    short: {preset: 'bike', shellHz: 185}
});
assert.equal(short.caseHz, bike.caseHz);
assert.equal(short.shellMm, 1);
assert.equal(short.shellHz, 185);
assert.equal(b.lateShare, 0);
const split = {preset: 'base', pilotShare: 0.1, twinPilot: true, lateShare: 0.04};
const [, , main] = await read({base, split, main: {
    preset: 'split', pilotShare: 0, twinPilot: false, lateShare: 0
}});
assert.equal(main.pilotShare + main.lateShare, 0);

const [parent, inherited, reset] = await read({
    base: {...base, borePositions: [1, -1], rattleHz: 76}, variant,
    child: {...child, rattleHz: 0, borePositions: [-1, 1]}
});
assert.deepEqual(inherited.borePositions, parent.borePositions);
assert.equal(inherited.rattleHz, 76);
assert.equal(reset.rattleHz, 0);
assert.deepEqual(reset.borePositions, [-1, 1]);
// Equal and shared pipes still have independent bores. A lone bank member is centered.
const [shared] = await read({base: {...base, cyl: [[0,0,.4,0], [240,1,.3], [480,0,.4,0]]}});
assert.deepEqual(pack(shared).slice(-23, -8), [0,0,.4,0,-1, 240,1,.3,-1,0, 480,0,.4,0,1]);
assert.deepEqual(pack(shared), pack({...shared, borePositions: [-1,0,1]}));
assert.notDeepEqual(pack(shared), pack({...shared, borePositions: [1,0,-1]}));

await assert.rejects(read({base}, ['base','base']), /unique/);
await assert.rejects(read({base}, ['../base']), /index.json/);
await assert.rejects(read({variant}), /variant.json: unknown preset base/);
await assert.rejects(read({a: {preset: 'a'}}), /a -> a/);
await assert.rejects(read({a: {preset: 'b'}, b: {preset: 'a'}}), /a -> b -> a/);
for (const invalid of [
    {redLine: 7000}, {redline: 500}, {idle: '900'}, {gears: 2.5}, {diesel: 1},
    {bodyHz: -1}, {bodyHz: 24000}, {panelHz: 53}, {bodyHz: 78, panelHz: -1},
    {rattleHz: -1}, {rattleHz: 24000}, {rattleHz: '78'},
    {caseHz: 185}, {diesel: false, caseHz: -1}, {diesel: false, caseHz: 24000},
    {diesel: false, kind: 'TwoStroke', caseHz: 185},
    {burnDilution: 2}, {diesel: false, burnDilution: -1}, {diesel: false, burnDilution: 5},
    {diesel: false, kind: 'TwoStroke', burnDilution: 2}, {accessory: -1},
    {shellMm: 1}, {shellHz: 150, shellMm: -1}, {shellHz: 150, shellMm: 0.01},
    {borePositions: null}, {borePositions: [0]}, {borePositions: [0, 1.01]},
    {borePositions: [-1.1, 0]}, {borePositions: [0, NaN]}, {borePositions: [0, '1']},
    {pilotShare: 0.1, burnDur: 0.5}, {lateShare: 0.1, burnDur: 151},
    {pilotShare: -0.01}, {pilotShare: 0.26}, {pilotSpacing: 2}, {pilotSpacing: 21},
    {twinPilot: true}, {twinPilot: 1}, {lateShare: -1}, {lateShare: 0.21},
    {lateDelay: 9}, {lateDelay: 71}, {diesel: false, pilotShare: 0.1},
    {shellHz: 24000}, {tipHighpassHz: -1},
    {kind: 'invalid'}, {cyl: []}, {cyl: [[0, 1, 0.5]]}, {cyl: [[0, 0, 0.5, 2]]},
    {exhaust: []}, {exhaust: [[0.5, 0.07, 10000]]}, {block: [1,2]}, {crossAfter: 2}
]) {
    await assert.rejects(read({base, bad: {preset: 'base', ...invalid}}), /bad.json/);
}
console.log('Verified profile inheritance and validation');
