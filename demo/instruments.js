const $ = id => document.getElementById(id);
let ceiling, speed = 0;

// Label the bar in thousands of RPM and reserve a red zone past the limiter.
export function scale(redline) {
    const step = redline < 4000 ? 500 : redline > 10000 ? 2000 : 1000;
    const divisions = Math.ceil(redline / step) + 1;
    ceiling = divisions * step;
    $('revBar').style.setProperty('--redline', redline / ceiling * 100 + '%');
    $('scale').replaceChildren();
    for (let i = 0; i <= divisions; ++i) {
        const tick = document.createElement('span');
        tick.textContent = i ? i * step / 1000 + 'k' : '0';
        if (i * step >= redline) tick.className = 'red';
        $('scale').append(tick);
    }
    telemetry([0, 0, 0]);
}

function write(id, value) {
    const node = $(id);
    if (node.textContent !== String(value)) node.textContent = value;
}

export function units() {
    const mph = $('units').value === 'mph';
    write('unit', mph ? 'mph' : 'km/h');
    write('speed', Math.round(speed * (mph ? .621371 : 1)));
}

export function telemetry([rpm, kmh, gear]) {
    speed = kmh;
    units();
    write('gear', gear || 'N');
    write('rpm', Math.round(rpm).toLocaleString('en-US'));
    const fraction = Math.max(0, Math.min(1, rpm / ceiling));
    $('sweep').style.setProperty('--level', fraction * 100 + '%');
}

export function meter(action, value) {
    const level = Math.round(value * 100) + '%';
    $(action).querySelector('span').textContent = level;
    $(action).style.setProperty('--level', level);
}
