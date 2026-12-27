import {loadLibrary} from '../src/loader.js';
import {batches, summarize} from './profiling.js';

const $ = id => document.getElementById(id);
const names = {full:'Normal', light:'Light', stages:'Normal stages'};
const standardStages = [
    'Pedals, gearbox & crank angle', 'Pipe wave arrivals',
    'Ignition & valve timing', 'Piston motion, compression & burn',
    'Exhaust valves & gas flow', 'Intake valves & runners',
    'Intake manifold & throttle', 'Collectors, mufflers & tailpipes',
    'Crank torque & drivetrain', 'Mechanical sound',
    'Road noise & source gains', 'Stereo microphone mix',
    'Ground reflection, room & high-pass', 'Automatic gain',
    'Output gain & limiter'
];
let library, preset, stages, worker, revision = 0;
let results = {};

function breakdown(shares) {
    const units = preset.firingsPerRev === preset.count / 3 ? 'Rotor faces' : 'Cylinders';
    const groups = {
        0:['Engine controls', '#ff895a'], 2:[units + ' × ' + preset.count, '#ffbc66'],
        6:['Airflow & drivetrain', '#66d1c0'], 11:['Studio', '#92afff']
    };
    const peak = Math.max(...shares);
    $('bottleneck').textContent = 'Largest estimated share · ' + stages[shares.indexOf(peak)] +
        ' (' + (100 * peak).toFixed(1) + '%)';
    $('rows').replaceChildren();
    let color;
    stages.forEach((name, i) => {
        if (groups[i]) {
            const heading = document.createElement('h3');
            heading.textContent = groups[i][0];
            color = heading.style.color = groups[i][1];
            $('rows').append(heading);
        }
        const row = document.createElement('div');
        row.className = 'stages';
        row.style.setProperty('--color', color);
        const share = shares[i];
        row.innerHTML = `<div><small>${String(i+1).padStart(2,'0')}</small>${name}</div>
            <div class="track"><div style="width:${share / peak * 100}%"></div></div>
            <b>${share ? (share * results.full.mean).toFixed(2) : '—'}</b>
            <span>${share ? (share * 100).toFixed(1) + '%' : '—'}</span>`;
        $('rows').append(row);
    });
    $('pipeline').hidden = false;
}

function chart() {
    const width = $('plot').clientWidth;
    const span = width - 66;
    const max = Math.max(1, ...Object.values(results).flatMap(r => r.samples)) * 1.12;
    const y = t => 148 - 135 * t / max;
    const x = i => 46 + span * i / (batches - 1);
    $('plot').setAttribute('viewBox', '0 0 ' + width + ' 172');
    let svg = [0, .25, .5, .75, 1].map(f =>
        `<path d="M46 ${y(max*f)}h${span}"/><text x="38" y="${y(max*f)+4}" text-anchor="end">${(max*f).toFixed(max < 10 ? 1 : 0)}</text>`
    ).join('') + [0,11,23,35,47].map(i =>
        `<text text-anchor="middle" x="${x(i)}" y="166">${i+1}</text>`).join('');
    for (const [mode, {samples}] of Object.entries(results)) {
        const points = samples.map((t, i) => x(i) + ',' + y(t)).join(' ');
        svg += `<g class="${mode}"><polyline points="${points}"/>` +
            samples.map((t, i) => `<circle cx="${x(i)}" cy="${y(t)}" r="2.5">
                <title>${names[mode]} · Batch ${i+1} · ${t.toFixed(2)} µs</title></circle>`).join('') + '</g>';
    }
    $('plot').innerHTML = svg;
}
window.addEventListener('resize', chart);

function renderResults(modes) {
    $('results').innerHTML = modes.map(mode => {
        const r = results[mode];
        return `<div class="result ${mode}">
            <strong>${names[mode]}</strong>
            <div>Mean / block<b>${r ? r.mean.toFixed(2) + ' µs' : '—'}</b></div>
            <div>95th percentile<b>${r ? r.tail.toFixed(2) + ' µs' : '—'}</b></div>
            <div>Budget used<b>${r ? r.percent.toFixed(2) + '%' : '—'}</b></div>
            <div>Time left<b>${r ? r.left.toFixed(2) + ' ms' : '—'}</b></div>
        </div>`;
    }).join('');
    chart();
}

function exportCsv(rpm, gas, shares) {
    const catalog = $('catalog').value;
    const rows = [['catalog','key','engine','rpm','throttle_percent','quality','mean_us_per_block',
        'p95_us_per_block','budget_percent','time_left_ms','stage','estimated_us_per_block','share_percent']];
    for (const [mode, r] of Object.entries(results)) {
        const values = [catalog, preset.key, preset.name, rpm, gas, names[mode], r.mean.toFixed(4),
            r.tail.toFixed(4), r.percent.toFixed(4), r.left.toFixed(4)];
        if (mode === 'full' && shares) {
            shares.forEach((s, i) => rows.push([...values, stages[i], s ? (s*r.mean).toFixed(4) : '', s ? (s*100).toFixed(3) : '']));
        } else rows.push([...values, '', '', '']);
    }
    const csv = rows.map(row => row.map(x => '"' + String(x).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    const link = document.createElement('a');
    link.download = `crankwave-lab-${catalog}-${preset.key}-${$('quality').value}-${rpm}rpm-${gas}pct.csv`;
    link.href = URL.createObjectURL(new Blob([csv], {type:'text/csv'}));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function reset() {
    ++revision;
    worker?.terminate();
    results = {};
    $('progress').value = 0;
    $('run').textContent = 'Run profile';
    $('csv').disabled = true;
    $('csv').onclick = null;
    $('pipeline').hidden = true;
    $('status').textContent = 'Ready';
    for (const id of ['settings', 'comparison', 'error', 'results', 'plot']) $(id).replaceChildren();
}

async function run() {
    reset();
    const token = revision;
    const rpm = +$('rpm').value, gas = +$('gas').value;
    const quality = $('quality').value;
    const modes = quality === 'both' ? ['full', 'light'] : [quality];
    $('settings').textContent = `${preset.name} · ${rpm} RPM · ${gas}% throttle · Outside`;
    $('status').textContent = 'Preparing…';
    $('run').textContent = 'Restart';
    renderResults(modes);

    function finish(error) {
        worker?.terminate();
        $('run').textContent = 'Run again';
        $('status').textContent = error ? 'Stopped' : 'Complete';
        if (error) $('error').textContent = error;
    }

    try {
        let light;
        if (modes.includes('light')) {
            try {
                await library.enableLight();
                if (token !== revision) return;
                light = library.physics.lightVoice($('engine').selectedIndex);
            } catch (error) {
                if (token !== revision) return;
                if (quality === 'light') throw error;
                $('error').textContent = 'Light unavailable. ' + error.message;
                modes.pop();
                renderResults(modes);
            }
        }
        const module = modes.includes('full') ? library.physics.module : undefined;
        const passes = module ? [...modes, 'stages'] : modes;
        worker = new Worker('profile-worker.js', {type:'module'});
        worker.onerror = () => {
            if (token === revision) finish('Worker unavailable. Run npm start and try again.');
        };
        worker.onmessage = ({data:{label, samples, completed, shares, done, error}}) => {
            if (token !== revision) return;
            if (error) return finish(error);
            if (done) {
                if (shares) breakdown(shares);
                const {full, light} = results;
                if (full && light && full.mean > 0)
                    $('comparison').textContent = 'Light used ' + (light.mean / full.mean * 100).toFixed(1) +
                        '% of Normal’s mean render time.';
                $('csv').disabled = false;
                $('csv').onclick = () => exportCsv(rpm, gas, shares);
                return finish();
            }
            const count = samples?.length ?? completed;
            $('progress').value = (passes.indexOf(label) + count / batches) / passes.length;
            $('status').textContent = names[label] + ' · ' + count + '/' + batches;
            if (samples) {
                results[label] = summarize(samples);
                renderResults(modes);
            }
        };
        worker.postMessage({module, preset, light, rpm, gas:gas / 100});
    } catch (error) {
        if (token === revision) finish(error.message);
    }
}

function select() {
    preset = library.physics.presets[$('engine').selectedIndex];
    const {key, idle, redline, prop} = preset;
    stages = [...standardStages];
    if (preset.firingsPerRev === preset.count) {
        stages[2] = 'Ignition timing';
        stages[4] = 'Exhaust ports & gas flow';
        stages[5] = 'Transfer ports, reeds & runners';
    }
    const legacy = $('catalog').value === 'legacy';
    const query = '?' + (legacy ? 'legacy&' : '') + 'engine=' + encodeURIComponent(key);
    history.replaceState(null, '', query);
    $('studioLink').href = './' + query;
    $('driveLink').href = legacy || prop ? 'drive.html' : 'drive.html' + query;
    $('rpm').min = idle;
    $('rpm').max = redline;
    $('rpm').value = Math.max(idle, Math.round(redline * .7));
    $('range').textContent = `${idle.toLocaleString('en-US')} RPM idle · ${redline.toLocaleString('en-US')} RPM redline`;
    if ($('controls').checkValidity()) run();
    else reset();
}

async function loadCatalog(key) {
    reset();
    $('status').textContent = 'Loading catalog…';
    $('catalog').disabled = $('engine').disabled = $('run').disabled = true;
    $('engine').replaceChildren();
    $('range').textContent = '';
    try {
        library = await loadLibrary(undefined, {legacy:$('catalog').value === 'legacy'});
        for (const p of library.physics.presets)
            $('engine').add(new Option(p.name, p.key, false, p.key === key));
        $('engine').disabled = $('run').disabled = false;
        select();
    } catch (error) {
        $('status').textContent = 'Catalog unavailable';
        $('error').textContent = error.message;
    } finally {
        $('catalog').disabled = false;
    }
}

$('controls').onsubmit = event => { event.preventDefault(); run(); };
$('catalog').onchange = () => loadCatalog();
$('engine').onchange = select;
$('quality').onchange = () => {
    if (!$('run').disabled && $('controls').checkValidity()) run();
    else reset();
};
$('rpm').oninput = $('gas').oninput = reset;
const params = new URLSearchParams(location.search);
$('catalog').value = params.has('legacy') ? 'legacy' : 'current';
loadCatalog(params.get('engine'));
