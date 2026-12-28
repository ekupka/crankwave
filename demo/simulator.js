import {createNode, loadLibrary, loadWorklet} from '../src/loader.js';
import {createCompatNode} from './compat.js';
import {driveCatalog, LightDrive} from './drive.js';
import {bindings, Controls, keys, readPad, ThrottleSlide} from './controls.js';
import {meter, scale, telemetry, units} from './instruments.js';

const $ = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const controls = new Controls();
const buttons = Object.fromEntries([...document.querySelectorAll('[data-action]')].map(b => [b.dataset.action, b]));
const slides = new Map();
const shiftUp = bindings.find(b => b.action === 'up');
const picker = $('engine');
let libraries, engines, engine;
let context, worklet, node, gain, starting = false;
let light = false, drive, frame, dash = [0, 0, 0], normalMic = 0;
let device = 'keyboard', connected = false, noticeTimer;
let waitForRelease = false;

function status(message = '') {
    clearTimeout(noticeTimer);
    if (message) noticeTimer = setTimeout(() => status(), 3000);
    const up = device === 'keyboard' ? shiftUp.key : shiftUp.pad;
    $('status').textContent = message ||
        (device === 'controller' && !connected ? 'Press a button on a connected controller.' :
        node && !controls.automatic && !dash[2] ? (controls.assist ? 'Press ' + up + ' for first gear.' :
            'Hold the clutch and press ' + up + ' for first gear.') : '');
}

function choose() {
    engine = engines[picker.selectedIndex];
    const {preset} = engine;
    $('name').textContent = preset.name;
    const query = '?' + (engine.legacy ? 'legacy&' : '') + 'engine=' + encodeURIComponent(preset.key);
    $('studioLink').href = './' + query;
    $('labLink').href = 'performance.html' + query;
    const size = preset.litres < 1 ? Math.round(preset.litres * 1000) + ' cc' : preset.litres.toFixed(1) + ' L';
    const cylinders = ['mazda-rx-7', 'twin-rotor-rotary'].includes(preset.key) ? 'Twin rotor' :
        preset.cylinders + (preset.cylinders === 1 ? ' cylinder' : ' cylinders');
    $('specs').replaceChildren(...[size, cylinders, preset.gears + '-speed'].map(text => {
        const span = document.createElement('span');
        span.textContent = text;
        return span;
    }));
    const quality = document.createElement('span');
    quality.id = 'qualityName';
    $('specs').append(quality);
    showQuality();
    scale(preset.redline);
    if (node) {
        try { play(); }
        catch (error) {
            stop();
            return status(error.message);
        }
    }
    status();
}

function showQuality() {
    $('quality').value = light ? 'light' : 'full';
    $('qualityName').textContent = light ? 'Light' : 'Normal';
    $('mic').disabled = light;
    $('mic').selectedIndex = light ? 0 : normalMic;
    $('qualityInfo').textContent = light
        ? 'Light uses less CPU, a simplified drivetrain and the outside microphone.'
        : 'Normal simulates the full engine and drivetrain. Choose Light to reduce CPU use.';
}

$('quality').onchange = async () => {
    const next = $('quality').value === 'light';
    $('quality').disabled = true;
    try {
        if (next) {
            $('qualityInfo').textContent = 'Loading Light…';
            await Promise.all(libraries.map(library => library.enableLight()));
        }
        if (node) play(dash, next);
        light = next;
        showQuality();
    } catch (error) {
        showQuality();
        $('qualityInfo').textContent = error.message;
        status(error.message);
    } finally {
        $('quality').disabled = false;
    }
};

function changeEngine(direction) {
    picker.selectedIndex = (picker.selectedIndex + direction + picker.length) % picker.length;
    choose();
}

function state([rpm, kmh, gear]) {
    return {id:engine.id, mic:normalMic, rpm, gear, kmh,
        driving:true, ...controls.pedals};
}

function volume() {
    const level = +$('volume').value / 100;
    const muted = $('mute').getAttribute('aria-pressed') === 'true';
    $('volume').style.setProperty('--volume', level * 100 + '%');
    gain?.gain.setTargetAtTime(muted ? 0 : level, context.currentTime, .012);
}

function disconnect() {
    if (!node) return;
    cancelAnimationFrame(frame);
    const oldNode = node, oldGain = gain;
    node = gain = drive = null;
    oldNode.port.onmessage = null;
    oldGain.gain.setTargetAtTime(0, context.currentTime, .008);
    setTimeout(() => {
        oldNode.port.postMessage(null);
        oldNode.disconnect();
        oldGain.disconnect();
    }, 70);
}

function stop() {
    if (!node) return;
    disconnect();
    dash = [0, 0, 0];
    telemetry(dash);
    $('ignition').classList.remove('running');
    $('ignition').querySelector('span').textContent = 'Start engine';
    status();
}

function report(data) {
    const changed = dash[2] !== data[2];
    dash = data;
    telemetry(data);
    if (changed) status();
}

function play(initial = [engine.preset.idle, 0, 0], useLight = light) {
    const {id, preset, physics:{module, lightVoice}} = engine;
    // Only send cloneable data for this voice. The factory stays on the main thread.
    const rig = useLight ? lightVoice(id) : {module, presets:{[id]:preset}};
    const makeNode = context.audioWorklet ? createNode : createCompatNode;
    const next = makeNode(context, rig, useLight ? {rpm:initial[0], gas:controls.pedals.gas} : state(initial));
    disconnect();
    node = next;
    report(initial);
    if (useLight) {
        drive = new LightDrive(preset, initial);
        let last = performance.now();
        function tick(now) {
            drive.advance((now - last) / 1000, controls.pedals);
            last = now;
            const {rpm, speed, gear, gas} = drive;
            node.port.postMessage({rpm, gas});
            report([rpm, speed, gear]);
            frame = requestAnimationFrame(tick);
        }
        frame = requestAnimationFrame(tick);
    } else node.port.onmessage = ({data}) => report(data);
    gain = context.createGain();
    gain.gain.value = 0;
    node.connect(gain).connect(context.destination);
    volume();
    $('ignition').classList.add('running');
    $('ignition').querySelector('span').textContent = 'Stop engine';
    status();
}

async function start() {
    if (!engine || node || starting) return;
    // Some browsers don't count a gamepad button as an audio unlock gesture.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive && device === 'controller') {
        status('Click Start engine once to enable controller audio.');
        return;
    }
    starting = true;
    $('ignition').disabled = true;
    try {
        context ??= new AudioContext({sampleRate:48000});
        if (context.sampleRate !== 48000) throw Error('Playback requires 48 kHz audio.');
        await context.resume();
        if (context.audioWorklet) {
            worklet ??= loadWorklet(context).catch(error => { worklet = null; throw error; });
            await worklet;
        }
        if (document.hidden) return;
        play();
    } catch (error) {
        stop();
        status(error.message);
    } finally {
        starting = false;
        $('ignition').disabled = false;
    }
}

function update() {
    if (node && !drive) node.port.postMessage(state(dash));
    const pedals = controls.pedals;
    for (const action of ['gas', 'brake']) meter(action, pedals[action]);
    let position = pedals.gas;
    for (const slide of slides.values()) {
        if (slide.gas === pedals.gas) position = slide.position;
    }
    buttons.gas.style.setProperty('--pressure', position);
    buttons.brake.style.setProperty('--pressure', pedals.brake);
    const percent = Math.round(pedals.gas * 100);
    buttons.gas.setAttribute('aria-valuenow', percent);
    buttons.gas.setAttribute('aria-valuetext', percent + '%');
    for (const [action, button] of Object.entries(buttons))
        button.classList.toggle('active', !!controls.held[action]);
}

function mode(automatic) {
    controls.automatic = automatic;
    $('automatic').setAttribute('aria-pressed', automatic);
    $('manual').setAttribute('aria-pressed', !automatic);
    $('shifter').hidden = automatic;
    update();
    status();
}

function command(action) {
    if (action === 'mode') return mode(!controls.automatic);
    if (!engine) return;
    if (action === 'prev' || action === 'next') return changeEngine(action === 'prev' ? -1 : 1);
    if (action === 'ignition') return node ? stop() : start();
    if (action === 'gas' && !node) return start();
    if (!controls.automatic && (action === 'up' || action === 'down')) {
        if (!node) return status('Start the engine before shifting.');
        if (!controls.canShift) return status('Hold the clutch to shift.');
        const shift = action === 'up' ? 1 : -1;
        if (drive) drive.shift(shift);
        else node.port.postMessage({shift});
    }
}

function input(source, values) {
    const pressed = controls.set(source, values);
    update();
    for (const action of pressed) command(action);
}

function guide() {
    $('keyboard').setAttribute('aria-pressed', device === 'keyboard');
    $('controller').setAttribute('aria-pressed', device === 'controller');
    for (const {action, key, pad} of bindings) {
        buttons[action].querySelector('kbd').textContent = device === 'keyboard' ? key : pad;
        buttons[action].setAttribute('aria-keyshortcuts', key);
    }
}

function show(next) {
    if (device === next) return;
    device = next;
    guide();
    update();
    status();
}

// Track each finger separately so the driver can clutch and shift while dragging.
$('bindings').onpointerdown = event => {
    const button = event.target.closest('.pedal, #shifter button');
    if (!button || event.button !== 0) return;
    event.preventDefault();
    $('bindings').setPointerCapture(event.pointerId);
    const action = button.dataset.action;
    if (action === 'gas') {
        controls.set('slider', {});
        const rail = button.querySelector('.footwell');
        const travel = rail.clientHeight - rail.querySelector('.plate').offsetHeight
            - 2 * parseFloat(getComputedStyle(rail).paddingTop);
        const slide = new ThrottleSlide(event.clientY, travel);
        slides.set(event.pointerId, slide);
        input(event.pointerId, {gas:slide.gas});
    } else input(event.pointerId, {[action]:1});
};
$('bindings').onpointermove = ({pointerId, clientY}) => {
    const slide = slides.get(pointerId);
    if (!slide) return;
    const last = slide.position;
    slide.move(clientY);
    if (slide.position !== last) input(pointerId, slide.gas ? {gas:slide.gas} : {});
};
$('bindings').onlostpointercapture = ({pointerId}) => {
    slides.delete(pointerId);
    if (controls.sources.has(pointerId)) input(pointerId, {});
};
$('bindings').oncontextmenu = event => event.preventDefault();
buttons.mode.onclick = () => command('mode');
for (const action of ['up', 'down']) buttons[action].onclick = event => {
    if (event.detail === 0) command(action);
};

// A focused slider also supports fine adjustments without a pointer.
buttons.gas.onkeydown = event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const last = Math.round((controls.sources.get('slider')?.gas || 0) * 100);
    const percent = {ArrowUp:last + 5, ArrowRight:last + 5, ArrowDown:last - 5,
        ArrowLeft:last - 5, Home:0, End:100}[event.code];
    if (percent === undefined) return;
    event.preventDefault();
    show('keyboard');
    input('slider', percent > 0 ? {gas:Math.min(1, percent / 100)} : {});
};
buttons.gas.onblur = () => input('slider', {});

window.addEventListener('keydown', event => {
    if (event.defaultPrevented || dialog.open || event.altKey || event.ctrlKey || event.metaKey) return;
    const hold = ['Space', 'Enter'].includes(event.code) && event.target.matches('.pedal, [data-action=clutch]');
    const action = hold ? event.target.dataset.action : keys.get(event.code);
    if (!action) return;
    if (event.code.startsWith('Arrow') && event.target.matches('select,input')) return;
    event.preventDefault();
    if (event.repeat) return;
    show('keyboard');
    input(event.code, {[action]:1});
});
window.addEventListener('keyup', event => {
    if (controls.sources.has(event.code)) input(event.code, {});
});

function poll() {
    if (dialog.open || !document.hasFocus()) return requestAnimationFrame(poll);
    let pad;
    try {
        pad = Array.from(navigator.getGamepads()).find(p => p?.mapping === 'standard');
    } catch {
        // Embedded pages can disallow gamepads even when the API is present.
        input('pad', {});
        connected = false;
        status('Controller access is blocked by this browser.');
        return;
    }
    requestAnimationFrame(poll);
    if (connected !== !!pad) {
        connected = !!pad;
        if (!connected) show('keyboard');
        status();
    }
    const next = pad ? readPad(pad) : {};
    if (waitForRelease) {
        if (Object.keys(next).length) return;
        waitForRelease = false;
    }
    const last = controls.sources.get('pad') || {};
    if (Object.keys(next).some(k => next[k] !== last[k])) show('controller');
    else if (!Object.keys(last).some(k => !(k in next))) return;
    input('pad', next);
}

function release() {
    // Don't replay a held ignition, shift or throttle on return to this tab.
    waitForRelease = controls.sources.has('pad');
    slides.clear();
    controls.clear();
    update();
}

window.addEventListener('blur', release);
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (controls.sources.size) release();
        stop();
    }
});
$('settings').onclick = () => {
    release();
    dialog.showModal();
};
$('units').onchange = units;
$('mic').onchange = () => {
    normalMic = $('mic').selectedIndex;
    update();
};
$('assist').onchange = () => {
    controls.assist = $('assist').checked;
    status();
};
$('volume').oninput = () => {
    $('mute').setAttribute('aria-pressed', false);
    volume();
};
$('mute').onclick = () => {
    $('mute').setAttribute('aria-pressed', $('mute').getAttribute('aria-pressed') !== 'true');
    volume();
};
$('ignition').onclick = () => command('ignition');
$('automatic').onclick = () => mode(true);
$('manual').onclick = () => mode(false);
$('controller').onclick = () => show('controller');
$('keyboard').onclick = () => show('keyboard');
$('prev').onclick = () => changeEngine(-1);
$('next').onclick = () => changeEngine(1);
picker.onchange = choose;

guide();
try {
    libraries = await Promise.all([loadLibrary(), loadLibrary(undefined, {legacy:true})]);
    engines = driveCatalog(...libraries.map(library => library.physics));
    const params = new URLSearchParams(location.search);
    const key = params.get('engine');
    const groups = ['Current', 'Legacy'].map(label => {
        const group = document.createElement('optgroup');
        group.label = label;
        return group;
    });
    for (const {legacy, preset} of engines)
        groups[legacy ? 1 : 0].append(new Option(preset.name, preset.key));
    picker.replaceChildren(...groups);
    const selected = engines.findIndex(e => key ? e.preset.key === key : e.legacy === params.has('legacy'));
    picker.selectedIndex = Math.max(0, selected);
    choose();
    for (const id of ['engine', 'prev', 'next', 'ignition', 'quality']) $(id).disabled = false;
    if (navigator.getGamepads) poll();
} catch (error) {
    $('name').textContent = 'Engines unavailable';
    $('status').textContent = error.message;
}
