// Standard Gamepad mapping. The same bindings generate the live control guide.
export const bindings = [
    {action:'gas', label:'Throttle', key:'W', pad:'RT', button:7, pedal:true},
    {action:'brake', label:'Brake', key:'S', pad:'LT', button:6, pedal:true},
    {action:'clutch', label:'Clutch', key:'V', pad:'B', button:1, pedal:true, manual:true},
    {action:'down', label:'Shift down', key:'Z', pad:'LB', button:4, manual:true},
    {action:'up', label:'Shift up', key:'X', pad:'RB', button:5, manual:true},
    {action:'mode', label:'Mode', key:'G', pad:'Y', button:3},
    {action:'ignition', label:'Ignition', key:'E', pad:'A', button:0}
];

export const keys = new Map(bindings.map(b => ['Key' + b.key, b.action]));
keys.set('ArrowUp', 'gas');
keys.set('ArrowDown', 'brake');
keys.set('ArrowLeft', 'prev');
keys.set('ArrowRight', 'next');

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
