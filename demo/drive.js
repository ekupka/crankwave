// The two catalogs reuse numeric IDs. Keep each road engine with its own Light bank.
export function driveCatalog(current, legacy) {
    const engines = [];
    for (const physics of [current, legacy]) {
        physics.presets.forEach((preset, id) => {
            if (!preset.prop) engines.push({physics, id, preset, legacy:physics === legacy});
        });
    }
    return engines;
}

// RPM, gear and speed come back from the simulation. The pedals come from the keyboard.
export class Drive {
    constructor(rpm) {
        this.rpm = rpm;
        this.gear = this.speed = this.blip = this.latch = 0;
    }
}

// Approximate launch acceleration (km/h per second) for game-controlled RPM.
// Keep the four original timed routes independent of the selected catalog's IDs.
function launchRate({name, category, top}) {
    if (category === 'Diesel') return top > 170 ? 22 : top > 130 ? 13 : 9;
    if (category === 'Bike') return top < 120 ? 18 : top < 140 ? 24 : 44;
    if (category === 'Kart') return 18;
    if (category === 'Supercar') return 52;
    if (category === 'Classic') return Math.min(34, top / 7);
    if (category === 'Compact') return 20;
    if (category === 'Sedan') return 24;
    if (category === 'SUV') return 22;
    switch (name) {
        case 'Muscle V8': return 32;
        case 'Boxer Four Turbo': return 27;
        case 'Grand Prix V10': return 55;
        case 'Cruiser V-twin': return 24;
        default: return 30;
    }
}

class RoadDrive extends Drive {
    constructor(preset, ratioExponent = 1) {
        const {idle, redline, top, gears, spread} = preset;
        super(idle);
        this.limits = [0];
        for (let g = 1; g <= gears; ++g) {
            const position = gears === 1 ? 0 : (gears - g) / (gears - 1);
            this.limits.push(top / spread ** (position ** ratioExponent));
        }
        this.acceleration = launchRate(preset);
        this.idle = idle;
        this.redline = redline;
        this.hold = this.cut = this.gas = this.brake = 0;
    }

    shift(direction) {
        let next = this.gear + direction;
        if (next < 0 || next >= this.limits.length) return;
        if (!this.gear)
            while (next < this.limits.length - 1 && this.speed > this.limits[next] * 0.85) ++next;
        // A little over the limit is fine: step() clamps speed to the gear's
        // top on engage, so the margin only blocks shifts that are way off.
        if (next && this.speed > this.limits[next] * 1.1) return;
        this.gear = next;
        this.hold = 0.35;
        this.cut = 0.12;
    }

    step(dt, gas, clutch = 0) {
        this.hold -= dt;
        this.cut -= dt;
        if (this.cut > 0) gas = 0;
        const engaged = this.gear && this.cut <= 0 && clutch < .5;
        const limit = this.limits[this.gear];
        const thrust = engaged ? this.acceleration * gas * this.limits[1] / limit : 0;
        const drag = 0.8 + 0.014 * this.speed + (engaged ? 4 * (1 - gas) : 0);
        this.speed = Math.max(0, this.speed + dt * (thrust - drag - 65 * this.brake));
        if (engaged) this.speed = Math.min(this.speed, limit);
        const target = engaged ? Math.max(this.idle, this.redline * this.speed / limit)
            : this.idle + gas * (this.redline - this.idle);
        const response = engaged ? 14 : target > this.rpm ? 4 : 2.6;
        this.rpm += (target - this.rpm) * (1 - Math.exp(-dt * response));
        return gas;
    }
}

// Light voices have no gearbox. Drive the dash and the synth from the same clock.
export class LightDrive extends RoadDrive {
    constructor(preset, [rpm, speed, gear]) {
        // Match computeRatio in simulation.h when switching quality mid-drive.
        super(preset, 1.12);
        this.rpm = rpm;
        this.speed = speed;
        this.gear = gear;
    }

    advance(seconds, {automatic, gas, brake, clutch}) {
        this.brake = brake;
        // Use the full drivetrain's pedal-dependent shift points.
        const up = Math.max(this.idle * 1.8, this.redline * (.29 + .685 * gas));
        const down = Math.max(.17 + .55 * gas, brake > .1 ? .32 + .34 * brake : 0);
        // Bound catch-up after a long frame, and keep shifts stable at low FPS.
        for (let left = Math.min(seconds, .1); left > 0; left -= 1/120) {
            if (automatic && this.hold <= 0) {
                if (!this.gear && gas > .03) this.shift(1);
                else if (this.gear > 1 && this.speed < down * this.limits[this.gear - 1]) this.shift(-1);
                else if (this.gear && gas > .02 && this.rpm > up) this.shift(1);
            }
            this.gas = this.step(Math.min(left, 1/120), gas, clutch);
        }
    }
}

// A fixed step keeps the same pedal and shift sequence at different frame rates.
export class AutoDrive extends RoadDrive {
    constructor(preset) {
        super(preset);
        this.tick = 0;
        this.phase = 'Idle';
    }

    advance(seconds) {
        const end = Math.min(3600, Math.floor(120 * seconds));
        while (this.tick < end) this.pedals(this.tick++ / 120);
        return this.tick === 3600;
    }

    pedals(t) {
        let pedal = 0;
        this.brake = 0;
        if (t < 3) {
            this.phase = 'Idle & blips';
            if (t > 0.8 && t < 1.03) pedal = 0.48;
            if (t > 1.65 && t < 1.96) pedal = 0.7;
        } else if (t < 9 || (t >= 14 && t < 18)) {
            this.phase = t < 9 ? 'Launch' : 'Overtake';
            // RPM lags road speed. Let it settle near redline before cutting throttle.
            if (t === 14) this.shift(-1);
            else if (!this.gear || (this.rpm >= 0.999 * this.redline && this.hold <= 0)) this.shift(1);
            pedal = t < 9 ? Math.min(1, 0.55 + (t - 3)) : 1;
        } else if (t < 14) {
            this.phase = 'Cruise';
            if (t === 9) {
                this.cruise = this.speed;
                this.shift(1);
            }
            const thrust = this.acceleration * this.limits[1] / this.limits[this.gear];
            const error = this.cruise + 2 * Math.sin((t - 9) * 1.5) - this.speed;
            pedal = Math.max(0, Math.min(0.7, (4.8 + 0.014 * this.speed + error) / (thrust + 4)));
        } else if (t < 23) {
            this.phase = 'Engine braking';
            if (t === 20) this.shift(-1);
        } else if (t < 27) {
            this.phase = 'Braking';
            if (this.gear > 1 && this.hold <= 0 && this.speed < 0.77 * this.limits[this.gear - 1])
                this.shift(-1);
            this.brake = Math.min(1, this.speed / (65 * (27 - t)));
        } else {
            this.phase = 'Idle';
            if (this.gear) this.shift(-1);
        }
        this.gas = this.step(1 / 120, pedal);
    }
}
