// SPDX-License-Identifier: MIT
// One-dimensional pressure waves running in both directions.
#pragma once

#include "dsp.h"

struct Pipe {
    Delay fwd, bwd;                 // fwd runs away from the engine, bwd runs back
    OnePole lossF, lossB;           // wall friction eats the high frequencies
    double D = 10;                  // travel time in samples
    double S = 1e-3, Z = 1, Y = 1;  // area, impedance, admittance
    double g = 1;                   // broadband loss
    double steep = 0;               // wave steepening (loud peaks travel faster)
    double lag = 0;                 // travel time at the current temperature
    double front = 0, last = 0;     // steps until the latest sample lands, and its pressure
    double outF = 0, outB = 0;      // what arrives at the far end / the engine end
    // Exhaust only. Thermal quantities are updated at 750 Hz, with interpolated
    // acoustic travel times so a change of temperature cannot skip delay samples.
    static constexpr int thermalSteps = 64;
    double gasK = 720, wallK = 480;
    double surface = 0, volume = 0, travel = 0, zPerSample = 0, lagStep = 0;
    double flowSum = 0, heatSum = 0, flow = 0, energy = 0;
    double gainRef = 1, wallLoss = 0, wet = 1;

    void init(double len, double area, double c, double rho, double lossHz, double gain, double steepness) {
        S = area; Z = rho * c / S; Y = 1 / Z;
        D = std::max(3.0, len / c * SR);
        front = lag = D;
        fwd.init(D * 1.5 + 8); bwd.init(D * 1.5 + 8);
        lossF.set(lossHz); lossB.set(lossHz);
        g = gain; steep = steepness;
    }
    // Intake pipes have fixed travel time and no steepening.
    void arrive() {
        outF = lossF.lp(fwd.read(D)) * g;
        outB = lossB.lp(bwd.read(D)) * g;
    }
    void send(double inF, double inB) { fwd.write(inF); bwd.write(inB); }

    void initHot(double len, double dia, double lossHz, double gain, double steepness) {
        S = PI * dia * dia / 4;
        surface = PI * dia * len;
        volume = S * len;
        steep = steepness;
        travel = std::max(len * SR, 3 * std::sqrt(GAM * RGAS * 1200));
        front = lag = D = travel / std::sqrt(GAM * RGAS * gasK);
        // At ambient pressure rho*c = gamma*P/c. Keep both directions reciprocal.
        zPerSample = GAM * PATM / (S * travel);
        Z = lag * zPerSample; Y = 1 / Z;
        const double longest = travel / std::sqrt(GAM * RGAS * 300);
        fwd.init(1.2 * longest + 8); bwd.init(longest + 8);

        // Reference pipe is 1 m by 60 mm. More wall per volume in narrow
        // pipes, more absorption per metre in packed sections (low profile gain).
        const double distance = len * (std::sqrt(0.06 / dia) + 25 * std::max(0.0, 0.95 - gain));
        g = gainRef = std::pow(gain, distance);
        wallLoss = 0.005 * len * 0.06 / dia;

        // Approximate H(z)^distance by matching two quantities that add when
        // sections are joined: group delay at DC and log attenuation at Nyquist.
        // At distance 1 this reduces to the original low-pass. The dry path
        // lets arbitrarily short sections approach unity instead of adding poles.
        const double a = clampd(lpCoef(lossHz), 1e-6, 1);
        const double delay = distance * (1 - a) / a;
        const double drop = 1 - std::pow(a / (2 - a), distance);
        if (drop > 1e-8) {
            const double tau = delay / drop - 0.5;
            lossF.a = lossB.a = 1 / (1 + tau);
            wet = delay / tau;
        } else wet = 0;
    }
    void addHeat(double md, double temp) {
        flowSum += md;
        heatSum += md * clampd(temp, 300, 1200);
    }
    void updateHeader() {
        // Smooth the two fluxes together, so near-zero flow carries near-zero heat.
        constexpr double mix = thermalSteps * DT / (0.08 + thermalSteps * DT);
        flow += mix * (flowSum / thermalSteps - flow);
        energy += mix * (heatSum / thermalSteps - energy);
        flowSum = heatSum = 0;
        updateHeat(flow, energy);
    }
    void updateHeat(double md, double mdT) {
        // One mixed gas volume per section, coupled to a slower wall and 300 K
        // surroundings. md in kg/s, mdT in kg K/s. Implicit gas balance keeps
        // the update bounded even when several pipe volumes pass in one tick.
        constexpr double dt = thermalSteps * DT, cp = GAM * RGAS / (GAM - 1);
        const double rho = PATM / (RGAS * gasK);
        const double speed = md / (rho * S);
        const double forced = speed / (speed + 20);
        const double h = 12 + 95 * forced; // empirical film coefficient, W/(m² K)
        const double exchange = h * surface / cp;
        const double storage = (rho * volume + 0.06 * md) / dt;
        gasK = (storage * gasK + mdT + exchange * wallK) / (storage + md + exchange);
        wallK += dt * (h * (gasK - wallK) - 23 * (wallK - 300)) / 1800;
        const double c = std::sqrt(GAM * RGAS * gasK);
        lagStep = (travel / c - lag) / thermalSteps;
        g = gainRef / (1 + wallLoss * (1 + 0.4 * forced) * c / 575);
    }
    void arriveHot() {
        lag += lagStep;
        Z = lag * zPerSample; Y = 1 / Z;
        const double f = fwd.ahead(0), b = bwd.read(lag);
        outF = (f + wet * (lossF.lp(f) - f)) * g;
        outB = (b + wet * (lossB.lp(b) - b)) * g;
    }
    // Finite-amplitude waves: every sample lands after its own travel time. Crests catch up
    // with the troughs ahead of them and form shock fronts, the bright edge of the sound.
    void sendHot(double inF, double inB) {
        const double prev = front - 1;
        front = std::max(2.0, lag * (1 - clampd(inF * 8.9e-6 * steep, -0.2, 0.2)));
        size_t i = static_cast<size_t>(std::min(prev, front)) + 1;
        if (front > prev) {
            const double slope = (inF - last) / (front - prev);
            for (; i <= front; ++i) fwd.ahead(i) = static_cast<float>(last + slope * (i - prev));
            fwd.ahead(i) = static_cast<float>(inF);
        } else {                    // overtook: replace what it passed, from a point between two steps
            float& edge = fwd.ahead(i);
            edge += static_cast<float>((i - front) * (inF - edge));
            while (++i <= prev + 1) fwd.ahead(i) = static_cast<float>(inF);
        }
        last = inF;
        ++fwd.w;
        bwd.write(inB);
    }
};

// The throttle jet forms downstream. Estimate the fraction of acoustic
// power that travels upstream with the plane-wave area step transmission.
// Propagate once to the open inlet, independently of the mass solver.
struct IntakeJet {
    Delay path;
    OnePole loss, tip;

    void init(const Pipe& duct, const OnePole& inlet) {
        path.init(duct.D);
        loss = duct.lossF;
        tip = inlet;
    }
    double radiate(const Pipe& duct, double throat, double source) {
        const double ratio = throat / duct.S;
        const double arrived = loss.lp(path.read(duct.D)) * duct.g;
        path.write(source * 2 * std::sqrt(ratio) / (1 + ratio));
        return arrived - 0.96 * tip.lp(arrived);
    }
};

// Gas flow through a valve between a volume (cylinder) and the end of a pipe.
// Solved implicitly, so it stays stable no matter how far the valve is open.
// Returns mass flow out of the volume in kg/s; Upipe is the flow entering the pipe.
static inline double valveFlow(double Pc, double Tc, double V, double Pp, double Tp,
                               double Z, double A, double& Upipe) {
    if (Pp < 0.1 * PATM) Pp = 0.1 * PATM;
    const double d    = Pc - Pp;
    if (d == 0 || A <= 0) { Upipe = 0; return 0; }
    const bool   out  = d >= 0;
    const double Pu   = out ? Pc : Pp, Pd = out ? Pp : Pc, Tu = out ? Tc : Tp;
    // Volume change on the way through: the gas expands, and takes on the pipe's temperature.
    const double rat  = std::min(6.0, Pu / Pd) * (out ? Tp / Tc : 1.0);
    const double comp = GAM * Pc * DT / V;
    const double Zt   = out ? Z * rat + comp : Z + comp * rat;
    // Approximate the isentropic nozzle curve by a parabola in squared flow.
    // For GAM=1.33 this matches the critical pressure ratio and sonic flux,
    // with <0.8% flow error below choking, without pow() in the sample loop.
    static_assert(GAM == 1.33);
    constexpr double criticalDrop = 0.45963598236405034; // 1 - (2/(GAM+1))^(GAM/(GAM-1))
    constexpr double sonicSq = 0.4524289746119249;       // GAM * (2/(GAM+1))^((GAM+1)/(GAM-1))
    const double limitSq = sonicSq * A * A * RGAS * Tu;
    const double inv = 1 / (criticalDrop * Pu);
    const double x = std::fabs(d) * inv, z = Zt * inv;
    // Both sides react during this step. Solve U²/limitSq = 1-(x-zU-1)²
    // up to x-zU=1. Only choke if the remaining pressure drop permits it.
    const double b = limitSq * z, h2 = b * z;
    double U;
    if (x >= 1 && (x - 1) * (x - 1) >= h2) {
        U = std::sqrt(limitSq);
    } else {
        const double c = limitSq * x * (2 - x);
        const double root = std::sqrt(b * b + c);
        // Rationalize at small pressure drops to avoid subtracting near equals.
        U = x <= 1 ? c / (root + b * (1 - x)) : (root + b * (x - 1)) / (1 + h2);
    }
    if (!out) {                                                     // density at the actual port pressure
        Upipe = -U;
        return -U * std::max(0.1 * PATM, Pp - Z * U) / (RGAS * Tp);
    }
    Upipe = U * rat;
    return U * Pu / (RGAS * Tu);
}
