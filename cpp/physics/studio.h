// SPDX-License-Identifier: MIT
// Microphones, space and mastering.
#pragma once

#include "simulation.h"

enum class Mic { Outside = 0, EngineBay = 1, Cabin = 2 };

class Studio {
public:
    struct Mix {
        double exhaust = 1, intake = .55, mechanical = .8, road = .6, width = 1;
        double reflection = .30, left = 173, right = 191, room = .16, feedback = .80;
        double compression = .55, output = 1.15, threshold = .6;
        double attack = .0009, release = .00010, ceiling = 1.6;
    } mix;
    void filters(double hp, double damping) {
        for (auto& f : dcOut) { f.set(hp, RATE); if (!hp) f.z = 0; }
        for (auto& f : fdLp) f.set(damping, RATE);
    }
    std::atomic<Mic> mic{Mic::Outside};
    std::atomic<double> volume{0.8};

    explicit Studio(const Engine& engine) {
        const double len[4] = {0.0297, 0.0371, 0.0411, 0.0437};
        for (int i = 0; i < 4; ++i) { fdn[i].init(len[i] * RATE); fl[i] = len[i] * RATE; fdLp[i].set(2600, RATE); }
        ground[0].init(400); ground[1].init(400);
        for (int c = 0; c < 2; ++c) {
            dcOut[c].set(30, RATE); boom[c].bandpass(95, 0.9, RATE); wall[c].lowpass(620, 0.6, RATE); exLp[c].lowpass(1500, 0.6, RATE);
        }
        inLp.lowpass(1500, 0.6, RATE); meLp.lowpass(1400, 0.6, RATE);
        if (engine.spec.diesel) {
            // A suspended cab already has two pressure-driven modes. For
            // a conventional cabin, reinforce the body's own resonance.
            cabinMech = 0.48;
            cabinBody = engine.hasCabMounts() ? 1.2 : 0.24;
            meLp.lowpass(950, 0.6, RATE);
            if (engine.spec.bodyHz > 0 && !engine.hasCabMounts()) {
                for (auto& f : boom) f.bandpass(engine.spec.bodyHz, 5, RATE);
                boomGain = 1.2;
            }
        }
    }

    void render(Engine& e, float* out, int frames, double fade0 = 1, double fade1 = 1) {
        const Mic m = mic.load();
        if (m != lastMic) {
            // Inactive mic filters do not advance. Discard their old ringing
            // when returning to a position at a different speed or load.
            for (auto& f : boom) f.z1 = f.z2 = 0;
            for (auto& f : wall) f.z1 = f.z2 = 0;
            for (auto& f : exLp) f.z1 = f.z2 = 0;
            inLp.z1 = inLp.z2 = meLp.z1 = meLp.z2 = 0;
            lastMic = m;
        }
        const double vol = volume.load();
        for (int n = 0; n < frames; ++n) {
            double s[5] = {0, 0, 0, 0, 0};
            e.step(s[0], s[1], s[2], s[3]);
            s[4] = e.road;
            double L, R, wet;
            if (m == Mic::Outside) {
                L = mix.exhaust * s[0] + mix.intake * s[2] + mix.mechanical * s[3];
                R = mix.exhaust * s[1] + mix.intake * s[2] + mix.mechanical * s[3];
                L += mix.road * s[4]; R += mix.road * s[4];
                double side = (L - R) * .5 * (mix.width - 1);
                L += side; R -= side;
                wet = mix.room;
            }
            else if (m == Mic::EngineBay) {
                // The open bay picks up the head more directly than the chassis.
                const double near = e.spec.diesel ? s[3] - 0.55 * e.bodySound - 0.82 * e.mountSound : s[3];
                double x = 1.5 * s[2] + 2.6 * near + 0.3 * s[4];
                L = 0.45 * exLp[0].run(s[0]) + x; R = 0.45 * exLp[1].run(s[1]) + x; wet = 0.10;
            }
            else {
                // The firewall attenuates airborne clatter, while the body
                // carries the low firing harmonics into the cabin.
                const double inside = cabinMech * s[3] + cabinBody * e.bodySound;
                double x = 1.2 * inLp.run(s[2]) + 1.2 * meLp.run(inside) + 0.10 * s[2] + 0.8 * s[4];
                L = wall[0].run(s[0]) * 0.85 + 0.05 * s[0] + x; R = wall[1].run(s[1]) * 0.85 + 0.05 * s[1] + x;
                L += boomGain * boom[0].run(L); R += boomGain * boom[1].run(R); wet = 0.05;
            }
            profileMark(12);
            // reflection off the ground, then a small diffuse space
            ground[0].write(L); ground[1].write(R);
            if (m == Mic::Outside) { L += mix.reflection * ground[0].read(mix.left); R += mix.reflection * ground[1].read(mix.right); }
            double f[4], sum = 0;
            for (int i = 0; i < 4; ++i) { f[i] = fdLp[i].lp(fdn[i].read(fl[i])) * mix.feedback; sum += f[i]; }
            for (int i = 0; i < 4; ++i) fdn[i].write((i & 1 ? R : L) * 0.5 + f[i] - 0.5 * sum);
            L += wet * (f[0] + f[2] - f[3]) * 1.4; R += wet * (f[1] + f[3] - f[2]) * 1.4;
            L = dcOut[0].hp(L); R = dcOut[1].hp(R);
            profileMark(13);

            // A recorder's level control: idle stays audible, full throttle does not clip.
            const double pk = 0.5 * (L * L + R * R);
            env += (pk > env ? mix.attack : mix.release) * (pk - env);
            const double lvl = std::sqrt(env) + 1e-4;
            const double g = std::pow(lvl / 0.9, -mix.compression) * 0.24;
            gain += 0.002 * (std::min(g, mix.ceiling) - gain);
            profileMark(14);
            const double fade = fade0 + (fade1 - fade0) * n / frames;
            L *= gain * vol * fade * mix.output; R *= gain * vol * fade * mix.output;
            out[2 * n]     = static_cast<float>(limit(L));
            out[2 * n + 1] = static_cast<float>(limit(R));
            profileMark(15);
        }
    }

private:
    Mic lastMic = Mic::Outside;
    Delay fdn[4], ground[2];
    double fl[4]{};
    OnePole fdLp[4], dcOut[2];
    Biquad boom[2], wall[2], exLp[2], inLp, meLp;
    double cabinMech = 1, cabinBody = 0, boomGain = 0.9;
    double env = 0.0, gain = 0.3;
    double limit(double x) const {
        const double a = std::fabs(x);
        if (a <= mix.threshold) return x;
        const double span = 0.98 - mix.threshold;
        const double y = mix.threshold + span * std::tanh((a - mix.threshold) / span);
        return x < 0 ? -y : y;
    }
};
