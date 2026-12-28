// SPDX-License-Identifier: MIT
// Engine description. Defaults and profile validation live in src/profiles.js.
#pragma once

#include <array>
#include <vector>

enum class Kind  { FourStroke, TwoStroke, Rotary };
enum class Blown { None, Turbo, Roots };
enum class Valve { None, BlowOff, Flutter };

struct CylSpec  { double fireDeg; int bank; double headerLen; int header; double position; }; // -1 = own header
struct PipeSpec { double len, dia, lossHz, gain; };                          // metres, metres, Hz, 0..1

struct EngineSpec {
    Kind kind;
    bool diesel;
    std::vector<CylSpec> cyl;

    double litres, boreStroke, compression, rodRatio;
    double idle, redline, inertia;
    double breath;                         // valve area multiplier
    double evo, evc, ivo, ivc;              // valve timing, deg after firing TDC
    double friction, burnVar, burnDur;
    bool flap;                             // loose flap, see flapSound()

    double headerDia;
    std::vector<PipeSpec> exhaust;          // per bank, collector to tip
    int crossAfter;                        // X-pipe after this exhaust section
    double crossMix, steep, exNoise, airHz;
    double runnerLen, plenum, ductLen;      // metres, litres, metres

    Blown blown;
    double boostBar, spool, whistle;
    Valve bov;

    double crackle;                        // pops on the overrun, 0..1
    double exLevel, inLevel, mechLevel, gearWhine;
    std::array<double, 3> block;           // structure resonances, Hz
    double rattleHz;                       // gasoline pressure-rise response, 0 uses upper block mode
    double burnDilution;                   // how strongly leftover exhaust gas slows the burn, 0 keeps the mild fit
    double accessory;                      // shaft power taken by the alternator, W
    double caseHz;                         // exposed crankcase mode, 0 disables it
    double bodyHz;                         // low structural mode, 0 disables it
    double panelHz, shellHz;               // sprung panel and muffler casing modes, Hz
    double shellMm;                        // steel wall thickness, 0 uses legacy casing response
    double tipHighpassHz;                  // low cut on tailpipe radiation, 0 disables it

    double mass, vmax;
    int gears;
    double spread, shiftTime;              // first-to-top ratio spread; under 0.1 s = quick-shift
    double grip, squeal, pedalTime;
    bool propeller;
    double propGear;
    int propBlades;
    double propLevel;

    double pilotShare, pilotSpacing;       // combined fuel fraction, crank degrees between starts
    bool twinPilot;
    double lateShare, lateDelay;           // fuel fraction, crank degrees after main start
};
