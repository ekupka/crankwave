const $ = id => document.getElementById(id);
const sweep = 254;

// Paired traces on either side of the tachometer.
for (let i = 0; i < 15; i++) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', `M0 110 C100 110 118 ${160-i*5} 185 110 S262 ${38+i*12} 310 110 S368 ${251-i*22} 430 110 H500`);
    $('pulse').append(path);
}
let ceiling, speed = 0;

function mark(tag, attrs, label = '') {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    el.textContent = label;
    $('scale').append(el);
    return el;
}

// A whole number of divisions with room beyond the limiter, even for low-revving diesels.
export function scale(redline) {
    const step = redline < 4000 ? 500 : redline > 10000 ? 2000 : 1000;
    const divisions = Math.ceil(redline / step) + 1;
    ceiling = divisions * step;
    $('scale').replaceChildren();
    const angle = fraction => fraction * sweep - sweep / 2;
    function arc(r, from, to, stroke, width) {
        const length = Math.PI * r * sweep * (to - from) / 180;
        return mark('circle', {r, fill:'none', stroke, 'stroke-width':width,
            'stroke-dasharray':length + ' 2000', transform:'rotate(' + (angle(from) - 90) + ')'});
    }
    const hot = redline / ceiling;
    arc(229, 0, 1, '#404247', 5);
    arc(229, hot, 1, '#ff493f', 5);
    const trail = arc(229, 0, 0, 'var(--orange)', 5);
    trail.id = 'sweep';
    trail.setAttribute('pathLength', 360);
    arc(191, 0, 1, '#3b3d42', 1);
    for (let i = 0; i <= divisions * 10; ++i) {
        const fraction = i / (10 * divisions);
        const degrees = angle(fraction);
        const major = i % 10 === 0;
        const red = fraction >= hot;
        const stroke = red ? '#ff5147' : major ? '#f3f4f5' : '#767a81';
        mark('line', {y1:-221, y2:major ? -193 : i % 5 ? -208 : -202,
            stroke, 'stroke-width':major ? 4 : 2, transform:'rotate(' + degrees + ')'});
        if (major) {
            const a = degrees * Math.PI / 180;
            mark('text', {x:169*Math.sin(a), y:6-169*Math.cos(a), fill:red ? '#ff6258' : '#d7d9de'}, i * step / 10000);
        }
    }
    mark('text', {x:0, y:-122, class:'small'}, 'RPM × 1000');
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
    $('sweep').setAttribute('stroke-dasharray', fraction * sweep + ' 360');
    const angle = sweep * (fraction - .5);
    $('needle').setAttribute('transform', 'rotate(' + angle + ')');
}

export function meter(action, value) {
    const level = Math.round(value * 100) + '%';
    $(action).querySelector('span').textContent = level;
    $(action).style.setProperty('--level', level);
}
