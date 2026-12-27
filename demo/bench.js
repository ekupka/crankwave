import { Drive, AutoDrive } from './drive.js';
import {createNode, loadPhysics, loadWorklet} from '../src/loader.js';
import {createCompatNode} from './compat.js';

const $ = id => document.getElementById(id);
const legacy = new URLSearchParams(location.search).has('legacy');
const roadInstructions = $('instructions').textContent;
const canvas = document.querySelector('canvas');
const pen = canvas.getContext('2d');
const wave = new Float32Array(2048);
const sliders = [...document.querySelectorAll('aside input[type=range]')];
let physics, context, analyser, voice, gain, worker, ready, stopTimer;
let animation, id = 0, sweepStart = null, running = false;
let drive = null, previousTime, lastVolume, automatic = false, keyGas = 0;
let routeStart = null;
let revision = 0, pendingShift = 0;
let demo = false;
const held = new Set();
const keycaps = new Map([...document.querySelectorAll('kbd')].map(k => [k.textContent, k]));
const aliases = {ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→', ' ':'Space', '=':'+', '-':'−'};

const studioDefaults = [1,.55,.8,.6,1,.3,173,191,.16,.8,.55,1.15,.6,30,2600];
const studioSettings = [], dynamicsSettings = [];
const motorSettings = [];
let tuning;
function buildTuning() {
    const p = physics.presets[id];
    const panel = $('tuning');
    panel.replaceChildren();
    tuning = [...studioDefaults, ...p.defaults,900,100,1.6];
    const motor = motorSettings[id] ??= [];
    function group(title, offset, settings, rows) {
        const header = document.createElement('div');
        header.className = 'row groupHeading';
        header.innerHTML = '<h2></h2><button>Reset defaults</button>';
        header.firstChild.textContent = title;
        header.lastChild.onclick = () => {
            settings.length = 0;
            buildTuning();
            revision++;
            update();
            clearBenchmark();
        };
        const grid = document.createElement('div');
        grid.className = 'group';
        panel.append(header, grid);
        rows.forEach(([name,max=2,min=0,off=0,unit=''], j) => {
            if (!name) return;
            const i = offset + j;
            const state = settings[j] ??= {value:tuning[i], enabled:true};
            const row = document.createElement('div');
            row.innerHTML = '<label><input type="checkbox"></label><output></output><input type="range">';
            const [box, slider] = row.querySelectorAll('input');
            box.parentNode.append(name);
            box.checked = state.enabled;
            slider.setAttribute('aria-label', title + ' ' + name);
            Object.assign(slider, {min,max,step:unit ? 1 : .005,value:state.value});
            const refresh = () => {
                state.enabled = box.checked;
                state.value = +slider.value;
                slider.disabled = !box.checked;
                tuning[i] = box.checked ? state.value : off;
                row.querySelector('output').value = !box.checked ? 'Off' : unit === ' ppm'
                    ? (-1000 / (48000 * Math.log1p(-state.value / 1e6))).toFixed(1) + ' ms'
                    : state.value + unit;
            };
            row.oninput = () => { refresh(); revision++; update(); clearBenchmark(); };
            refresh();
            grid.append(row);
        });
    }
    group('Outside · shared Studio',0,studioSettings,[
        ['Exhaust'],['Intake'],['Mechanical'],['Road'],['Width',2,0,1],
        ['Ground',1],['Left delay',399,1,173,' smp'],['Right delay',399,1,191,' smp'],
        ['Reverb',1],['Feedback',.95],['Compression',1],['Output',2,0,1],
        ['Soft knee',.97,.1,.97],['High-pass',200,1,0,' Hz'],['Room cutoff',18000,500,22000,' Hz']
    ]);
    group('Automatic gain · time constants',25,dynamicsSettings,[
        ['Attack',5000,1,900,' ppm'],['Release',1000,1,100,' ppm'],['Gain ceiling',4,.1,1.6]
    ]);
    group(p.name + ' · acoustics',15,motor,[
        ['Burn variation',.3],['Rasp'],['Turbulence'],['Crackle',1],
        [p.cross >= 0 ? 'Crossover' : '',1],[p.prop ? '' : 'Gear whine'],
        ['Exhaust level'],['Intake level'],['Mechanical level'],['Air cutoff',22000,500,22000,' Hz']
    ]);
}

function dashboard() {
    const aircraft = physics.presets[id].prop;
    $('demo').textContent = demo ? 'End demo' : aircraft ? 'Engine run-up' : 'Drive demo';
    $('transmission').setAttribute('aria-pressed', automatic);
    $('demo').setAttribute('aria-pressed', demo);
    $('free').hidden = demo;
    $('kmh').textContent = Math.round(drive?.speed || 0);
    $('gear').textContent = drive?.gear || 'N';
    $('mode').textContent = aircraft ? (demo ? 'Run-up' : drive ? 'Propeller' : 'RPM hold') :
        demo ? 'Drive demo' : routeStart !== null ? 'Auto-drive' :
        !drive ? 'RPM hold' : automatic ? 'Automatic' : 'Manual';
    $('free').textContent = drive && routeStart === null ? 'Hold RPM' : 'Free idle';
}

function endDemo() {
    if (!demo) return;
    demo = false;
    previousTime = performance.now();
    dashboard();
}

function endRoute(complete = false) {
    $('phase').textContent = complete ? 'Drive complete' : '30 s drive';
    $('elapsed').value = complete ? 30 : 0;
    if (routeStart === null) return;
    routeStart = null;
    previousTime = performance.now();
    $('auto').textContent = 'Auto-drive';
    $('auto').setAttribute('aria-pressed', false);
    dashboard();
}

function runRoute(now) {
    const seconds = Math.max(0, (now - routeStart) / 1000);
    const complete = drive.advance(seconds);
    $('elapsed').value = seconds;
    $('phase').textContent = drive.phase + ' · ' + Math.floor(seconds) + ' s' +
        (drive.brake ? ' · Brake ' + Math.round(100 * drive.brake) + '%' : '');
    $('rpm').value = drive.rpm;
    $('gas').value = 100 * drive.gas;
    if (complete && $('loop').checked) {
        routeStart = now;
        drive = new AutoDrive(physics.presets[id]);
    } else if (complete) endRoute(true);
    dashboard();
    update();
}

function leaveDrive() {
    endDemo();
    endRoute();
    if (drive) $('gas').value = 0;
    drive = null;
    dashboard();
}

function releaseKeys() {
    held.clear();
    for (const cap of keycaps.values()) cap.classList.remove('active');
    if (drive && routeStart === null && !demo) {
        drive.blip = drive.latch = 0;
        keyGas = 0;
        $('gas').value = 0;
        update();
    }
}

function keyboard(event) {
    const key = aliases[event.key] || event.key.toUpperCase();
    const digit = /^[0-9]$/.test(key);
    const cap = keycaps.get(digit ? '0–9' : key);
    if (!cap) return;
    if (event.type === 'keyup') {
        held.delete(key);
        cap.classList.remove('active');
        return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.target.matches?.('select:focus-visible') && event.key.startsWith('Arrow')) return;
    if (key === 'Space' && event.target.matches?.('input[type=checkbox]:focus-visible')) return;
    if (event.target.matches?.('input:focus-visible') && event.key.startsWith('Arrow')) return;
    event.preventDefault();
    if (event.repeat && key !== '+' && key !== '−') return;
    press(key);
}

function press(key) {
    const digit = /^[0-9]$/.test(key);
    held.add(key);
    keycaps.get(digit ? '0–9' : key).classList.add('active');
    if (key === 'E') return $('play').click();
    if (key === '←' || key === '→') {
        const count = $('engines').childElementCount;
        return select((id + count + (key === '→' ? 1 : -1)) % count);
    }
    if (key === '+' || key === '−') {
        $('volume').value = +$('volume').value + (key === '+' ? 10 : -10);
        return update();
    }
    cancelSweep();
    endDemo();
    endRoute();
    if (!drive) {
        previousTime = performance.now();
        keyGas = 0;
        drive = new Drive(+$('rpm').value);
    }
    if (digit) drive.latch = Number(key) / 9;
    if (['W', '↑', 'S', '↓'].includes(key)) drive.latch = 0;
    if (key === 'Space') drive.blip = 0.22;
    if (key === 'X' || key === 'Z') pendingShift = key === 'X' ? 1 : -1;
    if (key === 'G') automatic = !automatic;
    dashboard();
    if (!running && !$('play').disabled) start().catch(fail);
}

function controls() {
    return {id, rpm: +$('rpm').value, gas: $('gas').value / 100, gear: drive?.gear || 0,
        revision, tuning, mic: $('mic').selectedIndex, demo, driving: !!drive && routeStart === null && !demo,
        kmh: drive?.speed || 0, automatic, brake: held.has('S') || held.has('↓'), clutch: held.has('V')};
}

function update() {
    const c = controls(), {redline, firingsPerRev} = physics.presets[id];
    for (const slider of sliders)
        slider.previousElementSibling.value = slider.value + (slider.id === 'rpm' ? '' : '%');
    const rpm = demo || c.driving ? Math.round(drive.rpm) : c.rpm;
    $('speed').textContent = rpm.toLocaleString('en-US');
    $('ticks').style.setProperty('--fill', Math.min(100, 100 * rpm / redline) + '%');
    $('hz').textContent = (rpm * firingsPerRev / 60).toFixed(1) + ' Hz firing';
    if (voice && !stopTimer) {
        voice.port.postMessage(c);
        if (pendingShift && c.driving) voice.port.postMessage({shift: pendingShift});
        pendingShift = 0;
        if (lastVolume !== $('volume').value) {
            lastVolume = $('volume').value;
            gain.gain.setTargetAtTime(lastVolume / 100, context.currentTime, 0.012);
        }
    }
}

function cancelSweep() {
    sweepStart = null;
    $('sweep').textContent = 'Rev sweep';
}

function disconnect() {
    if (!voice) return;
    gain.gain.setTargetAtTime(0, context.currentTime, 0.008);
    stopTimer = setTimeout(() => {
        voice.port.postMessage(null);
        voice.disconnect();
        gain.disconnect();
        voice = stopTimer = null;
    }, 70);
}

function connect() {
    clearTimeout(stopTimer);
    stopTimer = null;
    if (!voice) {
        const makeNode = context.audioWorklet ? createNode : createCompatNode;
        voice = makeNode(context, physics, controls());
        voice.port.onmessage = ({data: [rpm, speed, gear, map, pedal]}) => {
            if (!running) return;
            $('manifold').textContent = 'Manifold ' + map.toFixed(2) + ' atm';
            if (demo) $('gas').value = 100 * pedal;
            if (drive && routeStart === null) {
                drive.rpm = rpm;
                drive.speed = speed;
                drive.gear = gear;
            }
        };
        voice.onprocessorerror = () => fail(Error('Audio processor stopped'));
        gain = context.createGain();
        gain.gain.value = 0;
        voice.connect(gain).connect(analyser);
    }
    lastVolume = null;
    update();
}

function select(index) {
    cancelSweep();
    const driving = !!drive;
    leaveDrive();
    id = index;
    $('profile').selectedIndex = id;
    const {key, idle, redline, blurb, prop} = physics.presets[id];
    $('driveLink').href = legacy || prop ? 'drive.html' : 'drive.html?engine=' + encodeURIComponent(key);
    $('labLink').href = $('profileLink').href = 'performance.html?' + (legacy ? 'legacy&' : '') + 'engine=' + encodeURIComponent(key);
    pendingShift = 0;
    $('description').textContent = blurb ?? '';
    $('demoInfo').textContent = prop ? 'Starter · warm-up · full throttle' : 'Starter · launch · shifts';
    $('instructions').textContent = prop
        ? 'Press W for throttle against the propeller load. Use Engine run-up for an automatic throttle sequence.'
        : roadInstructions;
    $('auto').hidden = $('route').hidden = $('elapsed').hidden = prop;
    $('kmh').parentElement.hidden = $('gear').parentElement.hidden = prop;
    for (const button of $('pedals').children) button.hidden = prop && button.dataset.key !== 'W';
    buildTuning();
    const list = $('engines'), selected = list.children[id];
    for (const button of list.children) button.setAttribute('aria-pressed', button === selected);
    // Reveal deep links and keyboard selections without moving the rest of the bench.
    const bottom = selected.offsetTop + selected.offsetHeight;
    if (selected.offsetTop < list.scrollTop) list.scrollTop = selected.offsetTop;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    $('rpm').min = idle;
    $('rpm').max = redline;
    $('rpm').value = idle;
    if (driving) drive = new Drive(idle);
    $('limit').textContent = redline.toLocaleString('en-US') + ' rpm limit';
    $('manifold').textContent = '';
    dashboard();
    update();
    clearBenchmark();
}

function clearBenchmark() {
    worker?.terminate();
    for (const field of ['mean', 'tail', 'budget']) $(field).textContent = '—';
    $('details').textContent = 'Run the benchmark to measure the current settings.';
}

function benchmark() {
    worker?.terminate();
    worker = new Worker('bench-worker.js', {type: 'module'});
    const c = controls(), rate = 48000;
    $('details').textContent = $('engines').children[id].lastChild.textContent +
        ' · ' + c.rpm + ' RPM · ' + $('gas').value + '% throttle · ' + $('mic').value +
        ' · ' + (128000 / rate).toFixed(2) + ' ms available per block';
    for (const field of ['mean', 'tail', 'budget']) $(field).textContent = '…';
    worker.onmessage = ({data: {mean, tail}}) => {
        $('mean').textContent = (1000 * mean).toFixed(2) + ' µs';
        $('tail').textContent = (1000 * tail).toFixed(2) + ' µs';
        $('budget').textContent = (mean * rate / 1280).toFixed(2) + '%';
        worker.terminate();
    };
    worker.onerror = () => { $('details').textContent = 'Benchmark unavailable'; };
    worker.postMessage({physics, ...c});
}

function draw(now) {
    if (routeStart !== null && running) runRoute(now);
    else if (drive && running) {
        const dt = Math.max(0, Math.min(0.05, (now - previousTime) / 1000));
        previousTime = now;
        const pedal = held.has('W') || held.has('↑');
        let gas;
        if (demo) {
            gas = $('gas').value / 100;
        } else {
            drive.blip -= dt;
            keyGas = Math.max(0, Math.min(1, keyGas + dt * (pedal ? 1.2 : -4)));
            gas = Math.max(keyGas, drive.latch, drive.blip > 0 ? 0.85 : 0);
        }
        $('rpm').value = drive.rpm;
        $('gas').value = 100 * gas;
        dashboard();
        update();
    }
    if (sweepStart !== null) {
        const t = Math.min(1, (now - sweepStart) / 8000);
        const {idle, redline} = physics.presets[id];
        const fraction = Math.sin(Math.PI * t) ** 2;
        $('rpm').value = idle + fraction * (redline - idle);
        $('gas').value = t < 0.5 ? 95 : 5;
        update();
        if (t === 1) cancelSweep();
    }
    if (running) analyser.getFloatTimeDomainData(wave);
    else wave.fill(0);
    let peak = 0;
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.beginPath();
    for (let i = 0; i < wave.length; ++i) {
        peak = Math.max(peak, Math.abs(wave[i]));
        pen.lineTo(i * canvas.width / wave.length, canvas.height * (0.5 - wave[i] * 0.5));
    }
    pen.strokeStyle = '#ff895a';
    pen.lineWidth = 3;
    pen.stroke();
    $('level').textContent = peak ? (20 * Math.log10(peak)).toFixed(1) + ' dBFS peak' : 'Silent';
    if (running) animation = requestAnimationFrame(draw);
}

function fail(error) {
    $('status').textContent = error.message;
    console.error(error);
}

async function start() {
    if (running) return;
    $('play').disabled = $('sweep').disabled = $('auto').disabled = $('demo').disabled = true;
    try {
        // Create and resume inside the gesture, including on mobile Safari.
        if (!context) {
            context = new AudioContext({sampleRate: 48000});
            analyser = context.createAnalyser();
            analyser.connect(context.destination);
        }
        if (context.sampleRate !== 48000) throw Error('Playback requires 48 kHz audio.');
        await context.resume();
        if (context.audioWorklet) {
            ready ??= loadWorklet(context).catch(error => { ready = null; throw error; });
            await ready;
        } else {
            $('rate').textContent = '48 kHz · compatibility';
        }
        connect();
        running = true;
        $('play').textContent = '■ Stop engine';
        $('status').textContent = '● Running';
        animation = requestAnimationFrame(draw);
    } finally {
        $('play').disabled = $('sweep').disabled = $('auto').disabled = $('demo').disabled = false;
    }
}

async function init() {
    if (legacy) {
        $('catalogName').textContent = 'Legacy profiles';
        $('switchCatalog').href = location.pathname;
        $('switchCatalog').textContent = 'Current profiles →';
    }
    physics = await loadPhysics(undefined, {legacy});
    $('size').textContent = (physics.size / 1024).toFixed(2) + ' KiB';
    $('rate').textContent = '48 kHz · stereo';
    physics.presets.forEach((p, i) => {
        const button = document.createElement('button');
        const label = document.createElement('small');
        const size = p.litres < 1 ? Math.round(p.litres * 1000) + ' cc' : +p.litres.toFixed(2) + ' L';
        label.textContent = p.category ? p.category + ' · ' + size : size;
        button.title = p.blurb ?? '';
        button.append(label, p.name);
        button.onclick = () => select(i);
        $('engines').append(button);
        $('profile').add(new Option(p.name + ' · ' + size, i));
    });
    $('profile').onchange = () => select($('profile').selectedIndex);
    $('mic').onchange = () => { update(); clearBenchmark(); };
    const count = physics.presets.length;
    $('prev').onclick = () => select((id + count - 1) % count);
    $('next').onclick = () => select((id + 1) % count);
    for (const button of $('pedals').children) {
        const key = button.dataset.key;
        const release = () => {
            held.delete(key);
            keycaps.get(key).classList.remove('active');
        };
        if (key === 'W' || key === 'S') {
            button.onpointerdown = event => {
                button.setPointerCapture(event.pointerId);
                press(key);
            };
            button.onlostpointercapture = release;
            button.oncontextmenu = event => event.preventDefault();
        } else {
            button.onclick = () => { press(key); release(); };
        }
    }
    for (const slider of sliders) slider.oninput = () => {
        if (slider.id !== 'volume') {
            endDemo();
            endRoute();
        }
        if (slider.id === 'gas' && drive) {
            drive.latch = slider.value / 100;
        } else if (slider.id === 'rpm' || slider.id === 'gas') {
            cancelSweep();
            drive = null;
            dashboard();
        }
        update();
    };
    $('demo').onclick = async () => {
        if (demo) {
            endDemo();
            update();
            return;
        }
        cancelSweep();
        leaveDrive();
        drive = new Drive(0);
        demo = true;
        dashboard();
        update();
        try { await start(); } catch (error) { leaveDrive(); fail(error); }
    };
    $('free').onclick = () => {
        cancelSweep();
        if (drive && routeStart === null) drive = null;
        else {
            endRoute();
            drive = new Drive(+$('rpm').value);
            $('gas').value = 0;
            previousTime = performance.now();
        }
        dashboard();
        update();
    };
    $('reset').onclick = () => {
        automatic = false;
        $('mic').selectedIndex = 0;
        leaveDrive();
        for (const slider of sliders) slider.value = slider.defaultValue;
        select(id);
    };
    $('play').onclick = () => {
        if (!running) return start().catch(fail);
        cancelSweep();
        leaveDrive();
        disconnect();
        running = false;
        cancelAnimationFrame(animation);
        draw(0);
        $('play').textContent = '▶ Start engine';
        $('status').textContent = 'Ready';
    };
    $('sweep').onclick = async () => {
        if (sweepStart !== null) return cancelSweep();
        leaveDrive();
        try {
            await start();
            sweepStart = performance.now();
            $('sweep').textContent = 'End sweep';
        } catch (error) { fail(error); }
    };
    $('auto').onclick = async () => {
        if (routeStart !== null) return endRoute();
        endDemo();
        cancelSweep();
        drive = new AutoDrive(physics.presets[id]);
        routeStart = performance.now();
        $('auto').textContent = 'End drive';
        $('auto').setAttribute('aria-pressed', true);
        runRoute(routeStart);
        try {
            await start();
            if (routeStart !== null) routeStart = performance.now();
        } catch (error) { leaveDrive(); fail(error); }
    };
    $('bench').onclick = benchmark;
    window.addEventListener('keydown', keyboard);
    window.addEventListener('keyup', keyboard);
    window.addEventListener('blur', releaseKeys);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) releaseKeys();
    });
    $('demo').disabled = $('free').disabled = false;
    $('play').disabled = $('sweep').disabled = $('auto').disabled = $('bench').disabled = false;
    $('status').textContent = 'Ready';
    const key = new URLSearchParams(location.search).get('engine');
    select(Math.max(0, physics.presets.findIndex(p => p.key === key)));
    draw(0);
}
init().catch(fail);
