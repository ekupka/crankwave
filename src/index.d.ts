export interface Preset {
    id: number;
    /** Stable manifest entry, e.g. "vw-kombi-1500". */
    key: string;
    name: string;
    idle: number;
    redline: number;
    cylinders: number;
    litres: number;
    /** km/h */
    topSpeed: number;
    gears: number;
}

export interface Controls {
    /** Listening position. Defaults to outside, the only position in light mode. */
    mic?: 'outside' | 'engineBay' | 'cabin';
    /** Limited to the preset's idle and redline. With the drivetrain it only sets the starting RPM. */
    rpm?: number;
    /** 0 to 1 */
    throttle?: number;
    /** 0 to 1. Drivetrain only. */
    brake?: number;
    /** 0 to 1, where 1 is pressed. Drivetrain only. */
    clutch?: number;
    /** Drivetrain starting gear only. */
    gear?: number;
    /** km/h. Drivetrain starting speed only. */
    speed?: number;
    /** Automatic gearbox. Drivetrain only, on by default. */
    automatic?: boolean;
}

export interface VoiceOptions extends Controls {
    /** Manifest key or zero-based index in the selected catalog. Defaults to 0. */
    preset?: string | number;
    /** Defaults to full. Light voices require light assets, game RPM and the outside mic. */
    mode?: 'full' | 'light';
    /** Let the simulation own RPM, gear and speed. Full mode only. */
    drivetrain?: boolean;
    volume?: number;
}

export interface Telemetry {
    rpm: number;
    /** km/h */
    speed: number;
    gear: number;
    /** Manifold pressure in atmospheres. Estimated in light mode. */
    manifold: number;
    throttle: number;
}

export class Crankwave {
    /** Loads the worklet, simulator and JSON engine profiles from the same base URL. */
    static load(context: AudioContext, options?: {
        baseUrl?: string | URL;
        /** Load the original 20 profiles with their original numeric IDs. */
        legacy?: boolean;
        /** Also load the optional SIMD renderer and the selected catalog's light calibration bank. */
        light?: boolean;
    }): Promise<Crankwave>;
    private constructor();
    readonly context: AudioContext;
    readonly presets: readonly Preset[];
    /** Load light assets on demand. Concurrent calls share one download. Full voices remain available on failure. */
    enableLight(): Promise<void>;
    createVoice(options?: VoiceOptions): EngineVoice;
}

/** @deprecated Use Crankwave. */
export {Crankwave as EngineSounds};

export class EngineVoice {
    private constructor();
    /** Connect this to a PannerNode or a THREE.PositionalAudio. Its gain is the volume. */
    readonly output: GainNode;
    readonly node: AudioWorkletNode;
    readonly preset: Preset;
    readonly mode: 'full' | 'light';
    readonly disposed: boolean;
    /** Updated 30 times a second while the audio runs. Null before the first update. */
    readonly telemetry: Telemetry | null;
    update(controls: Controls): void;
    /** Shift up (1) or down (-1). Drivetrain only. */
    shift(direction: 1 | -1): void;
    dispose(): void;
}
