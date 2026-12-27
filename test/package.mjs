import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFile, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

// Install a real tarball outside the repository so package self-resolution can't hide missing files.
const dir = await mkdtemp(join(tmpdir(), 'crankwave-'));
const npm = (args, cwd = dir) => execFileSync(process.execPath, [process.env.npm_execpath, ...args],
    {cwd, encoding: 'utf8'});
try {
    const [pkg] = JSON.parse(npm(['pack', '--json', '--pack-destination', dir], process.cwd()));
    assert.equal(pkg.name, 'crankwave');
    assert(!pkg.files.some(f => f.path === 'wasm/profile.wasm'));
    await writeFile(join(dir, 'package.json'), JSON.stringify({
        private: true, type: 'module', scripts: {assets: 'crankwave-assets public/motors'}
    }));
    npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', './' + pkg.filename]);
    await readFile(join(dir, 'node_modules/crankwave/src/index.d.ts'));
    npm(['run', 'assets']);
    await copyFile(new URL('module.mjs', import.meta.url), join(dir, 'module.mjs'));
    const base = new URL('public/motors/', pathToFileURL(join(dir, 'module.mjs')));
    execFileSync(process.execPath, ['module.mjs', base.href], {cwd: dir, stdio: 'inherit'});
    console.log('Verified installed package and deployed runtime assets');
} finally {
    await rm(dir, {recursive: true, force: true});
}
