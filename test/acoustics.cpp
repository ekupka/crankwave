// SPDX-License-Identifier: MIT
// Optional native checks: zig c++ -std=c++17 -O2 test/acoustics.cpp -o build/acoustics.exe
#ifdef NDEBUG
#undef NDEBUG
#endif
#include "../cpp/physics/simulation.h"
#include <cassert>
#include <cstdio>

// Level of a tone at a joint in a uniform pipe, relative to an open passage.
static double response(ExhaustJunction j, double bore, double hz, double c = 550) {
    if (j.share > 0) j.lining.tune(c);
    const double z = GAM * PATM / (c * PI / 2 * bore * bore);
    Rng rng;
    double energy = 0;
    for (int i = 0; i < 2 * RATE; ++i) {
        const double x = std::sin(2 * PI * hz * i / SR);
        const double y = j.scatter(x, 0, 0, rng, z);
        if (i >= RATE) energy += y * y;
    }
    return std::sqrt(2 * energy / SR);
}

static std::vector<ExhaustJunction> fitted(const std::vector<PipeSpec>& sections) {
    auto path = sections;
    auto joints = fitSilencers(path);
    double volume = 0;
    for (const auto& j : joints) if (j.share > 0) volume += j.lining.compliance * GAM * PATM;
    for (size_t k = 0; k < path.size(); ++k) {
        assert(path[k].len == sections[k].len);
        volume += PI / 4 * path[k].len * (path[k].dia * path[k].dia - sections[k].dia * sections[k].dia);
    }
    assert(std::fabs(volume) < 1e-12);         // the tube and its lining share the casing
    return joints;
}

static void checkJunctions() {
    const PipeSpec pipe{0.5, 0.05, 8000, 0.97};
    const PipeSpec body{0.36, 0.15, 2100, 0.90};
    const PipeSpec half{0.18, 0.15, 2100, 0.90};
    const PipeSpec empty{0.36, 0.15, 2100, 1};
    const PipeSpec wider{0.36, 0.06, 2100, 0.90};
    const auto muffler = fitted({pipe, body, pipe});
    const auto split = fitted({pipe, half, half, pipe});
    const double area = PI * body.dia * body.len;
    assert(std::fabs(muffler[0].shellArea + muffler[1].shellArea - area) < 1e-12);
    assert(std::fabs(split[0].shellArea + split[2].shellArea - area) < 1e-12);

    auto thin = shellRadiator(180, 1), thick = shellRadiator(180, 2);
    double peak = 0;
    for (int i = 0; i < RATE; ++i) {
        const double force = i < RATE / 2 ? area * std::sin(2 * PI * 180 * i / SR) : area;
        const double y = thin.run(force);
        assert(std::fabs(y - 2 * thick.run(force)) < 1e-9);
        peak = std::max(peak, std::fabs(y));
    }
    assert(peak > 0.5 && std::fabs(thin.run(area)) < 1e-8);

    // The lining passes the bass and absorbs the treble. Half sits at each end.
    const auto end = [&](double hz) { return response(muffler[0], pipe.dia, hz); };
    assert(end(5) > 0.99);
    assert(end(50) > 0.8);
    assert(end(1000) < 0.55);
    assert(end(8000) < 0.55);
    for (int hz = 20; hz < RATE / 2; hz *= 2) {
        assert(end(hz) <= 1.000001);
        assert(response(muffler[1], pipe.dia, hz) == end(hz));
        assert(std::fabs(response(split[0], pipe.dia, hz) - end(hz)) < 1e-10);
        assert(std::fabs(response(split[2], pipe.dia, hz) - end(hz)) < 1e-10);
    }
    // Without packing the pulse expands freely into the casing, which reflects
    // more of the treble back instead of absorbing it.
    const auto bare = fitted({pipe, empty, pipe});
    assert(response(bare[0], pipe.dia, 1000) < 0.6 * end(1000));
    // The absorption moves up in frequency with the speed of sound.
    assert(response(muffler[0], pipe.dia, 100, 700) > end(100));

    // Only a much wider section between narrower pipes is a silencer.
    assert(split[1].share == 0);
    for (const auto& path : {std::vector<PipeSpec>{pipe, pipe}, {pipe, body}, {body, pipe}, {pipe, wider, pipe}})
        for (const auto& j : fitted(path)) assert(j.share == 0);

    ExhaustJunction plain = fitted({pipe, pipe})[0], rough = fitted({pipe, body})[0];
    auto same = rough, silent = rough;
    Rng r1, r2, quiet;
    double energy = 0;
    for (int i = 0; i < 4096; ++i) {
        assert(plain.scatter(123, 50000, 1, quiet, 20000) == 123);
        assert(silent.scatter(0, 0, 1, quiet, 20000) == 0);
        const double x = rough.scatter(0, 10000, 1, r1, 20000);
        const double y = same.scatter(0, -20000, 1, r2, 20000);
        assert(std::fabs(4 * x - y) < 1e-9);
        energy += x * x;
    }
    assert(energy > 0);
    std::printf("Silencer end at 50, 200 and 1000 Hz: %.2f, %.2f, %.2f. "
        "Verified jet scaling and equal-bore joins.\n", end(50), end(200), end(1000));
}

static void checkIntakeJet() {
    Pipe duct;
    duct.init(0.345, 0.003, 345, 1.19, 7000, 0.97, 0);
    OnePole inlet;
    inlet.set(1600);
    IntakeJet full, small, shut;
    full.init(duct, inlet);
    small.init(duct, inlet);
    shut.init(duct, inlet);
    double peak = 0;
    for (int i = 0; i < RATE; ++i) {
        const double source = i == 0 ? 1 : 0;
        const double x = full.radiate(duct, duct.S, source);
        const double y = small.radiate(duct, 0.04 * duct.S, source);
        if (i < 48) assert(std::fabs(x) < 1e-12);
        assert(shut.radiate(duct, 0, source) == 0);
        assert(std::fabs(y - x * 0.4 / 1.04) < 1e-7);
        peak = std::max(peak, std::fabs(x));
    }
    assert(peak > 0.1 && duct.outF == 0 && duct.outB == 0);
    std::puts("Verified throttle noise delay and area transmission.");
}

static void checkOutlet() {
    OpenEnd tip;
    tip.tune(0.02, 500, 0);
    for (int i = 0; i < RATE; ++i) tip.reflect(1);
    assert(std::fabs(tip.reflect(1) + 1) < 0.0001);
    OpenEnd strong = tip;
    for (int i = 0; i < RATE; ++i) strong.reflect(-10000);
    assert(strong.reflect(-10000) > 0 && strong.reflect(-10000) < 9000);
    tip.tune(0.02, 500, 0.03);
    for (int i = 0; i < RATE; ++i) tip.reflect(1);
    const double back = tip.reflect(1);
    assert(back < 0 && back > -0.9);

    // Radiation follows the rate of change of flow. Treble leaves in a beam,
    // so a wide pipe sends less of it sideways.
    auto beside = [](double radius, double hz) {
        OpenEnd end;
        end.aim(radius);
        double energy = 0;
        for (int i = 0; i < 2 * RATE; ++i) {
            const double y = end.radiate(std::sin(2 * PI * hz * i / SR));
            if (i >= RATE) energy += y * y;
        }
        const double slope = 2 * SR * std::sin(PI * hz / SR) * 1000 * 1.19 / (4 * PI);
        return std::sqrt(2 * energy / SR) / slope;
    };
    assert(std::fabs(beside(0.02, 100) - 1) < 0.01);
    assert(std::fabs(beside(0.05, 1.6 * 343 / (2 * PI * 0.05)) - std::sqrt(0.5)) < 0.03);
    assert(beside(0.05, 6000) < 0.6 * beside(0.02, 6000));
    OpenEnd steady;
    steady.aim(0.02);
    for (int i = 0; i < RATE; ++i) steady.radiate(0.01);
    assert(std::fabs(steady.radiate(0.01)) < 1e-9);
}

static void checkFlywheel() {
    CrankRipple light, heavy;
    double peak = 0;
    for (int i = 0; i < 2 * RATE; ++i) {
        const double torque = i < RATE ? 150 * std::sin(2 * PI * 50 * i / SR) : 0;
        light.advance(torque, 0.2, 150);
        heavy.advance(torque, 0.4, 150);
        assert(std::fabs(light.speed - 2 * heavy.speed) < 1e-10);
        peak = std::max(peak, std::fabs(light.speed));
    }
    assert(peak > 2 && peak < 5);
    assert(std::fabs(light.angle) < 1e-8 && std::fabs(light.speed) < 1e-8);
    light.advance(-1e9, 0.2, 150);
    assert(light.speed >= -0.15 * 150);
}

static void checkValve() {
    // Compare with ideal isentropic flux in both directions. A large volume
    // and zero impedance isolate the nozzle from the implicit feedback.
    const double critical = std::pow(2 / (GAM + 1), GAM / (GAM - 1));
    const double area = 0.00015, pu = 2 * PATM, temp = 780;
    double worst = 0, flow;
    for (int i = 1; i <= 950; ++i) {
        const double pd = pu * (1 - 0.001 * i);
        const double ratio = std::max(critical, pd / pu);
        const double exact = area * pu * std::sqrt(2 * GAM / ((GAM - 1) * RGAS * temp)
            * (std::pow(ratio, 2 / GAM) - std::pow(ratio, (GAM + 1) / GAM)));
        const double out = valveFlow(pu, temp, 1e12, pd, temp, 0, area, flow);
        assert(out > 0 && flow > 0);
        const double back = valveFlow(pd, temp, 1e12, pu, temp, 0, area, flow);
        assert(back < 0 && flow < 0);
        worst = std::max({worst, std::fabs(out / exact - 1), std::fabs(back / exact + 1)});
        const double loaded = valveFlow(pu, temp, 0.0005, pd, temp, 1e6, area, flow);
        assert(loaded > 0 && loaded <= out * 1.000001 && flow > 0);
    }
    assert(worst < 0.008);
    assert(valveFlow(pu, temp, 1, pu, temp, 0, area, flow) == 0 && flow == 0);
    assert(valveFlow(pu, temp, 1, PATM, temp, 0, 0, flow) == 0 && flow == 0);
    std::printf("Peak nozzle mass flow error vs. ideal: %.3f%%\n", 100 * worst);
}

static void checkHeat() {
    Pipe header, tail;
    header.initHot(1, 0.04, 8000, 1, 0);
    tail.initHot(1, 0.04, 8000, 1, 0);
    const double start = header.lag;
    auto run = [&](int seconds, double flow) {
        for (int i = 0; i < seconds * RATE / Pipe::thermalSteps; ++i) {
            header.updateHeat(flow, flow * 950);
            tail.updateHeat(flow, flow * header.gasK);
            for (int j = 0; j < Pipe::thermalSteps; ++j) {
                header.arriveHot();
                tail.arriveHot();
            }
        }
    };
    run(5, 0.03);
    assert(header.gasK > tail.gasK && tail.gasK > 720);
    assert(header.wallK > 480 && header.wallK < header.gasK);
    assert(header.lag < tail.lag && tail.lag < start);
    assert(std::fabs(header.Z * header.Y - 1) < 1e-12);
    const double hot = header.gasK, wall = header.wallK;
    run(1, 0);
    assert(header.gasK < hot && header.gasK > header.wallK);
    assert(std::fabs(header.wallK - wall) < 5);
    run(120, 0);
    assert(header.gasK >= 300 && header.wallK < wall && header.lag > start);
    std::puts("Verified gas transport, cooling, wall inertia and travel time.");
}

// Exercise the actual cylinder path via the same friend as the WASM host.
struct Voice {
    static void checkInjection() {
        EngineSpec s{};
        s.diesel = true;
        s.cyl = {{0, 0, 0.4, -1, 0}};
        s.exhaust = {{1, 0.05, 8000, 0.98}};
        s.block = {850, 1900, 3600};
        s.litres = 0.6; s.compression = 17; s.boreStroke = s.breath = s.steep = 1;
        s.rodRatio = 1.7; s.headerDia = 0.04; s.runnerLen = s.ductLen = 0.4;
        s.idle = 800; s.redline = 6000; s.vmax = 180; s.burnDur = 50;
        s.pilotSpacing = 6; s.lateDelay = 60;
        Engine e(s, false);
        e.warmStart();
        auto& c = e.cyls[0];
        auto arm = [&] {
            c.mf = c.m;
            e.thr = 0.5;
            e.armCombustion(c);
            e.thr = 0; // a lift cannot redistribute an armed charge
            e.strike = 0;
        };
        for (int pilots = 0; pilots <= 2; ++pilots) {
            e.spec.pilotShare = pilots ? 0.1 : 0;
            e.spec.twinPilot = pilots == 2;
            for (bool late : {false, true}) {
                e.spec.lateShare = late ? 0.05 : 0;
                arm();
                assert(c.injectionCount == pilots + 1 + late);
                const double mainShare = c.injections[pilots].rapidShare;
                if (pilots) assert(mainShare > 0 && mainShare < 0.24);
                else assert(std::fabs(mainShare - 0.24) < 1e-12);
                assert(e.burnHeat(c, c.burnStart - 6 * pilots) == 0);
                if (pilots == 2) {
                    e.burnHeat(c, c.burnStart - 6);
                    assert(std::fabs(c.xb - 0.04) < 1e-12 && e.strike > 0);
                }
                e.burnHeat(c, c.burnStart);
                assert(std::fabs(c.xb - e.spec.pilotShare) < 1e-12);
                double prev = e.strike;
                e.burnHeat(c, c.burnStart + c.burnDur - 1e-3);
                assert(std::fabs(c.xb - (1 - e.spec.lateShare)) < 1e-5);
                e.burnHeat(c, c.burnStart + 55);
                assert(std::fabs(c.xb - (1 - e.spec.lateShare)) < 1e-12);
                assert(e.strike > prev && c.burning == late);
                prev = e.strike;
                e.burnHeat(c, c.burnStart + 90);
                assert((e.strike > prev) == late);
                const double impact = e.strike;
                for (double step : {0.1, 1.5, 21.0}) {
                    arm();
                    double heat = 0;
                    for (double angle = -75; angle < 120; angle += step) {
                        const double before = c.xb;
                        const double dq = e.burnHeat(c, angle);
                        assert(dq >= 0 && c.xb >= before && c.xb <= 1);
                        heat += dq;
                    }
                    assert(!c.burning && c.xb == 1 && std::fabs(heat / c.Q - 1) < 1e-12);
                    assert(std::fabs(e.strike - impact) < 1e-12);
                }
            }
        }
        arm();
        // The diesel governor supplies zero fuel on overrun.
        e.armCombustion(c);
        assert(!c.burning && !c.injectionCount && e.burnHeat(c, 100) == 0 && e.strike == 0);
        std::puts("Verified diesel timing, impact, fuel cut and charge conservation.");
    }
};

static void checkBoreVariation() {
    BoreVariation a, replay, b;
    a.init(0);
    replay.init(0);
    b.init(1);
    assert(a.delay == replay.delay && a.delay != b.delay);
    double previous = 0, power = 0, lag = 0, cross = 0;
    constexpr int count = 16384;
    for (int i = 0; i < count; ++i) {
        // Only one copy renders noise. Both must fire identically.
        cross += a.noiseRng.bi() * b.noiseRng.bi();
        const double charge = a.nextCharge();
        const double repeat = replay.nextCharge();
        assert(charge == repeat);
        power += charge * charge;
        lag += previous * charge;
        previous = charge;
        double start = -10, duration = 50;
        a.varyTiming(0.1, start, duration);
        assert(std::fabs(start + 10) < 0.82 && std::fabs(duration - 50) < 1.5);
        assert((start + 10 - a.delay) * charge <= 0);
    }
    assert(std::fabs(cross / count) < 0.015);
    assert(std::fabs(power / count - 1) < 0.05);
    assert(lag / power > 0.23 && lag / power < 0.33);
    std::puts("Verified independent bore noise, repeatable charge and bounded ignition variation.");
}

int main() {
    Voice::checkInjection();
    checkBoreVariation();
    checkFlywheel();
    checkIntakeJet();
    checkOutlet();
    checkHeat();
    checkJunctions();
    checkValve();
}
