// SPDX-License-Identifier: MIT
// Gas flow, combustion, crankshaft, drivetrain and mechanical sound.
#pragma once

#include "pipes.h"
#include "spec.h"
#include "exhaust.h"

struct Telemetry {
    double rpm = 0, throttle = 0, pedal = 0, brake = 0, clutch = 1, map = 1, boost = 0, kmh = 0, kw = 0, nm = 0, slip = 0, g = 0;
    int  gear = 0;
    bool running = false, limiter = false, shifting = false, clutchSlip = false, traction = false, launch = false;
    bool automatic = false, tcOn = true;
};

// Four-point interpolation for smooth curves on [0, 1].
struct Curve {
    static constexpr int N = 2048;
    struct Segment { double a, b, c, d; };
    std::vector<Segment> segments;

    template<class F> void init(F f) {
        segments.resize(N + 1);
        double prev = f(-1.0 / N), value = f(0), next = f(1.0 / N);
        for (int i = 0; i <= N; ++i) {
            double last = f(double(i + 2) / N);
            double a = value - prev, b = next - value, c = last - next;
            double d = (a - 2 * b + c) / 6;
            segments[i] = {value, (a + b) * 0.5 - d, (b - a) * 0.5, d};
            prev = value; value = next; next = last;
        }
    }
    double at(double u) const {
        double x = clampd(u, 0, 1) * N;
        int i = static_cast<int>(x);
        double t = x - i;
        const auto& s = segments[i];
        return s.a + t * (s.b + t * (s.c + t * s.d));
    }
};

// Profile builds report the stage just completed to the benchmark worker.
#ifdef PROFILE_STAGES
extern "C" __attribute__((import_module("env"), import_name("now"))) double profileNow();
static double profileTime[16], profileLast;
extern "C" __attribute__((export_name("timings"))) double* timings() {
    profileLast = profileNow();
    return profileTime;
}
static inline void profileMark(int stage) {
    const double now = profileNow();
    profileTime[stage] += std::min(now - profileLast, 0.2);
    profileLast = now;
}
#else
#define profileMark(stage) ((void)0)
#endif

// With an external tachometer the game supplies the average crank speed.
// Compression and power strokes still exchange energy with the flywheel.
// A damped torsional spring keeps the phase excursion bounded, so it cannot
// accumulate a speed error. Torque in Nm, inertia in kg m², angles in radians.
struct CrankRipple {
    double angle = 0, speed = 0;

    void advance(double torque, double inertia, double omega) {
        constexpr double w = 2 * PI * 5;
        speed += DT * (torque / inertia - 2 * w * speed - w * w * angle);
        const double limit = 0.15 * omega;
        speed = clampd(speed, -limit, limit);
        angle += speed * DT;
    }
};

// One stream per bore and time scale. Drawing audio samples must never
// advance the sequence of charges, even when the acoustic tails overlap.
struct BoreVariation {
    Rng cycleRng, noiseRng;
    double trim = 1, delay = 0, charge = 0;

    void init(unsigned index) {
        cycleRng.s = 0xA511E9B3u + 0x9E3779B8u * index;
        noiseRng.s = 0x63D83595u + 0x85EBCA6Au * index;
        trim = 1 + 0.012 * cycleRng.bi();
        delay = 0.16 * cycleRng.bi();  // fixed ignition offset in crank degrees
    }

    double nextCharge() {
        // Residual charge carries between cycles. Keep unit variance.
        charge = 0.28 * charge + 0.96 * cycleRng.gauss();
        return charge;
    }

    void varyTiming(double variation, double& start, double& duration) {
        // A weak charge tends to light later and burn more slowly.
        const double lag = delay - clampd(variation * charge * 3, -0.65, 0.65);
        start += lag;
        duration *= 1 + 0.025 * lag;
    }
};

class Engine {
public:
    EngineSpec spec;

    explicit Engine(const EngineSpec& s, bool calibrate = true) : spec(s) {
        build();
        if (calibrate) calibrateLevels();
    }

    // ---- controls ------------------------------------------------------------
    // The pedals are targets: a foot needs a moment to travel, see pedals().
    void setThrottle(double t) { gasTarget = clampd(t, 0, 1); }
    void setBrake(double b)    { brakeTarget = clampd(b, 0, 1); }
    void setClutch(double c)   { clutchTarget = clampd(c, 0, 1); }              // 1 = pedal pushed down
    void setAutomatic(bool on) { automatic = on && !spec.propeller; }
    void setTraction(bool on)  { tcOn = on; }
    void toggleIgnition()      { if (ignition) ignition = false; else start(); }
    void start()               { ignition = true; starter = 5.0; catchT = 0.45 + 0.5 * rng.uni(); }
    void warmStart() {
        ignition = true; catchT = 0;
        omega = spec.idle * 2 * PI / 60;
        lastRpm = spec.idle;
        if (!spec.diesel) pPlenum = 0.35 * PATM;
    }

    enum class Shift { Ok, AtEnd, TooFast };
    Shift shift(int dir) {
        if (spec.propeller) return Shift::AtEnd;
        const int from = shifting ? shiftTo : gear;
        int to = std::max(0, std::min(spec.gears, from + dir));
        if (to == from) return Shift::AtEnd;
        // From neutral while rolling, pick the gear that suits the speed.
        if (from == 0) while (to < spec.gears && gearRpm(to) > spec.redline * 0.85) ++to;
        if (dir < 0 && to > 0 && gearRpm(to) > spec.redline * 1.02) return Shift::TooFast;   // would over-rev
        if (shifting && swapped) { queued = dir; return Shift::Ok; }                       // finish this one first
        if (shifting) { shiftTo = to; return Shift::Ok; }
        beginShift(to);
        return Shift::Ok;
    }
    Shift userShift(int dir) { userHold = 2.5; return shift(dir); }     // the automatic leaves the driver's choice alone for a bit
    void neutral() { if (gear || shifting) { queued = 0; beginShift(0); } }
    double gearRpm(int g) const { return wheel * ratio(g) * 60 / (2 * PI); }              // rpm the wheels would ask for

    Telemetry telemetry() const {
        Telemetry t;
        t.rpm = rpm(); t.throttle = thr; t.pedal = pedal; t.brake = brake; t.clutch = 1 - clutchPedal;
        t.map = pPlenum / PATM; t.boost = boost / 1e5;
        t.kmh = vel * 3.6; t.nm = showT; t.kw = std::max(0.0, showT * omega / 1000);
        t.gear = shifting && swapped ? shiftTo : gear;
        t.running = ignition && rpm() > spec.idle * 0.5; t.limiter = limiting;
        t.shifting = shifting; t.clutchSlip = gear > 0 && !shifting && !locked && pedal > 0.03 && ignition;
        t.slip = slip; t.g = accel / 9.81; t.traction = tcCut > 0.08; t.launch = launchHold; t.automatic = automatic; t.tcOn = tcOn;
        return t;
    }
    double rpm() const { return omega * 60 / (2 * PI); }

    double road = 0;             // tyres and wind, a fifth microphone signal written by step()
    // Structural contributions to the mechanical mic, also available to the
    // studio for positions with different coupling to the chassis.
    double bodySound = 0, mountSound = 0;
    bool hasCabMounts() const { return splitBankCab; }

    // One simulation step. Fills the exhaust (stereo), intake and mechanical signals.
    void step(double& exL, double& exR, double& in, double& mech) {
        pedals();
        gearbox();
        controls();
        const double dTheta = (omega + (holdRpm ? ripple.speed : 0)) * DT;
        thetaDeg += dTheta * (180 / PI);
        if (thetaDeg >= cycle) thetaDeg -= cycle;
        profileMark(1);

        if (++thermalClock == Pipe::thermalSteps) {
            thermalClock = 0;
            for (auto& b : banks) {
                double md = 0, mdT = 0;
                for (int i : b.heads) {
                    Pipe& h = headers[i].pipe;
                    h.updateHeader();
                    md += h.flow;
                    mdT += h.flow * h.gasK;
                }
                for (auto& p : b.pipes) {
                    p.updateHeat(md, mdT);
                    mdT = md * p.gasK;
                }
                for (size_t k = 0; k < b.joints.size(); ++k) {
                    auto& j = b.joints[k];
                    if (j.share > 0) j.lining.tune(std::sqrt(GAM * RGAS * b.pipes[k + 1].gasK));
                }
                b.tip.tune(spec.exhaust.back().dia / 2, std::sqrt(GAM * RGAS * b.pipes.back().gasK), md);
            }
        }
        for (auto& h : headers) { h.pipe.arriveHot(); h.U = 0; }
        for (auto& b : banks) for (auto& p : b.pipes) p.arriveHot();
        profileMark(2);

        double torque = 0, knock = 0, runnerFlow = 0;
        for (auto& c : cyls) {
            if (spec.kind == Kind::TwoStroke) stepTwoStroke(c, dTheta, torque, knock, runnerFlow);
            else                              stepFourStroke(c, dTheta, torque, knock, runnerFlow);
        }

        stepIntake(runnerFlow, in);
        profileMark(7);
        stepExhaust(exL, exR);
        if (spec.flap) exL = exR = flapSound();
        profileMark(8);
        stepCrank(torque);
        profileMark(9);
        stepMechanical(knock, mech);
        profileMark(10);
        road = roadSound();

        exL *= gEx * spec.exLevel; exR *= gEx * spec.exLevel;
        in = in * gIn * spec.inLevel + blowerSound();
        if (spec.propeller) { double p = propSound(); exL += p; exR += p; }
        profileMark(11);
    }

private:
    friend struct Voice;
    struct Injection {
        double start, duration, fraction, rapidShare, burned;
    };
    struct Cylinder {
        CylSpec s{};
        int header = 0;
        double V = 0, P = PATM, T = 400, m = 0, mf = 0;   // volume, pressure, temp, mass, fresh mass
        double back = 0;                                   // burnt gas pushed back into the intake
        double Q = 0, xb = 0, burnStart = 0, burnDur = 50; // heat release
        std::array<Injection, 4> injections{};
        int injectionCount = 0;
        bool   armed = true, burning = false;
        double Ux = 0;                                     // last exhaust flow
        double eddyRate = 0;                               // passing rate at the speed of sound, radians per step
        OnePole jet, eddy;                                 // turbulence in the exhaust valve gap
        BoreVariation bore;
        double transmission = 1, rise = 0, rattleEnv = 0, clatterEnv = 0;
        double headGain = 1;                               // transmission from this bore to the head
        double pitch = 0, bend = 0;                        // pressure coupling to the cab
        double Pcc = PATM;                                 // crankcase pressure (two-stroke)
        double lastPh = 0;
        Pipe   runner;
    };
    struct Header { Pipe pipe; int bank = 0; double U = 0, Ulast = 0, momentPerPa = 0; };
    struct Bank {
        std::vector<Pipe> pipes;
        std::vector<int>  heads;
        ExhaustJunction collector;
        std::vector<ExhaustJunction> joints;
        Biquad shell;
        double shellPressure = 0;
        Rng jetRng;
        OpenEnd tip;
        OnePole n1, n2, air, radiation;
        double fuel = 0, popEnv = 0, popTail = 0, popAmp = 0, popRise = 0, popTau = 0.002, panL = 0.7, panR = 0.7;
        double pj = 0, fIn = 0;
    };

    std::vector<Cylinder> cyls;
    std::vector<Header>   headers;
    std::vector<Bank>     banks;
    int thermalClock = 0;
    Pipe duct;
    OnePole ductTip, inNoise;
    IntakeJet intakeJet;
    Rng rng;

    double cycle = 720, norm = 1;             // shaft degrees per cycle; scale to 4-stroke degrees
    double Vd = 0, Vc = 0, crankR = 0, rodL = 0, pistonA = 0;
    double Aex = 0, Ain = 0, Athr = 0, Vpl = 0;

    double omega = 0, thetaDeg = 0;
    CrankRipple ripple;
    double pedal = 0, thr = 0, thrLP = 0, idleTrim = 0, idleAir = 0, idleSpark = 1, rateLP = 0, lastRpm = 0, brake = 0;
    double gasTarget = 0, brakeTarget = 0, clutchTarget = 0, clutchPedal = 0, want = 0, alpha = 0, lastOmega = 0;
    double pPlenum = PATM, boost = 0, turbo = 0, exFlow = 0, exFlowRef = 1, throttleFlow = 0;
    double heat = 0.4, torqueLP = 0, peakTorque = 100, nominalTorque = 100;
    bool   ignition = false;
    double catchT = 0, starter = 0, fuelCut = 0, limitHold = 0;
    bool   limiting = false, overrun = false, cutSpark = false;
    bool   holdRpm = false;
    // gearbox and clutch
    int    gear = 0, shiftFrom = 0, shiftTo = 0, queued = 0;
    bool   shifting = false, swapped = false, locked = false, automatic = false, launchHold = false;
    double shiftT = 0, bite = 1, twist = 0, shaftT = 0, autoWait = 0, userHold = 0, matchedT = 0;
    double shiftLoad = 0, shiftPedal = 0, shiftRetard = 0;
    // car
    double vel = 0, accel = 0, wheel = 0, slip = 0, tyreF = 0, gTop = 1, tcCut = 0, tcHeld = 0, showT = 0;
    bool   tcOn = true;
    double bovPhase = 0, bovT = 0, bovAmp = 0, lastThr = 0;
    double phTurbo = 0, phBlower = 0, phGear = 0, phStart = 0, phProp = 0;
    OnePole bovLp, bovHp, propLp, propHp, whLp, roadLp, windLp, windHp, scrubLp;
    Biquad sq1, sq2;
    double sqEnv = 0, clunk = 0;
    double wob = 0;

    // loose flap
    double push = 0, gut = 0, tank = 1, flapX = -1, flapV = 0, flowWas = 0, leak = 0, grip = 1;
    OnePole sway, soft, wet;
    Biquad cheeks;

    Biquad res[3], body, panel, impact, rattle, mounts, head, cover;
    Biquad crankcase, seat;
    double bearingLoad = 0, seatEnv = 0, casePower = 0;
    double rocking = 0, headLevel = 0, cabPower = 0;
    bool splitBankCab = false;
    double strike = 0, blockStrike = 0;
    double tick = 0; OnePole tickLp, knockHp, mechLp;

    double gEx = 1, gIn = 1, gMech = 1;

    // ---- construction --------------------------------------------------------
    void configureCab() {
        // Center the linear pitch and opposite-bank quadratic bending
        // modes independently so uniform pressure produces no motion.
        for (int b = 0; b < 2; ++b) {
            double sum = 0, count = 0, square = 0;
            for (const auto& c : cyls) if (c.s.bank == b) {
                sum += c.s.position;
                ++count;
            }
            for (auto& c : cyls) if (c.s.bank == b) {
                c.pitch = c.s.position - sum / count;
                square += c.pitch * c.pitch;
            }
            for (auto& c : cyls) if (c.s.bank == b)
                c.bend = (b ? -1 : 1) * (c.pitch * c.pitch - square / count);
        }
    }

    void build() {
        const int n = static_cast<int>(spec.cyl.size());
        cycle = spec.kind == Kind::Rotary ? 1080 : (spec.kind == Kind::TwoStroke ? 360 : 720);
        norm  = spec.kind == Kind::Rotary ? 720.0 / 1080.0 : 1.0;
        Vd = spec.litres * 1e-3 / n;
        if (spec.kind == Kind::Rotary) Vd = spec.litres * 1e-3 / (n / 3.0);     // three faces per rotor
        Vc = Vd / (spec.compression - 1);
        const double bore = std::cbrt(4 * Vd * spec.boreStroke / PI);
        pistonA = PI * bore * bore / 4;
        crankR = Vd / pistonA / 2;
        rodL = crankR * 2 * spec.rodRatio;
        if (spec.kind == Kind::FourStroke && cam.segments.empty()) cam.init([](double u) {
            double s = std::sin(PI * u);
            const double lift = s * s * (1.35 - 0.35 * s * s);
            // Approximate seat restriction at low lift. Aex and Ain already
            // include full-lift discharge. Keep the correction in the cam table.
            return lift * (1 - 0.14 * (1 - lift) * (1 - lift));
        });
        displacement.init([this](double u) { return exactVolume(u * 360); });
        Aex = 0.120 * pistonA * spec.breath;
        Ain = 0.155 * pistonA * spec.breath;
        const int breathers = spec.kind == Kind::Rotary ? n / 3 : n;
        // Few cylinders share a throttle poorly (their intake strokes do not overlap), so it must be larger.
        Athr = 0.085 * pistonA * breathers * spec.breath * std::pow(std::max(1.0, 4.0 / breathers), 0.7);
        if (spec.kind == Kind::TwoStroke) Athr *= 1.4;
        Vpl = spec.plenum * 1e-3;

        const double cIn = 345, rhoIn = 1.19;

        int nb = 0;
        for (auto& c : spec.cyl) nb = std::max(nb, c.bank + 1);
        banks.resize(nb);

        cyls.resize(n);
        Rng coupling{0xC23D3871u};  // independent of the fuel and pipe variation
        for (int i = 0; i < n; ++i) {
            Cylinder& c = cyls[i];
            c.s = spec.cyl[i];
            rng.next();  // reserve the former trim draw so runner and header lengths stay identical
            c.bore.init(i);
            c.transmission = 1 + 0.045 * c.s.position;
            if (spec.diesel) c.headGain += 0.35 * coupling.bi();
            // A turbulent eddy takes finite time to cross the valve port.
            const double eddyHz = clampd(110 / spec.headerDia, 1000, 8000);
            c.jet.set(eddyHz); c.eddy.set(eddyHz * 0.12);
            c.eddyRate = 2 * PI * eddyHz * DT;
            const double phase = c.s.fireDeg == 0 ? 0 : cycle - c.s.fireDeg;
            const double a = spec.kind == Kind::TwoStroke ? phase : phase * norm;
            c.lastPh = a > (spec.kind == Kind::TwoStroke ? 180 : 360) ?
                       a - (spec.kind == Kind::TwoStroke ? 360 : 720) : a;
            c.V = volume(a); c.m = PATM * c.V / (RGAS * 400);
            const double Sr = 0.28 * pistonA * spec.breath;
            c.runner.init(spec.runnerLen * (1 + 0.008 * rng.bi()), Sr, cIn, rhoIn, 6500, 1.0, 0);   // no broadband loss: it would act as an air leak
            int h = c.s.header;
            if (h < 0) h = static_cast<int>(headers.size());
            if (h >= static_cast<int>(headers.size())) {
                headers.resize(h + 1);
                headers[h].bank = c.s.bank;
                headers[h].pipe.initHot(c.s.headerLen * (1 + 0.004 * rng.bi()), spec.headerDia, 14000, 0.985, spec.steep);
                banks[c.s.bank].heads.push_back(h);
            }
            c.header = h;
        }
        for (int b = 0; b < nb; ++b) {
            Bank& bk = banks[b];
            // Approximate the bending moment about each collector from
            // the unequal lengths. Matched headers cancel by construction.
            double mean = 0;
            for (int i : bk.heads) mean += headers[i].pipe.travel / SR;
            mean /= bk.heads.size();
            for (int i : bk.heads) {
                auto& h = headers[i];
                h.momentPerPa = (h.pipe.travel / SR - mean) * h.pipe.S;
            }
            auto path = spec.exhaust;
            bk.joints = fitSilencers(path);
            for (auto& j : bk.joints) if (j.share > 0) j.lining.tune(std::sqrt(GAM * RGAS * 720));
            for (auto& p : path) {
                bk.pipes.emplace_back();
                // small left/right length differences keep the two tips from sounding cloned
                bk.pipes.back().initHot(p.len * (1 + 0.035 * b / std::max(1, nb)), p.dia, p.lossHz, p.gain, spec.steep);
            }
            const double rTip = spec.exhaust.back().dia / 2;
            bk.tip.tune(rTip, std::sqrt(GAM * RGAS * bk.pipes.back().gasK), 0);
            bk.tip.endCorrection.a = bk.tip.targetA;
            bk.tip.aim(rTip);
            bk.n1.set(1600); bk.n2.set(260); bk.air.set(spec.airHz);
            // Keep jet noise independent of combustion variation and afterfire.
            bk.jetRng.s = 0xB5297A4Du + 0x68E31DA4u * unsigned(b);
            bk.collector.initJet(spec.headerDia, spec.exhaust.front().dia, bk.heads.size());
            if (spec.shellMm > 0) bk.shell = shellRadiator(spec.shellHz, spec.shellMm);
            else if (spec.shellHz > 0) bk.shell.bandpass(spec.shellHz, 4, SR);
            if (spec.tipHighpassHz > 0) bk.radiation.set(spec.tipHighpassHz);
            const double pan = nb == 1 ? 0 : (2.0 * b / (nb - 1) - 1) * 0.55;
            bk.panL = std::cos((pan + 1) * PI / 4); bk.panR = std::sin((pan + 1) * PI / 4);
        }

        duct.init(spec.ductLen, Athr * 1.7, cIn, rhoIn, 7000, 0.97, 0);
        ductTip.set(clampd(0.18 * cIn / std::sqrt(Athr * 1.7 / PI), 500, 6000));
        inNoise.set(3500);
        if (!spec.diesel) intakeJet.init(duct, ductTip);

        for (int i = 0; i < 3; ++i) res[i].bandpass(spec.block[i], i == 0 ? 2.2 : 3.0, SR);
        if (spec.bodyHz > 0) body.bandpass(spec.bodyHz, 2.5, SR);
        if (spec.caseHz > 0) {
            crankcase.bandpass(spec.caseHz, 12, SR);
            seat.bandpass(spec.block[0] * 0.72, 4, SR);
            cover.lowpass(spec.block[1], 0.7, SR);
        }
        if (spec.panelHz > 0) {
            splitBankCab = spec.diesel && nb == 2;
            if (splitBankCab) configureCab();
            panel.bandpass(spec.panelHz, splitBankCab ? 6 : spec.diesel ? 2.25 : 3, SR);
        }
        if (spec.diesel) {
            head.bandpass(spec.block[1], 2.8, SR);
            cover.lowpass(spec.block[2], 0.8, SR);
            // Larger bores radiate less high-frequency clatter at a given pressure.
            headLevel = std::min(1.0, 0.088 / bore);
        }
        mounts.bandpass(12, 0.72, SR);
        impact.bandpass(clampd(spec.block[0] * 0.42, 180, 620), 5, SR);
        rattle.bandpass(spec.block[0] * 0.8, 1.8, SR);
        tickLp.set(5500); knockHp.set(700); mechLp.set(9000);
        kOpen = lpCoef(25); kClose = lpCoef(spec.shiftTime < 0.1 ? 18 : 11);
        bovLp.set(5200); bovHp.set(900); propLp.set(700); propHp.set(60); whLp.set(9000);
        roadLp.set(260); windLp.set(900); windHp.set(250); scrubLp.set(2600);
        sway.set(2.5); soft.set(2600); wet.set(3500); cheeks.bandpass(250, 1.1, SR);
        sq1.bandpass(815, 14, SR); sq2.bandpass(1240, 11, SR);

        const double perCycle = spec.kind == Kind::TwoStroke ? 2 : 1;
        const double shown = spec.litres * (spec.kind == Kind::Rotary ? 2 : 1);
        // At commanded RPM there is no speed error to teach the governor its
        // idle setting. Seed it from the swept flow per unit throttle area
        // (m/s), with an empirical allowance for friction and propeller load.
        const double idleFlow = shown * 1e-3 * perCycle * spec.idle / 120;
        if (spec.diesel) {
            idleTrim = 0.15;
        } else {
            double bypass = 0.00084 * idleFlow / Athr * std::sqrt(10 * std::max(0.0, spec.friction) / spec.compression);
            if (spec.burnDilution > 0) {
                // Fitted to where the governor settles. The alternator (bar of
                // mean pressure) and a slow, diluted burn both need more air.
                const double load = spec.accessory / idleFlow * 1e-5;
                const double overlap = std::max(0.0, spec.evc - spec.ivo) / 40;
                bypass *= 1.03 + 0.28 * load + 0.35 * spec.burnDilution * overlap * overlap;
            }
            if (spec.propeller) bypass *= 1.2;
            if (spec.kind == Kind::TwoStroke) bypass *= 0.4;
            if (spec.kind == Kind::Rotary) bypass *= 1.6;
            idleTrim = clampd(bypass - 0.0004, 0.0005, 0.08);
        }
        nominalTorque = 95 * shown * perCycle;
        peakTorque = nominalTorque * (1 + 0.8 * spec.boostBar);
        exFlowRef = shown * 1e-3 * perCycle * 1.1 * spec.redline / 120 * 0.42;
        gTop = spec.redline * 2 * PI / 60 / (spec.vmax / 3.6);
    }

    // Run on a virtual dyno for a moment and set each microphone to the same level,
    // so exLevel / inLevel / mechLevel mean the same thing for every engine.
    void calibrateLevels() {
        Engine t(spec, false);
        t.ignition = true; t.holdRpm = true; t.gasTarget = t.pedal = 1; t.heat = 1; t.turbo = 1;
        t.omega = spec.redline * 0.7 * 2 * PI / 60;
        double e = 0, i = 0, m = 0; int k = 0;
        OnePole hL, hR, hI; hI.set(35);
        // A silenced exhaust carries most of its energy below 200 Hz, where the
        // ear is least sensitive. Weigh it accordingly, or the best mufflers
        // would come out quietest.
        hL.set(400); hR.set(400);
        const int warm = static_cast<int>(SR * 0.45), total = static_cast<int>(SR * 0.85);
        t.spec.exLevel = t.spec.inLevel = t.spec.mechLevel = 1; t.muteExtras = true;
        for (int s = 0; s < total; ++s) {
            double a, b, c, d; t.step(a, b, c, d);
            a = hL.hp(a); b = hR.hp(b); c = hI.hp(c);
            if (s > warm) { e += a * a + b * b; i += c * c; m += d * d; ++k; }
        }
        gEx = 0.785 / std::sqrt(e / k + 1e-12);   // same average loudness as an unweighted level
        gIn = 1 / std::sqrt(i / k + 1e-12);
        gMech = 1 / std::sqrt(m / k + 1e-12);
    }
    bool muteExtras = false;

    // ---- geometry ------------------------------------------------------------
    Curve displacement;
    inline static Curve cam;
    double volume(double deg) const {
        return displacement.at((deg >= 360 ? deg - 360 : deg) / 360);
    }
    double exactVolume(double deg) const {
        const double a = deg * PI / 180;
        if (spec.kind == Kind::Rotary) return Vc + Vd * 0.5 * (1 - std::cos(a));
        const double s = crankR * std::sin(a);
        return Vc + pistonA * (crankR + rodL - crankR * std::cos(a) - std::sqrt(rodL * rodL - s * s));
    }
    // Opening of a valve (smooth cam) or port (quick, square-ish) at an angle, 0..1.
    double opening(double ph, double open, double close) const {
        if (ph <= open || ph >= close) return 0;
        if (spec.kind == Kind::FourStroke) return cam.at((ph - open) / (close - open));
        double u = (ph - open) / (close - open);
        if (u <= 0 || u >= 1) return 0;
        double s = std::sin(PI * u);
        return std::sqrt(s);
    }

    // ---- the driver's feet ----------------------------------------------------------
    static double travel(double now, double to, double secondsUp, double secondsDown) {
        return now + clampd(to - now, -DT / secondsDown, DT / secondsUp);
    }
    void pedals() {
        pedal       = travel(pedal, gasTarget, spec.pedalTime, spec.pedalTime * 0.55);
        brake       = travel(brake, brakeTarget, 0.25, 0.12);
        clutchPedal = travel(clutchPedal, clutchTarget, 0.09, 0.11);
    }

    // ---- gearbox: what the driver's hand, foot and the gearbox do during a shift ----------
    void beginShift(int to) {
        shiftFrom = gear; shiftTo = to; shifting = true; swapped = false; shiftT = matchedT = 0;
        // The shaft is unloaded by the time the selector reaches the new gear.
        shiftLoad = clampd(std::fabs(shaftT) / peakTorque, 0, 1);
        shiftPedal = pedal;
        if (gear == 0) { bite = 0; locked = false; }
    }
    void swapGear() {
        gear = shiftTo; swapped = true; twist = 0;
        clunk = 6.0 + 5.0 * shiftLoad;                                         // dogs / synchros engaging
    }
    void finishShift() {
        shifting = false; autoWait = std::max(0.30, userHold); userHold = 0;
        if (queued) { const int q = queued; queued = 0; shift(q); }
    }
    void gearbox() {
        alpha += ((omega - lastOmega) / DT - alpha) * DT * 70; lastOmega = omega;          // crank acceleration
        want = pedal; cutSpark = false; shiftRetard = 0;
        double biteTo = 1, open = 0.045, close = 0.12;
        launchHold = spec.crackle >= 0.3 && !spec.diesel && ignition && gear == 1 && !shifting
                     && brake > 0.35 && pedal > 0.75 && vel < 0.7;

        if (shifting) {
            shiftT += DT;
            const double S = spec.shiftTime, idleW = spec.idle * 2 * PI / 60, redW = spec.redline * 2 * PI / 60;
            const double wt = std::max(wheel * ratio(shiftTo), idleW);                     // crank speed the new gear needs
            const bool up = shiftTo > shiftFrom && shiftFrom > 0;
            if (shiftTo == 0) {                                                            // out of gear
                biteTo = 0; open = 0.025;
                if (bite < 0.05 || gear == 0) { swapGear(); bite = 1; locked = false; finishShift(); }
            } else if (up && S < 0.1) {                                                    // sequential / dual clutch, foot stays down
                // Restore firing once, then advance the first few burns back to
                // normal timing. Shaft oscillations mustn't trigger a second cut.
                if (matchedT > 0 || (swapped && omega < wt * 1.05) || shiftT >= S * 1.2 + 0.15)
                    matchedT += DT;
                cutSpark = matchedT == 0;
                shiftRetard = 24 * (1 - smooth01(matchedT / (0.6 * S)));
                open = S * 0.3; close = S * 0.85;
                biteTo = swapped ? 1 : 0;
                if (!swapped && bite < 0.1 && shiftT > S * 0.5) { swapGear(); locked = true; }
                if (swapped && bite > 0.99 && matchedT >= 0.6 * S) finishShift();
            } else if (up) {
                // Unload the old gear before opening the clutch. A light foot
                // takes longer over the lever than a full-power shift.
                const double duration = S * (1 + 0.25 * (1 - shiftPedal));
                const double lift = std::min(0.22 * duration, 0.35 * spec.pedalTime);
                open = std::min(0.065, 0.30 * duration);
                biteTo = swapped || shiftT < lift * 0.7 ? 1 : 0;
                if (!swapped && bite < 0.05 && shiftT > duration * 0.75) {
                    swapGear(); locked = wt > idleW * 1.1;
                }
                // Spend longer on the friction point while the flywheel is
                // outrunning the new gear. The shaft spring takes up the rest.
                const double slipSpeed = smooth01((omega - wt) / (0.18 * redW));
                close = duration * (1.05 + 0.50 * slipSpeed);
                want = pedal * (swapped ? smooth01((bite - 0.23) / 0.77) : 1 - smooth01(shiftT / lift));
                if (swapped && bite > 0.99) finishShift();
            } else {                                                                       // down: blip the gas to match revs
                if (!swapped && bite < 0.05 && shiftT > S * 0.5) { swapGear(); locked = wt > idleW * 1.1; bite = 0; }
                const double ahead = omega + alpha * 0.050;                                 // where the revs are heading
                // A match before selection can be stale, especially under braking.
                // Once the clutch starts closing, let it absorb the residual error.
                if (shiftFrom == 0 || swapped) {
                    if (std::fabs(omega - wt) < 0.030 * redW) matchedT += DT;
                    else if (shiftFrom) matchedT = 0;
                }
                const bool ready = swapped && (bite > 0 || matchedT > 0.012 || shiftT > S + 0.50);
                biteTo = ready ? 1 : 0;
                close = shiftFrom ? 0.07 + 0.35 * S : 0.10;
                const double blip = clampd(9.0 * (wt * 1.01 - ahead) / redW + 0.05, 0, 0.95);
                want = ready ? std::max(pedal * smooth01((bite - 0.2) / 0.6), blip * (1 - bite) * 0.4)
                             : blip * smooth01(1 - bite);
                if (ready && bite > 0.99) finishShift();
            }
        } else if (automatic) automaticShifts();
        bite = travel(bite, biteTo, close, open);

        // Traction control: closes the throttle a little and drops the odd spark.
        if (tcOn && gear > 0 && !launchHold && pedal > 0.03) {
            const double over = slip - 0.17;                                            // aim for the peak of the tyre's grip
            tcHeld = clampd(tcHeld + over * DT * (over > 0 ? 9 : 14), 0, 0.8);
            tcCut = clampd(tcHeld + 0.6 * over, 0, 0.9) * (tcHeld > 0 ? 1 : 0);
        } else tcHeld = tcCut = 0;
        want *= 1 - 0.8 * tcCut;
    }
    void automaticShifts() {
        if (autoWait > 0) { autoWait -= DT; return; }
        const double red = spec.redline, r = rpm();
        if (!ignition || r < spec.idle * 0.7) return;
        if (gear == 0) { if (pedal > 0.03) shift(+1); return; }
        const double up = std::max(spec.idle * 1.8, red * (0.29 + 0.685 * pedal));
        const double down = red * std::max(0.17 + 0.55 * pedal, brake > 0.1 ? 0.32 + 0.34 * brake : 0.0);
        if (gear < spec.gears && locked && pedal > 0.02 && r > up && std::fabs(slip) < 0.25) shift(+1);
        else if (gear > 1 && gearRpm(gear - 1) < down) shift(-1);
    }

    // ---- idle control, limiter, turbo --------------------------------------------------
    void controls() {
        const double r = rpm(), red = spec.redline;
        thrLP += (want > thrLP ? kOpen : kClose) * (want - thrLP);

        // Idle governor: bleeds in just enough air (diesel: fuel) to keep the engine turning.
        const double err = clampd((spec.idle - r) / spec.idle, -1, 1);
        rateLP += ((r - lastRpm) / (DT * spec.idle) - rateLP) * DT * 12;    // idle speeds gained per second
        lastRpm = r;
        if (ignition && !holdRpm && r < spec.idle * 2.2 && thrLP < 0.03 && catchT <= 0 && !(gear > 0 && locked))
            idleTrim = clampd(idleTrim + clampd(err, -0.3, 0.4) * DT * (spec.diesel ? 0.35 : 0.014), 0.0005, spec.diesel ? 0.45 : 0.08);
        if (spec.diesel) {
            // Leave the pedal its full range even with idle fuel already flowing.
            const double idleFuel = clampd(idleTrim + 0.30 * err, 0, 0.5);
            thr = idleFuel + (1 - idleFuel) * clampd(thrLP, 0, 1);
            idleAir = 0;
        } else {
            thr = clampd(thrLP, 0, 1);
            idleAir = clampd(idleTrim + 0.012 * err - 0.002 * rateLP, 0, 0.12);
        }
        idleSpark = r < spec.idle * 1.5 && thr < 0.05 ? clampd(1 + 2.5 * err, 0.45, 1.25) : 1;
        if (!ignition) thr = idleAir = 0;

        // Rev limiter: cuts the spark until the revs have dropped a little. Holding the brake
        // and the gas in first gear uses it as launch control, at a lower speed.
        const double lim = launchHold ? spec.idle + 0.42 * (red - spec.idle) : red;
        if (limiting) { limitHold -= DT; if (limitHold <= 0 && r < lim * 0.978) limiting = false; }
        else if (r > lim && !holdRpm) { limiting = true; limitHold = 0.012; }

        // Overrun: most injected engines stop fuelling when you lift off, and ease it back in near idle.
        overrun = want < 0.02 && thrLP < 0.08 && !spec.diesel && r > spec.idle * (overrun ? 1.5 : 2.0);
        fuelCut = clampd(fuelCut + DT * (overrun ? 7.0 : (want > 0.02 ? -40.0 : -4.0)), 0, 1);
        if (catchT > 0) catchT -= DT;                                   // still cranking, not caught yet
        spark = ignition && !cutSpark && !limiting && catchT <= 0;

        if (starter > 0) { starter -= DT; if (r > spec.idle * 0.7) starter = 0; }
        else if (ignition && !holdRpm && r < spec.idle * 0.35) starter = 2.0;          // about to stall: crank it again

        // Forced induction
        if (spec.blown == Blown::Turbo) {
            double drive = clampd(exFlow / exFlowRef, 0, 1.6);
            double target = std::min(1.0, std::pow(drive, 0.8) * (0.25 + 0.75 * thr));
            double tau = (target > turbo ? 0.55 : 0.85) * spec.spool;
            turbo += (target - turbo) * DT / tau;
            boost = spec.boostBar * 1e5 * turbo * turbo;
            if (lastThr - thrLP > 0.35 && boost > 0.22e5 && bovT <= 0 && spec.bov != Valve::None) {
                bovT = spec.bov == Valve::BlowOff ? 0.55 : 0.95;
                bovAmp = clampd(boost / (spec.boostBar * 1e5), 0, 1); bovPhase = 0;
                if (spec.bov == Valve::BlowOff) turbo *= 0.8;
            }
            lastThr += (thrLP - lastThr) * DT * 9;
        } else if (spec.blown == Blown::Roots) {
            boost = spec.boostBar * 1e5 * smooth01(thr * 1.3) * clampd(r / red * 1.8, 0, 1);
        }
        double load = clampd(exFlow / exFlowRef, 0, 1);
        heat += (load - heat) * DT * 1.2;
    }
    bool spark = false;
    double kOpen = 0, kClose = 0;                                       // throttle plate speed

    // ---- combustion ------------------------------------------------------------
    // Called once per cycle: decides how much heat this charge will release and when.
    void armCombustion(Cylinder& c) {
        const double n = clampd(rpm() / spec.redline, 0, 1);
        const double fresh = clampd(c.mf / std::max(c.m, 1e-9), 0, 1), residual = 1 - fresh;
        const double fuelMix = 2.55e6;                                   // J per kg of mixture
        double eff = 1, late = 0;
        c.burning = false;

        if (spec.diesel) {
            c.injectionCount = 0;
            c.Q = c.xb = 0;
            if (!ignition || limiting || catchT > 0 || thr <= 0) return;
            double full = c.mf * 1.75e6;
            c.Q = full * std::min(1.0, thr) * (1 + spec.burnVar * c.bore.nextCharge()) * c.bore.trim;
            if (rpm() > spec.redline * 0.97) c.Q *= clampd((spec.redline * 1.03 - rpm()) / (spec.redline * 0.06), 0, 1);
            c.burnStart = -9 - 7 * n; c.burnDur = spec.burnDur;
            c.bore.varyTiming(spec.burnVar, c.burnStart, c.burnDur);
            c.burning = c.Q > 0;
            if (c.burning) scheduleInjection(c);
            c.mf *= 1 - 0.9 * clampd(c.Q / std::max(full, 1e-9), 0, 1);      // oxygen used up
            return;
        }
        // Exhaust gas left in the cylinder slows and sometimes kills the burn -> lumpy idle.
        double dil = clampd((residual - 0.16) / 0.40, 0, 1);
        // Combustion is steadier at full load than at idle.
        const double steady = 1 - 0.65 * clampd(pPlenum / PATM, 0, 1);
        eff = 1 - 0.45 * dil + (spec.burnVar * steady * 1.4 + 0.16 * dil) * c.bore.nextCharge();
        bool fire = spark && !(rng.uni() < (dil - 0.62) * 0.9) && !(rng.uni() < tcCut * 0.5);

        if (fire && fuelCut > 0) {
            // On the overrun a crackle tune fires a few cylinders very late, straight into the exhaust.
            if (rng.uni() < spec.crackle * 0.45 * fuelCut) { late = 48 + 25 * rng.uni(); eff *= 0.95; }
            else if (rng.uni() < fuelCut) { banks[c.s.bank].fuel += c.mf * spec.crackle * 0.6; return; }
        }
        if (!fire) {
            if (catchT <= 0) banks[c.s.bank].fuel += c.mf * (0.25 + spec.crackle);        // unburnt mixture leaves
            return;
        }
        c.Q = c.mf * fuelMix * clampd(eff, 0.1, 1.25) * c.bore.trim * idleSpark;
        double adv = 9 + 17 * n + 6 * (1 - clampd(pPlenum / PATM, 0, 1)) - 6 * dil;
        if (spec.boostBar > 0) adv -= 5 * boost / (spec.boostBar * 1e5);
        // Idle control advances the spark when the revs sag. On a slow burn
        // that recovers torque much sooner than letting in more air.
        if (spec.burnDilution > 0 && idleSpark > 1) adv += 80 * (idleSpark - 1);
        c.burnStart = -adv + late + shiftRetard;
        const double slow = spec.burnDilution > 0 ? flameSlowing(residual) : 1 + 0.55 * dil;
        c.burnDur = spec.burnDur * slow * (1 + 0.08 * steady * c.bore.cycleRng.gauss());
        c.bore.varyTiming(spec.burnVar * steady, c.burnStart, c.burnDur);
        c.burning = true; c.xb = 0;
        c.mf *= 0.02;                                                    // burnt: no longer fresh mixture
    }

    // Leftover exhaust gas slows the flame. Laminar flame speed falls with
    // 1 - 2.06 x^0.77 (Rhodes and Keck). burnDur describes a full charge with
    // 8% left over, and burnDilution sets how closely burn time follows.
    double flameSlowing(double residual) const {
        constexpr double reference = 0.7054;
        const double speed = clampd(1 - 2.06 * std::pow(residual, 0.77), 0.1, reference);
        // Weaker charges barely burn. Misfires are drawn separately.
        return std::min(4.0, std::pow(reference / speed, spec.burnDilution));
    }

    // Compare pressure rise over a mode's response time (1 / omega)
    // with the 25 kPa flame noise scale. dp is the rise in one sample.
    static double flameScatter(double dp, double hz) {
        return dp / (dp + 25000 * 2 * PI * hz * DT);
    }

    // Freeze the charge at arming. Pilot and late burns draw from the same
    // fuel budget as the main and follow this firing's actual crank timing.
    void scheduleInjection(Cylinder& c) {
        auto append = [&](double offset, double duration, double fraction, double rapid) {
            c.injections[c.injectionCount++] = {c.burnStart + offset, duration, fraction, rapid, 0};
        };
        double premixed = 0.34 - 0.20 * thr;
        if (spec.pilotShare > 0) {
            const double duration = std::min(spec.pilotSpacing, 0.12 * c.burnDur);
            const double first = spec.twinPilot ? 0.4 * spec.pilotShare : 0;
            if (first > 0) append(-2 * spec.pilotSpacing, duration, first, 1);
            append(-spec.pilotSpacing, duration, spec.pilotShare - first, 1);
            // Both pilots finish by the main start. Estimate their constant-
            // volume temperature rise in K. A hotter charge ignites sooner,
            // leaving less time to premix. The rest burns in the slow tail.
            const double warming = (GAM - 1) * c.Q * spec.pilotShare / (RGAS * c.m);
            premixed *= 1 - 0.4 * warming / (20 + warming);
        }
        append(0, c.burnDur, 1 - spec.pilotShare - spec.lateShare, premixed);
        if (spec.lateShare > 0) append(spec.lateDelay, 0.35 * c.burnDur, spec.lateShare, 0.08);
    }

    // One contribution to the leading edge of a combustion event.
    void addImpact(Cylinder& c, double pressure, double dp, double portion, double rapidShare) {
        double hit = c.transmission * pressure / (pressure + 1.5e6);
        if (spec.diesel) {
            hit *= 0.88;
            c.rattleEnv = std::max(c.rattleEnv, hit);
            // Premixed pressure sets the available energy. The actual
            // rate of heat release sets how much reaches the head.
            const double rapid = pressure * rapidShare;
            const double energy = rapid / (rapid + 0.46e6) * flameScatter(dp, spec.block[1]);
            // Overlapping bursts add energy, irrespective of firing order.
            const double gain = c.headGain * c.transmission;
            c.clatterEnv = std::sqrt(c.clatterEnv * c.clatterEnv + portion * gain * gain * energy);
        } else {
            const double firingHz = 6 * rpm() * cyls.size() / cycle;
            hit /= 1 + firingHz * firingHz / (85 * 85);
            // The rattle response is independent of the low body mode.
            const double hz = spec.rattleHz > 0 ? spec.rattleHz : spec.block[2];
            c.rattleEnv = std::max(c.rattleEnv, hit * flameScatter(dp, hz));
            // Slow pressure rises couple less strongly into the block.
            // Body and panel modes still receive the full impulse.
            // Scale the two response frequencies together on tuned blocks.
            const double lower = spec.block[0] * (hz / spec.block[2]);
            double reach = spec.kind == Kind::FourStroke ? flameScatter(dp, lower) : 1;
            // A smooth rise falls off twice as fast above its own rate.
            if (spec.burnDilution > 0) reach *= reach;
            blockStrike += hit * portion * reach;
        }
        strike += hit * portion;
    }

    // Integrate the leading edge even when a sample straddles a whole shot.
    void burnImpact(Cylinder& c, double heat, double dq, double before, double after, double rapid) {
        if (muteExtras || before >= 0.15 || after <= 0.05) return;
        const double pressure = (GAM - 1) * heat / c.V;
        const double dp = (GAM - 1) * dq / c.V;
        const double portion = smooth01((after - 0.05) * 10) - smooth01((before - 0.05) * 10);
        addImpact(c, pressure, dp, portion, rapid);
    }

    double dieselHeat(Cylinder& c, double ph) {
        if (ph <= c.injections[0].start) return 0;
        double released = 0;
        bool finished = true;
        for (int i = 0; i < c.injectionCount; ++i) {
            Injection& shot = c.injections[i];
            if (shot.burned < 1 && ph > shot.start) {
                const double u = (ph - shot.start) / shot.duration;
                double x = 1;
                if (u < 1) {
                    // Small pilot charges premix completely. The main and
                    // late charge also have a slower mixing-controlled tail.
                    if (shot.rapidShare == 1) x = smooth01(u);
                    else {
                        // Reach one continuously. An unscaled exponential
                        // dumps its last 1% into a single artificial click.
                        const double tail = (1 - std::exp(-4.6 * u)) / (1 - std::exp(-4.6));
                        x = shot.rapidShare * smooth01(u / 0.085) + (1 - shot.rapidShare) * tail;
                    }
                }
                x = clampd(x, shot.burned, 1);
                const double heat = c.Q * shot.fraction;
                if (x > shot.burned)
                    burnImpact(c, heat, heat * (x - shot.burned), shot.burned, x, shot.rapidShare);
                shot.burned = x;
            }
            released += shot.fraction * shot.burned;
            if (shot.burned < 1) finished = false;
        }
        c.burning = !finished;
        const double x = finished ? 1 : clampd(released, c.xb, 1);
        const double dq = c.Q * (x - c.xb);
        c.xb = x;
        return dq;
    }

    double burnHeat(Cylinder& c, double ph) {                            // ph: -360..360 around TDC
        if (!c.burning) return 0;
        if (spec.diesel) return dieselHeat(c, ph);
        if (ph < c.burnStart) return 0;
        double u = (ph - c.burnStart) / c.burnDur, x;
        if (u >= 1) { x = 1; c.burning = false; }
        else x = 1 - std::exp(-6 * u * u * u);
        double dq = c.Q * std::max(0.0, x - c.xb);
        burnImpact(c, c.Q, dq, c.xb, x, 0);
        c.xb = std::max(c.xb, x);
        return dq;
    }

    // Shared by all engine types: compression/expansion, heat release, wall losses, crank torque.
    void compress(Cylinder& c, double Vn, double ph, double dTheta, double under, double& torque, double& knock) {
        const double P0 = c.P, r = (Vn - c.V) / Vn;
        c.P *= 1 - GAM * r + 0.5 * GAM * (GAM - 1) * r * r;
        double dq = burnHeat(c, ph);
        c.rise = (GAM - 1) * dq / Vn;
        c.T = c.P * Vn / (c.m * RGAS);
        const double hA = 1500 * pistonA * (0.25 + c.P * 4e-7) * (0.4 + omega * 2.2e-3);
        dq -= hA * (c.T - 460) * DT * 2.2;
        c.P += (GAM - 1) * dq / Vn;
        if (c.P < 3000) c.P = 3000;
        if (dTheta > 1e-7) torque += (0.5 * (P0 + c.P) - under) * (Vn - c.V) / dTheta;
        knock += c.P - P0;
        c.V = Vn;
    }

    void exhaustFlow(Cylinder& c, double A) {
        Header& h = headers[c.header];
        if (A <= 1e-9) { c.Ux = 0; return; }
        double Up;
        const double Pp = PATM + 2 * h.pipe.outB + h.pipe.Z * (h.Ulast - c.Ux);
        const double md = valveFlow(c.P, c.T, c.V, Pp, h.pipe.gasK, h.pipe.Z, A, Up);
        if (md > 0) h.pipe.addHeat(md, c.T);
        moveMass(c, md, h.pipe.gasK, 0);
        // The jet through the valve gap is turbulent, about 9% RMS at the speed
        // of sound. Flow noise at a constriction grows with the cube of the
        // speed, so the share falls with its square. Eddies are smaller than
        // the pulse and leave the total volume to the cylinder.
        const double mach = std::min(1.0, std::fabs(Up) / (A * std::sqrt(GAM * RGAS * h.pipe.gasK)));
        double share = mach * mach;
        if (spec.burnDilution > 0) {
            // Slow outflow at idle still rustles. In a duct, jet noise grows with
            // the square of the speed and its pitch follows the speed. A lower
            // cutoff passes less of the noise, hence the root. The jet of a
            // returning flow forms inside the cylinder. Only part of its sound
            // comes back out through the gap.
            const double w = c.eddyRate * (0.05 + mach), gap = A / h.pipe.S;
            c.jet.a = w / (1 + w); c.eddy.a = 0.12 * w / (1 + 0.12 * w);
            share = std::sqrt(mach) * (md >= 0 ? 1 : 2 * std::sqrt(gap) / (1 + gap));
        }
        Up *= 1 + 0.4 * spec.exNoise * share * c.eddy.hp(c.jet.lp(rng.bi()));
        c.Ux = Up; h.U += Up;
        exFlow += std::max(0.0, md) * DT * 6;
    }

    // Move mass across a cylinder boundary (md > 0 leaves). fresh: share of incoming gas that can burn.
    void moveMass(Cylinder& c, double md, double Tin, double fresh) {
        const double dm = md * DT;
        if (dm >= 0) {
            double f = std::min(0.5, dm / c.m);
            c.P -= GAM * RGAS * c.T * dm / c.V;
            // Two-stroke ports aim the fresh charge away from the exhaust, so mostly burnt gas leaves first.
            const double lost = spec.kind == Kind::TwoStroke ? 0.3 : 1.0;
            c.m *= 1 - f; c.mf = std::min(c.mf * (1 - f * lost), c.m * 0.97);
        } else {
            c.P -= GAM * RGAS * Tin * dm / c.V;
            c.m -= dm; c.mf -= dm * fresh;
        }
        c.P = std::max(c.P, 3000.0);
        c.T = c.P * c.V / (c.m * RGAS);
    }

    // ---- four-stroke piston and rotary -------------------------------------------
    void stepFourStroke(Cylinder& c, double dTheta, double& torque, double& knock, double& runnerFlow) {
        double sh = thetaDeg - c.s.fireDeg;
        if (sh < 0) sh += cycle;
        const double a = sh * norm;                                      // 0..720, 0 = firing TDC
        const double ph = a > 360 ? a - 720 : a;
        if (c.lastPh < -75 && ph >= -75) armCombustion(c);
        valveTicks(c, a);
        c.lastPh = ph;
        profileMark(3);

        compress(c, volume(a), ph, dTheta, PATM, torque, knock);
        if (spec.caseHz > 0 && !muteExtras) {
            // Axial force transmitted by the rod, per unit piston area.
            // Recover crank angle from slider height to avoid another trig lookup.
            const double h = rodL + crankR - (c.V - Vc) / pistonA;
            const double cs = (h * h + crankR * crankR - rodL * rodL) / (2 * h * crankR);
            const double speed = dTheta * SR;
            const double acc = crankR * speed * speed * (cs + crankR / rodL * (2 * cs * cs - 1));
            // Piston, pin and reciprocating share of the rod, estimated kg/m².
            bearingLoad += (c.P - PATM - 45 * acc) * 1e-6;
        }
        profileMark(4);
        exhaustFlow(c, Aex * opening(a, spec.evo, spec.evc));
        profileMark(5);

        c.runner.arrive();
        double Up = 0;
        const double Aiv = Ain * opening(a, spec.ivo, spec.ivc);
        if (Aiv > 1e-9) {
            const double Pp = PATM + 2 * c.runner.outB;
            const double md = valveFlow(c.P, c.T, c.V, Pp, 315, c.runner.Z, Aiv, Up);
            intakeMass(c, md);
        }
        finishRunner(c, Up, runnerFlow);
        profileMark(6);
        profileMark(0); // empty interval for timer overhead
    }

    void intakeMass(Cylinder& c, double md) {
        if (md >= 0) { c.back += md * DT * (1 - c.mf / c.m); moveMass(c, md, 315, 1); }
        else {
            double burnt = std::min(c.back, -md * DT);                    // re-breathes its own exhaust first
            c.back -= burnt;
            moveMass(c, md, 315 + 250 * burnt / std::max(1e-12, -md * DT), 1 - burnt / std::max(1e-12, -md * DT));
        }
    }
    void finishRunner(Cylinder& c, double Up, double& runnerFlow) {
        const double plen = pPlenum - PATM;
        const double inF = c.runner.outB + c.runner.Z * Up;
        const double inB = plen - c.runner.outF;
        runnerFlow += (c.runner.outF - inB) * c.runner.Y;
        c.runner.send(inF, inB);
    }

    // ---- two-stroke: ports plus crankcase pumping ----------------------------------
    void stepTwoStroke(Cylinder& c, double dTheta, double& torque, double& knock, double& runnerFlow) {
        double a = thetaDeg - c.s.fireDeg;
        if (a < 0) a += 360;
        const double ph = a > 180 ? a - 360 : a;
        if (c.lastPh < -75 && ph >= -75) armCombustion(c);
        c.lastPh = ph;
        profileMark(3);

        const double Vn = volume(a);
        const double Vcc = 2.5 * Vd - (Vn - Vc), VccOld = 2.5 * Vd - (c.V - Vc);
        c.Pcc *= std::pow(VccOld / Vcc, 1.35);
        compress(c, Vn, ph, dTheta, c.Pcc, torque, knock);
        profileMark(4);
        exhaustFlow(c, Aex * 2.3 * opening(a, spec.evo, 360 - spec.evo));
        profileMark(5);

        // transfer ports: crankcase -> cylinder
        const double At = Ain * 1.9 * opening(a, spec.ivo, 360 - spec.ivo);
        if (At > 1e-9) {
            double U;
            const double md = valveFlow(c.P, c.T, c.V, c.Pcc, 330, GAM * c.Pcc * DT / Vcc, At, U);
            intakeMass(c, md);
            c.Pcc += GAM * RGAS * 330 * md * DT / Vcc;
        }
        // reed valve: intake -> crankcase, one way only
        c.runner.arrive();
        double Up = 0;
        const double Pp = PATM + 2 * c.runner.outB;
        if (Pp > c.Pcc) {
            const double md = valveFlow(c.Pcc, 330, Vcc, Pp, 305, c.runner.Z, Ain * 1.1, Up);
            c.Pcc -= GAM * RGAS * 305 * md * DT / Vcc;
        }
        finishRunner(c, Up, runnerFlow);
        profileMark(6);
        profileMark(0); // empty interval for timer overhead
    }

    // ---- intake manifold, throttle and air inlet -------------------------------------
    void stepIntake(double runnerFlow, double& in) {
        duct.arrive();
        // The duct's engine end is at the throttle, its far end is the open inlet.
        const double open = spec.diesel ? 1.0 : std::min(1.0, 0.0004 + idleAir + std::pow(thr, 1.7));
        double Ud = 0;
        const double Pd = PATM + boost + 2 * duct.outB;
        // The pressure drop across the throttle plate drives its jet, and with it the hiss. Wide
        // open there is hardly any. A 47% drop is sonic. inLevel was tuned with a full jet.
        const double jet = muteExtras ? 1 : std::min(1.0, std::fabs(Pd - pPlenum) / (0.47 * std::max(Pd, pPlenum)));
        const double md = valveFlow(pPlenum, 320, Vpl, Pd, 310, duct.Z, Athr * open, Ud);
        const double Pup = md >= 0 ? pPlenum : Pd;
        pPlenum += 1.4 * DT / Vpl * (runnerFlow * pPlenum - md / std::max(1e-3, Pup) * RGAS * 312 * Pup);
        if (omega < 5) pPlenum += (PATM - pPlenum) * DT * 3;
        pPlenum = clampd(pPlenum, 0.12 * PATM, 6 * PATM);
        throttleFlow += stepCoef(0.02) * (-md - throttleFlow);

        const double hiss = inNoise.lp(rng.bi()) * std::fabs(Ud) * duct.Z * 0.05 * jet;
        const double back = -ductTip.lp(duct.outF) * 0.96;
        // Diesels have no throttle plate. Keep the original full-jet
        // reference for the per-mic gain calibration.
        const double upstream = spec.diesel || muteExtras ? hiss : intakeJet.radiate(duct, Athr * open, hiss);
        in = duct.outF + back + upstream;
        duct.send(duct.outB + duct.Z * Ud, back);
    }

    // ---- exhaust system ----------------------------------------------------------------
    void stepExhaust(double& exL, double& exR) {
        exL = exR = 0;
        exFlow -= exFlow * DT * 6;
        for (auto& b : banks) {                                            // headers meet at the collector
            Pipe& p0 = b.pipes[0];
            double num = p0.Y * p0.outB, den = p0.Y;
            for (int h : b.heads) { num += headers[h].pipe.Y * headers[h].pipe.outF; den += headers[h].pipe.Y; }
            b.pj = (2 * num + afterfire(b)) / den;
            b.pj = b.collector.scatter(b.pj, b.pj - 2 * p0.outB, spec.exNoise, b.jetRng, 1 / den);
            b.shellPressure = 0;
        }
        const size_t np = banks[0].pipes.size();
        for (auto& b : banks) for (int h : b.heads) {
            Header& H = headers[h];
            H.pipe.sendHot(H.pipe.outB + H.pipe.Z * H.U, b.pj - H.pipe.outF);
            H.Ulast = H.U;
        }
        for (auto& b : banks) b.fIn = b.pj - b.pipes[0].outB;

        for (size_t k = 0; k < np; ++k) {
            if (k + 1 < np) {
                double avg = 0;
                for (auto& b : banks) {
                    Pipe &p = b.pipes[k], &q = b.pipes[k + 1];
                    const double impedance = 1 / (p.Y + q.Y);
                    b.pj = 2 * (p.Y * p.outF + q.Y * q.outB) * impedance;
                    // Pressure difference of the waves on the narrower side
                    // gives the throat velocity scaled by its gas impedance.
                    const double flow = p.S < q.S ? 2 * p.outF - b.pj : b.pj - 2 * q.outB;
                    b.pj = b.joints[k].scatter(b.pj, flow, spec.exNoise, b.jetRng, impedance);
                    avg += b.pj;
                }
                avg /= static_cast<double>(banks.size());
                const double mix = static_cast<int>(k) == spec.crossAfter ? spec.crossMix : 0;
                for (auto& b : banks) {
                    Pipe &p = b.pipes[k], &q = b.pipes[k + 1];
                    const double pj = b.pj + mix * (avg - b.pj);
                    // The gas in the lining loads the casing even after the
                    // incident pulse has left the main pipe.
                    if (spec.shellHz > 0) {
                        const auto& joint = b.joints[k];
                        b.shellPressure += joint.lining.pressure * (spec.shellMm > 0 ? joint.shellArea : joint.share);
                    }
                    const double nextIn = pj - q.outB;
                    p.sendHot(b.fIn, pj - p.outF);
                    b.fIn = nextIn;
                }
            } else {
                for (auto& b : banks) {                                    // the tailpipe tip
                    Pipe& p = b.pipes[k];
                    const double back = b.tip.reflect(p.outF);
                    double rad = b.tip.radiate((p.outF - back) * p.Y);
                    const double flow = std::fabs(p.outF - back);
                    double nz = b.n1.lp(rng.bi()); nz -= b.n2.lp(nz);
                    // Turbulence follows the square of the flow, so it bursts with each pulse.
                    rad += nz * flow * std::min(1.0, flow / PATM) * 0.022 * spec.exNoise;
                    p.sendHot(b.fIn, back);
                    rad = b.air.lp(rad);
                    // Low-frequency rolloff belongs to the open end only.
                    // The legacy casing model uses a reversed velocity signal.
                    if (spec.tipHighpassHz > 0) rad = b.radiation.hp(rad);
                    if (spec.shellHz > 0)
                        rad += (spec.shellMm > 0 ? 1 : -0.12) * b.shell.run(b.shellPressure);
                    exL += rad * b.panL; exR += rad * b.panR;
                }
            }
        }
    }

    // Unburnt mixture lighting up in the hot exhaust: the pops and bangs.
    double afterfire(Bank& b) {
        b.fuel -= b.fuel * DT * 1.6;
        if (b.popEnv < 0.02) {
            const double unit = Vd * 1.2;
            const double f = b.fuel / unit;
            if (f > 0.15 && heat > 0.12 && rng.uni() < DT * std::min(f, 6.0) * 7.0 * (0.15 + spec.crackle)) {
                b.popAmp = std::min(f, 4.0) * (0.25 + rng.uni()) * unit * 55000;
                b.popEnv = b.popTail = 1; b.popRise = 0; b.popTau = 0.0010 + 0.0022 * rng.uni();
                b.fuel *= 0.35;
            }
        }
        if (b.popTail <= 1e-4) return 0;
        b.popEnv  -= b.popEnv * DT / b.popTau;
        b.popTail -= b.popTail * DT / (b.popTau * 4);
        b.popRise += (1 - b.popRise) * DT / 0.00012;
        // The burning pocket swells, then shrinks again as it cools: a crack, not a thud.
        // Limited so it never exceeds a strong blowdown pulse.
        const double swell = (b.popEnv - 0.25 * b.popTail) * b.popRise;
        return clampd(b.popAmp * 1.25 * swell, -0.25, 0.60) * (1 + 0.5 * rng.bi());
    }

    // ---- a loose flap ---------------------------------------------------------------------
    // Gas pressure pushes the flap open, the pressure drops, the flap slaps shut, and again.
    // Nothing times it: the pitch comes from its tension, which is never steady.
    double flapSound() {
        const double n = clampd(rpm() / spec.redline, 0, 1);
        tank += DT * (thr > 0.05 ? (0.25 - tank) / 3.0 : (1 - tank) / 1.2);               // a long one runs out of pressure
        if (leak > 0) leak -= DT; else if (thr < 0.05 && rng.uni() < DT * 0.35) leak = 0.05 + 0.15 * rng.uni();
        const double to = std::sqrt(thr) * (1.3 + 1.7 * tank) * (spark ? 1 : 0.3) + (leak > 0 ? 1.25 : 0);
        push += (to - push) * DT / (to > push ? 0.02 : 0.25);

        const double tune = (50 + 45 * n) * (0.45 + 0.35 * std::min(push, 3.0)) * std::exp(30 * sway.lp(rng.bi()));      // Hz
        const double w = 2 * PI * tune, open = 0.1 * std::tanh(25 * std::max(0.0, flapX)), flow = open * std::sqrt(gut);
        gut = std::max(0.0, gut + DT * (90 * (push - gut) - 3500 * flow));
        const bool shut = flapX < 0;
        flapV += DT * (w * w * (gut - grip - flapX * (shut ? 4 : 1)) - w * (shut ? 1.6 : 0.25) * flapV);
        flapX += DT * flapV;
        if (!shut && flapX < 0) grip = 1 + 0.22 * rng.uni() * (rng.uni() < 0.12 * (1.6 - tank) ? 2 : 1);                  // sticks a little differently each time

        const double jet = flow * (1 + 0.10 * wet.lp(rng.bi()));                           // the air is turbulent
        const double y = soft.lp((jet - flowWas) * SR / 2000); flowWas = jet;
        return y + 0.7 * cheeks.run(y);
    }

    // ---- crankshaft, clutch, gearbox, car -----------------------------------------------
    mutable int lastGear = 0;
    mutable double lastRatio = 0;
    double ratio(int g) const {
        if (g != lastGear) {
            lastRatio = computeRatio(g);
            lastGear = g;
        }
        return lastRatio;
    }
    double computeRatio(int g) const {
        if (g <= 0) return 0;
        if (spec.gears == 1) return gTop;
        double u = static_cast<double>(spec.gears - g) / (spec.gears - 1);
        return gTop * std::pow(spec.spread, std::pow(u, 1.12));
    }
    void stepCrank(double gasTorque) {
        const double n = omega * 60 / (2 * PI) / spec.redline;
        const double vol = spec.litres * 1e-3 * (spec.kind == Kind::Rotary ? 2 : 1);
        const double fmep = (0.55 + 0.45 * n + 0.75 * n * n) * 1e5 * spec.friction;
        const double strokes = spec.kind == Kind::TwoStroke ? 2 * PI : 4 * PI;
        double T = gasTorque;
        double drag = fmep * vol / strokes;
        if (spec.blown == Blown::Roots) drag += 0.10 * boost * vol / strokes * 4;
        // The alternator takes nearly constant power, so its torque grows as
        // the crank slows. On a small bike it is most of the idle load.
        drag += spec.accessory / std::max(omega, 60.0);
        T -= omega > 0.5 ? drag : drag * omega * 2;

        if (starter > 0) {
            const double cranking = 27.0;                                   // rad/s, about 260 rpm
            T += std::max(0.0, cranking * 1.25 - omega) * peakTorque * 0.09;
        }
        torqueLP += (T - torqueLP) * DT * 14;
        showT += (T - showT) * DT * 5;

        double load = 0;
        if (spec.propeller) {
            const double wr = spec.redline * 0.97 * 2 * PI / 60;
            load = peakTorque * 0.92 * (omega / wr) * (omega / wr);
        } else {
            load = clutchTorque();
            stepCar(load * ratio(gear) * 0.94);
        }
        // The block reacts to the same cyclic torque as the flywheel. A
        // damped mount converts torque to rocking velocity, rejecting DC.
        rocking = mounts.run((T - torqueLP) / nominalTorque);
        if (holdRpm) ripple.advance(T - torqueLP, spec.inertia, omega);
        else omega = std::max(0.0, omega + (T - load) / spec.inertia * DT);
    }

    // The clutch is a friction plate in series with a springy driveline. It locks once both
    // sides turn together, and slips when asked for more torque than it is clamped for.
    double clutchTorque() {
        if (gear == 0) { twist = shaftT = 0; locked = false; return 0; }
        const double idleW = spec.idle * 2 * PI / 60, redW = spec.redline * 2 * PI / 60;
        const double wg = wheel * ratio(gear), d = omega - wg;
        double engage = bite * (1 - smooth01(clutchPedal * 1.15));
        if (locked && !shifting && (wg < idleW * 0.90 || (pedal < 0.03 && wg < idleW * 1.12))) locked = false;
        if (!locked) {                                                    // pulling away: hold the revs up and let it slip
            const double lift = std::pow(pedal, 1.3);
            const double bitePoint = idleW * 1.42 * (1 - lift) + (idleW + 0.34 * (redW - idleW)) * lift;
            engage *= launchHold ? 0 : smooth01((omega - 0.82 * bitePoint) / (0.55 * bitePoint));
            if (std::fabs(d) < 0.012 * redW && wg > idleW * 1.15 && bite > 0.9 && clutchPedal < 0.1) locked = true;
        }
        const double cap = peakTorque * 2.3 * engage * std::sqrt(engage);
        if (cap < 1e-6) { twist = shaftT = 0; return 0; }
        const double wn = 2 * PI * (3.6 + 0.9 * gear), K = spec.inertia * wn * wn, C = 2 * 0.24 * spec.inertia * wn;
        twist += d * DT;
        double Ts = K * twist + C * d;
        if (std::fabs(Ts) > cap) { Ts = Ts > 0 ? cap : -cap; twist = (Ts - C * d) / K; }
        shaftT = Ts;
        return Ts;
    }

    // Driven wheels and car are separate, joined by tyre grip, so the wheels can spin or lock.
    void stepCar(double drive) {
        const double m = spec.mass, mw = m * 0.05;
        slip = (wheel - vel) / std::max(1.5, std::max(wheel, vel));
        tyreF = m * 9.81 * spec.grip * std::sin(1.5 * std::atan(8.5 * slip));
        const double stop = brake * std::min(9.0, spec.grip * 10.5) * m;
        const double top = spec.vmax / 3.6, dragK = peakTorque * 0.85 * gTop / (top * top);
        const double before = vel;
        wheel += DT / mw * (drive - tyreF - 0.35 * stop * clampd(wheel * 8, 0, 1));
        vel   += DT / m * (tyreF - 0.65 * stop * clampd(vel * 8, 0, 1) - 0.12 * m * clampd(vel * 4, 0, 1) - dragK * vel * vel);
        if (wheel < 0) wheel = 0;
        if (vel < 0) vel = 0;
        accel += ((vel - before) / DT - accel) * DT * 12;                  // smoothed for the g-meter
    }

    // ---- valve train, block, starter, gears -----------------------------------------------
    void valveTicks(Cylinder& c, double a) {
        const double prev = c.lastPh < 0 ? c.lastPh + 720 : c.lastPh;
        if (spec.kind != Kind::FourStroke) return;
        const double n = 0.25 + rpm() / spec.redline;
        if (prev < spec.ivc && a >= spec.ivc) tick += n * n * (0.7 + 0.5 * rng.uni());
        if (prev < spec.evc && a >= spec.evc && prev > 90) tick += n * n * (0.5 + 0.5 * rng.uni());
    }
    void stepMechanical(double knock, double& mech) {
        double k = knockHp.hp(knock) * 2.2e-4;
        double thump = 0, panelSound = 0;
        if (spec.bodyHz > 0) {
            // Feed the leading edge of each pressure impulse into a slower
            // structural mode. Limit the drive before calibration so sharp
            // full-load diesel spikes don't drown out the idle pulses.
            k /= 1 + std::fabs(k);
            double moment = 0;
            for (const auto& h : headers)
                moment += h.momentPerPa * (2 * h.pipe.outB + h.pipe.Z * h.U);
            const double pressure = std::max(0.0, k);
            const double drive = spec.diesel ? 3 * (pressure - 1.8 * strike) : -5 * (pressure + strike);
            double bend = 0;
            if (splitBankCab) {
                double pitch = 0;
                for (const auto& c : cyls) {
                    pitch += c.pitch * c.P;
                    bend += c.bend * c.P;
                }
                // Mean modal pressure in MPa. Equal pressure cancels.
                const double load = muteExtras ? 0 : 1e-6 / cyls.size();
                panelSound = panel.run(1.5 * load * pitch);
                bend *= 3 * load;
            } else if (spec.panelHz > 0) {
                panelSound = (spec.diesel ? 8 : -10) * panel.run(strike);
            }
            thump = body.run(drive + bend - (muteExtras ? 0 : 15 * moment / peakTorque));
            if (splitBankCab && !muteExtras) {
                // Bound sustained cab motion near resonance. Average over
                // several firing pulses so individual peaks keep their shape.
                cabPower += DT * 12 * (thump * thump + panelSound * panelSound - cabPower);
                const double coupling = 1.15 / std::sqrt(1 + 8 * cabPower);
                thump *= coupling;
                panelSound *= coupling;
            }
        }
        clunk -= clunk * DT * 420;
        const double noise = rng.bi();
        // Local fluctuations in the flame load the high block modes for
        // the duration of combustion. A cut cylinder contributes nothing.
        const double charge = clampd(pPlenum / PATM, 0, 1);
        double flame = 0, rise = 0, scatter = 0, peak = 0, power = 0, clatter = 0;
        if (!muteExtras) {
            for (auto& c : cyls) {
                const double local = c.bore.noiseRng.bi();
                flame += local * c.rise * c.transmission;
                rise += c.rise;
                scatter += local * c.rattleEnv;
                power += c.rattleEnv * c.rattleEnv;
                peak = std::max(peak, c.rattleEnv);
                c.rattleEnv -= c.rattleEnv * DT * (spec.diesel ? 15 : 34);
                if (spec.diesel) {
                    clatter += local * c.clatterEnv;
                    c.clatterEnv -= c.clatterEnv * DT * 105;
                }
            }
            // Independent tails add in power. Limit the diffuse block to
            // the strongest bore, allowing up to 1.5 dB of overlap on gas.
            // Diesels already sum the overlapping head bursts separately.
            const double limit = peak * (spec.diesel ? 1 : 1.19);
            scatter *= std::min(1.0, limit / std::sqrt(power + 1e-30));
        }
        const double roughness = 2 * charge * flame / (25000 + rise);
        const double ex = k + roughness + tickLp.lp(tick * (0.6 + noise)) * 2.0 + clunk * (0.7 + 0.6 * rng.bi());
        tick -= tick * DT * 2600;
        double y = res[0].run(ex) * (spec.diesel && !muteExtras ? 0.65 : 1.2) + res[1].run(ex) + res[2].run(ex) * 0.8;
        bodySound = (thump + (splitBankCab ? panelSound : 0)) * gMech * spec.mechLevel;
        mech = (mechLp.lp(y) + (thump + panelSound)) * gMech * spec.mechLevel;
        if (muteExtras) return;
        // A short impact followed by a diffuse mechanical decay. Keep the
        // pressure-scaled component independent of the full-load mic calibration.
        double pulse = impact.run(spec.diesel ? 0.35 * strike + scatter : blockStrike + 1.2 * scatter)
                     + (spec.diesel ? 0.4 : 0.5) * rattle.run(scatter);
        if (spec.diesel) {
            // A short, bright burst over the longer diffuse block vibration.
            // Both decay on missed burns, with no continuous noise source.
            pulse += cover.run(head.run(headLevel * (0.60 * clatter + 0.18 * scatter)));
        }
        strike -= strike * DT * 1800;
        blockStrike -= blockStrike * DT * 1800;
        if (spec.caseHz > 0) {
            // Separate the slow flexing of the bearing supports from the
            // shorter vibration of the exposed head after valve seating.
            const double flex = crankcase.run(bearingLoad / cyls.size());
            bearingLoad = 0;
            // Limit sustained resonance as the firing orders sweep past the mode.
            casePower += DT * 40 * (flex * flex - casePower);
            seatEnv = std::max(seatEnv, tick / (1 + 3 * tick));
            const double chatter = seat.run(seatEnv * noise);
            seatEnv -= seatEnv * DT * 44;
            mech += 9 * flex / std::sqrt(1 + 600 * casePower) * spec.mechLevel;
            // Both closing valves and flame scatter excite the same metal
            // cover. Its finite bandwidth limits the broadband vibration.
            pulse = cover.run(pulse + 1.55 * chatter);
        }
        mech += pulse * (spec.diesel ? 26 : 13) * spec.mechLevel;
        // Rubber stiffens under sustained torque. Scale the transmitted
        // vibration with the slowly varying preload, not pedal position.
        const double preload = clampd(showT / peakTorque, 0, 1);
        mountSound = rocking * (1.15 * charge * charge + 3.1 * preload) * spec.mechLevel;
        mech += mountSound;

        if (starter > 0 && !spec.flap) {                                    // starter motor pinion whine
            phStart += omega * 11.5 * DT; if (phStart > 2 * PI) phStart -= 2 * PI;
            const double s = std::sin(phStart * 1.0) + 0.6 * std::sin(phStart * 2 + 0.4) + 0.35 * std::sin(phStart * 5) + 0.25 * rng.bi();
            mech += s * 0.05 * clampd(omega / 20, 0, 1);
        }
        if (spec.gearWhine > 0 && gear > 0 && !spec.propeller) {            // straight-cut gears
            phGear += wheel * gTop * (1.6 + 0.12 * gear) * 7.0 * DT;
            if (phGear > 2 * PI) phGear -= 2 * PI * std::floor(phGear / (2 * PI));
            const double l = 0.3 + clampd(std::fabs(shaftT) / peakTorque, 0, 1);
            mech += (std::sin(phGear) + 0.4 * std::sin(2 * phGear)) * spec.gearWhine * l * 0.05 * clampd(vel / 25, 0, 1);
        }
    }
    double roadSound() {
        if (muteExtras || spec.propeller) return 0;
        const double n = rng.bi(), sp = vel / 40;
        double y = roadLp.lp(n) * 3.0 * std::min(1.5, sp) + windHp.hp(windLp.lp(n)) * 0.95 * sp * sp;
        // Tyres past their grip: scrub plus a wavering squeal.
        const double over = clampd((std::fabs(slip) - 0.16) * 4, 0, 1) * clampd(std::fabs(wheel - vel) / 2.0, 0, 1);
        sqEnv += (over - sqEnv) * DT * (over > sqEnv ? 25 : 12);
        if (sqEnv > 0.002) y += sqEnv * ((sq1.run(n) * 17.0 + sq2.run(n) * 9.0) * spec.squeal + scrubLp.lp(n) * 1.3);
        return y;
    }

    // ---- turbo, blow-off valve, supercharger, propeller ----------------------------------------
    double blowerSound() {
        if (muteExtras || spec.blown == Blown::None) return 0;
        wob += stepCoef(0.0006) * (rng.bi() - wob);
        double y = 0;
        if (spec.blown == Blown::Turbo) {
            const double rps = (250 + 2150 * turbo) / std::sqrt(spec.spool);      // turbo shaft speed
            phTurbo += rps * (1 + 0.05 * wob) * DT; phTurbo -= std::floor(phTurbo);
            const double lvl = std::pow(turbo, 1.6) * (0.35 + 0.65 * thr);
            y += (std::sin(2 * PI * phTurbo) * 0.55 + 0.30 * std::sin(4 * PI * phTurbo)) * lvl * 0.075 * spec.whistle;
            y += whLp.lp(rng.bi()) * lvl * turbo * 0.045 * spec.whistle;            // compressor rush
            if (bovT > 0) {
                bovT -= DT;
                double nz = bovLp.lp(rng.bi()); nz = bovHp.hp(nz);
                if (spec.bov == Valve::BlowOff) {
                    const double t = 0.55 - bovT;
                    y += nz * bovAmp * std::exp(-t * 8.5) * (1 - std::exp(-t * 220)) * 0.95;
                } else {                                                            // compressor surge: "stu-tu-tu"
                    const double t = 0.95 - bovT;
                    bovPhase += (27 - 15 * t) * DT; bovPhase -= std::floor(bovPhase);
                    const double chop = std::exp(-bovPhase * 5.5) * (1 - std::exp(-bovPhase * 60));
                    y += nz * bovAmp * chop * std::exp(-t * 2.6) * 1.5;
                    y += std::sin(2 * PI * phTurbo * 0.5) * chop * bovAmp * std::exp(-t * 3) * 0.10;
                }
            }
        } else {
            // Meshing rotors: pitch locked to the crank, loudness follows boost.
            phBlower += omega / (2 * PI) * 2.15 * 6 * (1 + 0.004 * wob) * DT; phBlower -= std::floor(phBlower);
            const double p = 2 * PI * phBlower;
            const double lvl = (0.10 + 0.9 * boost / (spec.boostBar * 1e5)) * clampd(rpm() / spec.redline * 1.5, 0, 1);
            y += (std::sin(p) + 0.55 * std::sin(2 * p + 0.7) + 0.32 * std::sin(3 * p + 1.9) + 0.15 * std::sin(4 * p)) * lvl * 0.13 * spec.whistle;
        }
        return y;
    }
    double propSound() {
        if (muteExtras) return 0;
        const double n = rpm() / spec.redline;
        phProp += omega / (2 * PI) * spec.propGear * spec.propBlades * DT;
        if (phProp >= 1) { phProp -= std::floor(phProp); wob = 0.18 * rng.bi(); }
        const double w = 0.11 - 0.05 * clampd(n, 0, 1);                              // sharper near sonic tips
        const double x = (phProp - 0.5) / w, bump = -x * std::exp(-0.5 * x * x);
        const double swish = propHp.hp(propLp.lp(rng.bi())) * (0.35 + 1.4 * std::exp(-0.5 * x * x));
        return (bump * (1 + wob) + swish * 1.6) * std::pow(clampd(n, 0, 1.1), 2.1) * spec.propLevel * 1.3;
    }
};
