#!/usr/bin/env node
import {cp, mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const destination = process.argv[2];
if (!destination || process.argv.length !== 3) {
    console.error('Usage: crankwave-assets <destination>');
    process.exit(1);
}

// Keep relative imports inside the worklet intact, independent of the game's bundler.
await mkdir(destination, {recursive: true});
for (const file of ['src/engines', 'src/worklet.js', 'src/renderer.js', 'src/physics.js',
    'src/profiles.js', 'wasm/physics.wasm', 'wasm/light.wasm', 'wasm/light.bin', 'wasm/light-legacy.bin']) {
    await cp(new URL('../' + file, import.meta.url), join(destination, file), {recursive: true});
}
