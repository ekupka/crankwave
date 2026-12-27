// SPDX-License-Identifier: MIT
// Compact crank-order and filtered-noise synthesizer for game-controlled engines.
#include <cmath>
#include <cstdint>
#include <algorithm>

namespace {
#include "../build/light-fields.h"
constexpr int rate = 48000, groups = 3;
static_assert((bins & (bins - 1)) == 0);
using Vec = float __attribute__((vector_size(16)));
using Seeds = uint32_t __attribute__((vector_size(16)));

// Four adjacent resonators share one SIMD lane group. The last tone and
// envelope entries wrap back to the first. JS pads each Patch to 16 bytes.
struct Patch {
    Vec noise[groups], envelope[bins + 1];
    float tone[size + 1], manifold;
};
static_assert(sizeof(Patch) == stride * sizeof(float));

Patch grid[speeds][loads];
Vec filters[groups][3];
float stereo[1024];
double dash[5];
float idle, redline, pedalTime, repeats, revs, spool;
float rpm, target, pedal, intake, throttle, speedAxis, loadAxis;
bool first = true, diesel;
float manifold, boost;
Vec levels[groups];

// Four white noise sources and four independent band-pass filters.
// Filter gains in prepare() account for the RMS of a signed 32-bit seed.
struct Band {
    Seeds seed;
    Vec a, b, c, z1, z2, n1, n2;
    Vec step() {
        seed = seed * 1664525u + 1013904223u;
        const Vec n = __builtin_convertvector((int32_t __attribute__((vector_size(16))))seed, Vec);
        const Vec y = (n - n2) * a + z1 * b + z2 * c;
        z2 = z1;
        z1 = y;
        n2 = n1;
        n1 = n;
        return y;
    }
};
Band bands[groups];
double phase;
float ground[256], energy, jet, gain = .3f;
float room[4][4096], previousRoom[4], damp[4];
unsigned cursor;
float lerp(float x, float y, float t) {
    return x + (y - x) * t;
}
Vec lerp(Vec x, Vec y, float t) {
    return x + (y - x) * t;
}
float clip(float x) {
    const float d = std::fabs(x) - .6f;
    return d <= 0 ? x : std::copysign(.6f + .38f * std::tanh(d / .38f), x);
}

// Adjacent RPM / pedal grid points. All four share the same crank angle,
// so e.g. a gear change alters the pitch without resetting the pulse train.
struct Blend {
    const Patch &a, &b, &c, &d;
    float u, v;
    Vec mix(Vec aa, Vec bb, Vec cc, Vec dd) const { return lerp(lerp(aa, bb, u), lerp(cc, dd, u), v); }
    float tone(int i, float x) const {
        auto read = [&](const Patch& p) { return lerp(p.tone[i], p.tone[i + 1], x); };
        return lerp(lerp(read(a), read(b), u), lerp(read(c), read(d), u), v);
    }
    Vec envelope(float angle) const {
        const float x = angle * (repeats * bins / size) - .5f + bins;
        const int i = int(x) & (bins - 1);
        auto read = [&](const Patch& p) { return lerp(p.envelope[i], p.envelope[i + 1], x - int(x)); };
        return mix(read(a), read(b), read(c), read(d));
    }
};
} // namespace

extern "C" {
Patch* patches(unsigned length) {
    return length == sizeof(grid) / sizeof(float) ? &grid[0][0] : nullptr;
}
Vec* coefficients(unsigned length) {
    return length == sizeof(filters) / sizeof(float) ? &filters[0][0] : nullptr;
}
float* prepare(float lo, float hi, float travel, float count, float cycle, int fuel, float turbo,
               uint32_t seed) {
    idle = lo;
    redline = hi;
    pedalTime = travel;
    repeats = count;
    revs = cycle;
    diesel = fuel;
    spool = turbo;
    for (int k = 0; k < groups; ++k) {
        auto& s = bands[k];
        s.seed = Seeds{0x51dfe332, 0x2bd5a006, 0x32215128, 0x9998c119} + unsigned(k) * 0x59df136du + seed;
        s.a = filters[k][0] * (1.7320508f / 2147483648.f);
        s.b = filters[k][1];
        s.c = filters[k][2];
    }
    phase = seed * (size / 4294967296.0);
    return stereo;
}
void controls(float speed, float gas) {
    rpm = speed;
    target = gas;
}
double* telemetry() {
    dash[0] = rpm;
    dash[3] = manifold;
    dash[4] = pedal;
    return dash;
}
// The outside mic in physics/studio.h, with one dry source and 32-bit
// delay lines. The four diffuse delays are 29.7, 37.1, 41.1 and 43.7 ms.
static void outside(float x, float desired, float* out) {
    ground[cursor & 255] = x;
    float left = x + .30f * ground[(cursor - 172) & 255];
    float right = x + .30f * ground[(cursor - 190) & 255];
    constexpr int delay[4] = {1425, 1780, 1972, 2097};
    // Each tap comes from a different address, so keep these delay lines
    // scalar and reuse the last sample's taps for fractional interpolation.
    float f[4], sum = 0;
    constexpr float fraction[4] = {.6f, .8f, .8f, .6f};
    for (int t = 0; t < 4; ++t) {
        const float tap = room[t][(cursor - delay[t]) & 4095];
        const float reflected = lerp(tap, previousRoom[t], fraction[t]);
        previousRoom[t] = tap;
        damp[t] += .2885f * (reflected - damp[t]);
        f[t] = .80f * damp[t];
        sum += f[t];
    }
    for (int t = 0; t < 4; ++t) room[t][cursor & 4095] = (t & 1 ? right : left) * .5f + f[t] - .5f * sum;
    ++cursor;
    left += .224f * (f[0] + f[2] - f[3]);
    right += .224f * (f[1] + f[3] - f[2]);
    const float pk = .5f * (left * left + right * right);
    energy += (pk > energy ? .0009f : .00010f) * (pk - energy);
    gain += .002f * (desired - gain);
    out[0] = clip(left * gain * .92f);
    out[1] = clip(right * gain * .92f);
}

static void block(float* out, int frames) {
    // Pedal travel matches the full engine. Approximate fuel delivery and
    // manifold filling in engine cycles, then map to the nonuniform load grid.
    const float dt = float(frames) / rate;
    pedal += std::clamp(target - pedal, -dt / (.55f * pedalTime), dt / pedalTime);
    const float cycle = 60.f * revs / rpm;
    // Intake to combustion spans about half a cycle. On sparsely firing
    // engines, the wait for the next charge is also audible on tip-in.
    if (!diesel) {
        const float wait = (pedal > intake ? .5f : .22f) * cycle / repeats;
        intake += (pedal - intake) * (dt / (dt + wait));
        if (intake < 1e-7f) intake = 0;
    } else {
        intake = pedal;
    }
    const float fill = std::min(.085f, (diesel ? .16f : .58f) * cycle);
    throttle += (intake - throttle) * (dt / (dt + fill + (intake > throttle ? .006f : .014f)));
    // A long coast can otherwise leave a subnormal blend weight in every
    // sample of an idle engine. Settle the controls below audible precision.
    if (throttle < 1e-7f) throttle = 0;
    const float speed = std::clamp((rpm - idle) / (redline - idle) * (speeds - 1), 0.f, float(speeds - 1));
    int k = 0;
    while (k < loads - 2 && throttle > stops[k + 1]) ++k;
    const float load = k + (throttle - stops[k]) / (stops[k + 1] - stops[k]);
    if (first) speedAxis = speed;
    if (std::fabs(speedAxis - speed) < 1e-6f) speedAxis = speed;
    if (std::fabs(loadAxis - load) < 1e-6f) loadAxis = load;
    auto cell = [](float x, float target, int count) {
        int i = int(x);
        return std::min(i - (i == x && target < x), count - 2);
    };
    const int i = cell(speedAxis, speed, speeds), j = cell(loadAxis, load, loads);
    Blend mix{grid[i][j], grid[i + 1][j], grid[i][j + 1], grid[i + 1][j + 1], speedAxis - i, loadAxis - j};
    // Stop at cell boundaries. A jump in RPM must never extrapolate the
    // timbre or introduce a discontinuity when the next block changes cells.
    speedAxis = std::clamp(lerp(speedAxis, speed, dt / (dt + .006f)), float(i), float(i + 1));
    loadAxis = std::clamp(lerp(loadAxis, load, dt / (dt + .006f)), float(j), float(j + 1));
    const float du = (speedAxis - i - mix.u) / frames, dv = (loadAxis - j - mix.v) / frames;
    manifold =
        lerp(lerp(mix.a.manifold, mix.b.manifold, mix.u), lerp(mix.c.manifold, mix.d.manifold, mix.u), mix.v);
    float drive = 1, release = 0;
    // A turbo takes time to reach the fitted steady-state pressure.
    // Let low and mid band energy decay more slowly after a lift.
    if (spool > 0) {
        const float equilibrium = std::max(manifold - 1, 0.f);
        const float tau = equilibrium > boost ? (diesel ? .72f : .53f) : (diesel ? .85f : .72f);
        boost += (equilibrium - boost) * dt / (dt + spool * tau);
        manifold += boost - equilibrium;
        drive = std::min(1.f, (1 + boost) / (1 + equilibrium));
        release = .30f * spool * std::clamp(3 * (boost - equilibrium), 0.f, 1.f) *
                  std::clamp((boost - .65f) * 3.f, 0.f, 1.f);
    }
    for (int g = 0; g < groups; ++g) {
        const Vec aim = mix.mix(mix.a.noise[g], mix.b.noise[g], mix.c.noise[g], mix.d.noise[g]);
        const float tail = release * (g == 2 ? .12f : 1.f);
        levels[g] = first ? aim : lerp(levels[g], aim, dt / (dt + tail));
    }
    first = false;
    const double step = rpm * (double(size) / (60 * rate)) / revs;
    // Track crank phase at audio rate. The noise envelopes vary far more
    // slowly, so interpolate them eight samples at a time.
    Vec env = mix.envelope(phase);
    float dry[128];
    for (int n = 0; n < frames;) {
        const Vec end = mix.envelope(phase + step * 8);
        const Vec delta = (end - env) * .125f;
        const int stop = std::min(n + 8, frames);
        for (; n < stop; ++n) {
            const int index = int(phase);
            const float tone = mix.tone(index, float(phase - index));
            phase += step;
            if (phase >= size) phase -= size;
            mix.u += du;
            mix.v += dv;
            const Vec hiss = bands[0].step() * levels[0] * env[0] + bands[1].step() * levels[1] * env[1] +
                             bands[2].step() * levels[2] * env[2];
            env += delta;
            jet += .17827504f * ((hiss[0] + hiss[1]) + (hiss[2] + hiss[3]) - jet);
            const float x = tone * drive + jet;
            dry[n] = x;
        }
    }
    // Separate passes keep the room filter state out of the oscillator
    // loop. Update the slower target gain at 1.5 kHz.
    float desired = 0;
    for (int n = 0; n < frames; ++n) {
        if ((n & 31) == 0) desired = std::min(1.6f, .24f * std::pow((std::sqrt(energy) + .0001f) / .9f, -.55f));
        outside(dry[n], desired, out + 2 * n);
    }
}
void render(int frames) {
    if (unsigned(frames) > 512) return;
    for (int i = 0; i < frames; i += 128) block(stereo + 2 * i, std::min(frames - i, 128));
}
}
