// Standard Gamepad mapping and the live keycaps on the driving controls.
export const bindings = [
    {action:'gas', key:'W', pad:'RT', button:7, pedal:true},
    {action:'brake', key:'S', pad:'LT', button:6, pedal:true},
    {action:'clutch', key:'V', pad:'B', button:1, pedal:true},
    {action:'down', key:'Q', pad:'LB', button:4},
    {action:'up', key:'E', pad:'RB', button:5},
    {action:'mode', key:'G', pad:'Y', button:3},
    {action:'ignition', key:'F', pad:'A', button:0}
];

export const keys = new Map(bindings.map(b => ['Key' + b.key, b.action]));
keys.set('ArrowUp', 'gas');
keys.set('ArrowDown', 'brake');
keys.set('ArrowLeft', 'prev');
keys.set('ArrowRight', 'next');

// Keep linear finger travel separate from engine demand. The quadratic Bézier
// (0,0), (.5,3/16), (1,1) gives 25% throttle at the initial 40% position.
export class ThrottleSlide {
    position = .4;

    constructor(y, travel) {
        this.y = y;
        this.travel = Math.max(72, travel);
    }

    get gas() {
        const t = this.position;
        return 2 * (1 - t) * t * (3 / 16) + t * t;
    }

    move(y) {
        // Discard overshoot so reversing direction always has an immediate effect.
        this.position = Math.max(0, Math.min(1, this.position + (this.y - y) / this.travel));
        this.y = y;
    }
}

export function readPad(pad) {
    const input = {};
    for (const {action, button, pedal} of bindings) {
        const b = pad.buttons[button];
        if (pedal && b?.value > .04) input[action] = b.value;
        else if (!pedal && b?.pressed) input[action] = 1;
    }
    if (pad.buttons[14]?.pressed) input.prev = 1;
    if (pad.buttons[15]?.pressed) input.next = 1;
    return input;
}

// Keep independently held keys, pointers and the controller separate. Gear changes
// are edges, while pedals retain their pressure until the last source releases.
export class Controls {
    sources = new Map();
    held = {};
    automatic = true;
    assist = true;

    set(source, input) {
        if (Object.keys(input).length) this.sources.set(source, input);
        else this.sources.delete(source);
        const next = {};
        for (const values of this.sources.values()) {
            for (const [action, amount] of Object.entries(values))
                next[action] = Math.max(next[action] || 0, amount);
        }
        const pressed = Object.keys(next).filter(action => !this.held[action]);
        this.held = next;
        return pressed;
    }

    clear() {
        this.sources.clear();
        this.held = {};
    }

    get pedals() {
        const {gas = 0, brake = 0, clutch = 0} = this.held;
        return {gas, brake, clutch:this.automatic ? 0 : clutch, automatic:this.automatic};
    }

    get canShift() {
        return !this.automatic && (this.assist || this.held.clutch >= .8);
    }
}
