// SPDX-License-Identifier: MIT
// WASM interface to the full engine simulation. Built by scripts/build.mjs.

#define _LIBCPP_VERBOSE_ABORT(...) __builtin_trap()
#include "physics/auto_driver.h"
#include "physics/studio.h"
#include "../build/fields.h"
#include <optional>

// Zig 0.13's threaded C++ runtime cannot link on single-threaded WASI.
void* operator new(size_t n) {
    if (void* p = std::malloc(n ? n : 1)) return p;
    std::abort();
}
void operator delete(void* p) noexcept { std::free(p); }

// One engine per instance. Calibrate separately before starting the worklet.
struct Voice {
    explicit Voice(const EngineSpec& s) : engine(s, false), studio(engine) {}
    Engine engine;
    Studio studio;
    AutoDriver driver;
    bool demo = false;
    int remaining = 0;
    double gains[3], dash[5];
    float stereo[1024];

    double params[28]{};
    void tune() {
        auto p = params;
        studio.mix = {p[0],p[1],p[2],p[3],p[4],p[5],p[6],p[7],p[8],p[9],p[10],p[11],p[12],
                      p[25]/1000000, p[26]/1000000, p[27]};
        studio.filters(p[13], p[14]);
        auto& s = engine.spec;
        s.burnVar = p[15]; s.steep = p[16]; s.exNoise = p[17];
        s.crackle = p[18]; s.crossMix = p[19]; s.gearWhine = p[20];
        s.exLevel = p[21]; s.inLevel = p[22]; s.mechLevel = p[23]; s.airHz = p[24];
        for (auto& h : engine.headers) h.pipe.steep = s.steep;
        for (auto& b : engine.banks) {
            b.air.set(s.airHz);
            for (auto& pipe : b.pipes) pipe.steep = s.steep;
        }
    }

    double* calibrate() {
        engine.calibrateLevels();
        gains[0] = engine.gEx;
        gains[1] = engine.gIn;
        gains[2] = engine.gMech;
        return gains;
    }

    void prepare(double exhaust, double intake, double mechanical) {
        engine.gEx = exhaust;
        engine.gIn = intake;
        engine.gMech = mechanical;
        engine.warmStart();
    }

    void engage(double rpm, double kmh, int gear) {
        engine.holdRpm = false;
        engine.ripple = {};
        engine.starter = engine.catchT = 0;
        engine.omega = rpm * 2 * PI / 60;
        engine.wheel = engine.vel = kmh / 3.6;
        engine.gear = std::clamp(gear, 0, engine.spec.gears);
        engine.shifting = engine.locked = false;
        engine.queued = 0;
        engine.bite = 1;
        engine.twist = engine.shaftT = 0;
    }

    void dyno(double rpm) {
        if (!engine.holdRpm) engage(rpm, 0, 0);
        engine.holdRpm = true;
        engine.omega = rpm * 2 * PI / 60;
    }
};
static std::optional<Voice> voice;
static std::vector<double> data;

extern "C" {
// JS writes a validated, packed profile once before calibration or playback.
double* input(unsigned size) {
    data.resize(size);
    return data.data();
}
double* preset(unsigned cylinders, unsigned pipes) {
    if (!cylinders || !pipes || data.size() != fieldCount + 3 + 5ULL * cylinders + 4ULL * pipes)
        return nullptr;
    EngineSpec s{};
    readFields(s, data.data());
    auto p = data.data() + fieldCount;
    for (double& hz : s.block) hz = *p++;
    for (unsigned i = 0; i < cylinders; ++i, p += 5)
        s.cyl.push_back({p[0], int(p[1]), p[2], int(p[3]), p[4]});
    for (unsigned i = 0; i < pipes; ++i, p += 4)
        s.exhaust.push_back({p[0], p[1], p[2], p[3]});
    return voice.emplace(s).params;
}
void tune() { voice->tune(); }
double* calibrate() { return voice->calibrate(); }
float* prepare(double exhaust, double intake, double mechanical) {
    voice->prepare(exhaust, intake, mechanical);
    return voice->stereo;
}
void engage(double rpm, double kmh, int gear) { voice->engage(rpm, kmh, gear); }
void shift(int direction) { voice->engine.userShift(direction); }
void controls(double target, double gas, double brake, double clutch, int automatic, int mic) {
    voice->studio.mic = static_cast<Mic>(mic);
    // Negative target runs the scripted demo drive. Zero releases the crank.
    if (target < 0) {
        if (!voice->demo) {
            voice->demo = true;
            voice->remaining = 0;
            voice->driver.reset();
            voice->engage(0, 0, 0);
            voice->engine.start();
        }
        return;
    }
    voice->demo = false;
    if (target > 0) voice->dyno(target);
    voice->engine.setThrottle(gas);
    voice->engine.setBrake(brake);
    voice->engine.setClutch(clutch);
    voice->engine.setAutomatic(!target && automatic);
}
void render(int frames) {
    if (unsigned(frames) > 512) return;
    if (!voice->demo) return voice->studio.render(voice->engine, voice->stereo, frames);
    // The demo driver updates every 256 frames.
    for (int i = 0; i < frames;) {
        if (!voice->remaining) {
            voice->driver.drive(voice->engine, 256.0 / RATE);
            voice->remaining = 256;
        }
        int n = std::min(voice->remaining, frames - i);
        voice->studio.render(voice->engine, voice->stereo + 2 * i, n);
        voice->remaining -= n;
        i += n;
    }
}
double* telemetry() {
    const auto t = voice->engine.telemetry();
    voice->dash[0] = t.rpm;
    voice->dash[1] = t.kmh;
    voice->dash[2] = t.gear;
    voice->dash[3] = t.map;
    voice->dash[4] = t.pedal;
    return voice->dash;
}
}
