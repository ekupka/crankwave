import {createNode, loadLibrary, loadWorklet} from '../src/loader.js';
import {createCompatNode} from './compat.js';
import {LightDrive} from './drive.js';
import {bindings, Controls, keys, readPad} from './controls.js';
import {meter, scale, telemetry, units} from './instruments.js';

const $ = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const controls = new Controls();
const picker = $('engine');
let library, preset, context, worklet, node, gain, starting = false;
let light = false, drive, frame, dash = [0, 0, 0], normalMic = 0;
let device = 'keyboard', connected = false, noticeTimer;
let waitForRelease = false;

function status(message = '') {
    clearTimeout(noticeTimer);
    if (message) noticeTimer = setTimeout(() => status(), 3000);
    const up = device === 'keyboard' ? 'X' : 'RB';
    $('status').textContent = message ||
        (device === 'controller' && !connected ? 'Press a button on a connected controller.' :
        node && !controls.automatic && !dash[2] ? (controls.assist ? 'Press ' + up + ' for first gear.' :
            'Hold the clutch and press ' + up + ' for first gear.') : '');
}

function choose() {
    preset = library.physics.presets[picker.value];
    $('name').textContent = preset.name;
    $('studioLink').href = './?engine=' + encodeURIComponent(preset.key);
    $('labLink').href = 'performance.html?engine=' + encodeURIComponent(preset.key);
    const size = preset.litres < 1 ? Math.round(preset.litres * 1000) + ' cc' : preset.litres.toFixed(1) + ' L';
    const cylinders = preset.key === 'mazda-rx-7' ? 'Twin rotor' :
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
            await library.enableLight();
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
    return {id:+picker.value, mic:normalMic, rpm, gear, kmh,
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

function play(initial = [preset.idle, 0, 0], useLight = light) {
    const {module, lightVoice} = library.physics;
    const id = +picker.value;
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
    if (!preset || node || starting) return;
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
    for (const action of ['gas', 'brake']) meter(action, controls.pedals[action]);
    for (const button of $('bindings').children)
        button.classList.toggle('active', !!controls.held[button.dataset.action]);
}

function mode(automatic) {
    controls.automatic = automatic;
    $('automatic').setAttribute('aria-pressed', automatic);
    $('manual').setAttribute('aria-pressed', !automatic);
    guide();
    update();
    status();
}

function command(action) {
    if (action === 'mode') return mode(!controls.automatic);
    if (!preset) return;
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
    const visible = bindings.filter(b => !b.manual || !controls.automatic);
    $('bindings').replaceChildren(...visible.map(({action, label, key, pad}) => {
        const button = document.createElement('button');
        button.dataset.action = action;
        const cap = document.createElement('kbd');
        cap.textContent = device === 'keyboard' ? key : pad;
        button.append(cap, label);
        return button;
    }));
}

function show(next) {
    if (device === next) return;
    device = next;
    guide();
    update();
    status();
}

// Capture on the stable container so changing transmission can't strand a held pedal.
$('bindings').onpointerdown = event => {
    const button = event.target.closest('button');
    if (!button || event.button !== 0) return;
    event.preventDefault();
    $('bindings').setPointerCapture(event.pointerId);
    input(event.pointerId, {[button.dataset.action]:1});
};
$('bindings').onlostpointercapture = event => input(event.pointerId, {});
$('bindings').onclick = event => {
    if (event.detail === 0 && event.target.dataset.action) command(event.target.dataset.action);
};
$('bindings').oncontextmenu = event => event.preventDefault();

window.addEventListener('keydown', event => {
    const action = keys.get(event.code);
    if (!action || dialog.open || event.altKey || event.ctrlKey || event.metaKey) return;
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
    library = await loadLibrary();
    const {presets} = library.physics;
    const requested = new URLSearchParams(location.search).get('engine');
    const key = presets.some(p => !p.prop && p.key === requested) ? requested : 'ferrari-458-italia';
    presets.forEach((p, id) => {
        if (!p.prop) picker.add(new Option(p.name, id, false, p.key === key));
    });
    choose();
    for (const id of ['engine', 'prev', 'next', 'ignition', 'quality']) $(id).disabled = false;
    if (navigator.getGamepads) poll();
} catch (error) {
    $('name').textContent = 'Engines unavailable';
    $('status').textContent = error.message;
}
