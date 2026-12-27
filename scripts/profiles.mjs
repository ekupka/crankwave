import {readFile} from 'node:fs/promises';
import {readProfiles} from '../src/profiles.js';

export const loadProfiles = options => readProfiles(async file => {
    const url = new URL('../src/engines/' + file, import.meta.url);
    const text = await readFile(url, 'utf8');
    try { return JSON.parse(text); }
    catch (error) { throw Error('Invalid JSON in ' + file + ': ' + error.message); }
}, options);
