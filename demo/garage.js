import {readProfiles} from '../src/profiles.js';

const search = document.querySelector('input');
const count = document.getElementById('count');
const list = document.querySelector('ul');

function entry(profile) {
    const item = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = profile.name;
    const details = document.createElement('small');
    const size = profile.litres < 1 ? Math.round(profile.litres * 1000) + ' cc' : profile.litres.toFixed(1) + ' L';
    details.textContent = [profile.category, size, profile.redline.toLocaleString('en-US') + ' rpm'].filter(Boolean).join(' · ');
    item.append(name, details);
    const query = '?engine=' + encodeURIComponent(profile.key);
    function link(page, url) {
        const a = document.createElement('a');
        a.textContent = page;
        a.setAttribute('aria-label', page + ' · ' + profile.name);
        a.href = url + query;
        item.append(a);
    }
    link('Lab', 'performance.html');
    link('Studio', './');
    if (!profile.propeller) link('Drive', 'drive.html');
    return item;
}

try {
    const profiles = await readProfiles(async file => {
        const response = await fetch('../src/engines/' + file);
        if (!response.ok) throw Error('Cannot load ' + file);
        return response.json();
    });
    function filter() {
        const term = search.value.trim().toLowerCase();
        const matches = profiles.filter(p => [p.name, p.category, p.key].join(' ').toLowerCase().includes(term));
        list.replaceChildren(...matches.map(entry));
        if (!matches.length) list.textContent = 'No matching engines. Try a different name or category.';
        count.textContent = matches.length + ' of ' + profiles.length + ' engines';
    }
    search.oninput = filter;
    filter();
} catch (error) {
    count.textContent = 'Catalog unavailable';
    list.textContent = error.message;
}
