// SPDX-License-Identifier: MIT
// Local acoustic sources and losses at exhaust junctions.
#pragma once

#include "dsp.h"
#include "spec.h"

// First bending mode of a thin steel muffler wall driven by lining pressure.
// Far-field pressure is proportional to surface acceleration. Use the
// high-pass response s²/(s² + s*w/Q + w²), prewarped at resonance.
static Biquad shellRadiator(double hz, double mm) {
    constexpr double q = 11, participation = 0.065;
    const double w = 2 * PI * hz / SR;
    const double a = std::sin(w) / (2 * q), c = std::cos(w);
    // Input is pressure integrated over the casing (N). Steel weighs
    // 7.85 kg/m² per mm. Output in mPa at one metre, like the tip.
    const double gain = 1000 * 1.19 * participation / (4 * PI * 7.85 * mm);
    const double b = gain * (1 + c) / (2 * (1 + a));
    return {b, -2 * b, b, -2 * c / (1 + a), (1 - a) / (1 + a)};
}

// Part of the packed annulus around a perforated tube. The gas in the holes
// moves, the packing resists it and the gas behind it is compressed. Use volume
// flow (m3/s) and gauge pressure (Pa).
struct Lining {
    double neck = 0, compliance = 0, packing = 0;
    double mass = 0, resistance = 0, spring = 0;
    double flow = 0, pressure = 0;

    void tune(double c) {
        // At roughly atmospheric pressure the spring stiffness is independent
        // of temperature. The density of the gas and its impedance are not.
        const double rho = GAM * PATM / (c * c);
        mass = 2 * SR * rho * neck;
        resistance = packing * rho * c;
        spring = 0.5 * DT / compliance;
    }

    double scatter(double incident, double impedance) {
        // Implicit midpoint integration. Both adjoining pipes see the same
        // junction pressure p = incident - impedance * U. Solve for U and p
        // together so the branch can return energy without a sample of lag.
        const double u = (incident - pressure + mass * flow) /
                         (mass + resistance + spring + impedance);
        flow = 2 * u - flow;
        pressure += 2 * spring * u;
        return incident - impedance * u;
    }
};

struct ExhaustJunction {
    OnePole jetLow, jetHigh;
    Lining lining;
    double jet = 0, share = 0;             // share of the silencer's lining, 0 for a plain joint
    double shellArea = 0;

    void initJet(double inlet, double outlet, size_t branches = 1) {
        const double throat = std::min(inlet, outlet);
        const double ratio = throat / std::max(inlet, outlet);
        // A bundle of headers can shed vortices even at matched total area.
        jet = 0.018 * (1 - ratio * ratio / std::max(1.0, double(branches)));
        const double hz = clampd(165 / throat, 1300, 7800);
        jetLow.set(hz);
        jetHigh.set(hz * 0.12);
    }

    double scatter(double pressure, double flowPressure, double noise, Rng& rng, double impedance) {
        if (share > 0) pressure = lining.scatter(pressure, impedance);
        if (jet > 0 && noise > 0) {
            // Z*|U| = rho*c*|v|. Dividing by gamma*P gives a Mach estimate.
            // Roll off the quadratic law for strong blowdown pulses.
            const double flow = std::fabs(flowPressure);
            const double mach = std::min(1.0, flow / (GAM * PATM));
            pressure += jetHigh.hp(jetLow.lp(rng.bi())) * jet * noise * flow * mach;
        }
        return pressure;
    }
};

// A wider section bracketed by narrower pipes is a silencer. Gas flows through
// a perforated tube of the narrower bore, and the rest of the casing holds the
// lining. The holes take up a quarter of the tube wall, several times the bore
// area, so the lining absorbs well into the treble and passes the bass.
// Slightly wider pipes and tuned chambers keep most of their bore.
// Narrows path to the tubes and returns the joints between its sections.
static std::vector<ExhaustJunction> fitSilencers(std::vector<PipeSpec>& path) {
    const auto sections = path;
    std::vector<ExhaustJunction> joints(sections.size() - 1);
    for (size_t k = 1, end; k < sections.size(); k = end) {
        const double bore = sections[k].dia;
        double length = 0;
        for (end = k; end < sections.size() && sections[end].dia == bore; ++end) length += sections[end].len;
        if (end == sections.size() || sections[k - 1].dia >= bore || sections[end].dia >= bore) continue;
        const double core = std::max(sections[k - 1].dia, sections[end].dia);
        const double lined = smooth01((0.65 - core * core / (bore * bore)) / 0.45);
        if (lined == 0) continue;

        const double annulus = lined * (bore * bore - core * core);
        for (size_t i = k; i < end; ++i) path[i].dia = std::sqrt(bore * bore - annulus);
        // Lump half the lining at each end of the tube. Spreading it over more
        // joints absorbs about 20 dB more than recorded exhausts do, where
        // sound also leaks past through the casing and the baffles.
        Lining half;
        half.neck = 0.005 / (0.25 * PI * core * 0.5 * length * lined);
        half.compliance = PI / 4 * annulus * 0.5 * length / (GAM * PATM);
        // Fraction of the tube's impedance. A low profile gain is denser packing.
        half.packing = (0.15 + 0.35 * clampd((1 - sections[k].gain) * 10, 0, 1)) / (PI / 4 * core * core * lined);
        for (size_t i : {k - 1, end - 1}) {
            joints[i].lining = half;
            joints[i].share = 0.5;
            joints[i].shellArea = 0.5 * PI * bore * length * lined;
        }
    }
    for (size_t k = 0; k < joints.size(); ++k) joints[k].initJet(path[k].dia, path[k + 1].dia);
    return joints;
}

// Unflanged open end. A wave travels an extra 0.61 radii each way before
// reflection. The low-pass has that group delay at DC. Bias flow adds a
// resistive load proportional to Mach number at the outlet.
struct OpenEnd {
    OnePole endCorrection, beam;
    double bias = 0, previousFlow = 0;
    double targetA = 1, targetBias = 0;

    void tune(double radius, double c, double massFlow) {
        targetA = 1 / (1 + 1.22 * radius * SR / c);
        targetBias = clampd(massFlow * c / (PI * radius * radius * GAM * PATM), 0, 1);
    }
    double reflect(double incident) {
        // Smooth the thermal ticks before differentiating the outlet flow.
        constexpr double blend = DT / (0.001 + DT);
        endCorrection.a += blend * (targetA - endCorrection.a);
        bias += blend * (targetBias - bias);
        // Vortex shedding at a sharp lip also dissipates energy when the
        // flow reverses. Solve 2p+ = (1 + bias) Zu + rho u |u| / 2.
        const double p = endCorrection.lp(incident);
        const double b = 1 + bias;
        const double flowPressure = 4 * p / (b + std::sqrt(b * b + 4 * std::fabs(p) / (GAM * PATM)));
        return p - flowPressure;
    }
    // Short waves leave the pipe in a beam. Beside the car the level is 3 dB
    // down once the circumference reaches 1.6 wavelengths of the outside air.
    void aim(double radius) { beam.set(1.6 * 343 / (2 * PI * radius)); }
    double radiate(double volumeFlow) {
        // Compact monopole at a nominal 1 m. Use mPa for the microphone
        // signal. Steady mass transport alone cannot radiate a tone.
        const double acceleration = (volumeFlow - previousFlow) * SR;
        previousFlow = volumeFlow;
        return beam.lp(acceleration * (1000 * 1.19 / (4 * PI)));
    }
};
