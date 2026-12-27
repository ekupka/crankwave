// Offline reference for a rigid, uniform, closed-open tube. Run with
// node scripts/tube-reference.mjs. Independent of the runtime delay lines.
import assert from 'node:assert/strict';

const gamma = 1.33, R = 287, ambient = 101325;
const minmod = (a, b) => a * b > 0 ? (Math.abs(a) < Math.abs(b) ? a : b) : 0;

// Isentropic Euler equations for density and axial momentum per unit volume.
// Small disturbances only. Ignore mean flow, wall losses and end correction.
function simulate(length, kelvin, cells, pulse) {
    const rho = ambient / (R * kelvin), c = Math.sqrt(gamma * R * kelvin);
    const dx = length / cells, dt = 0.7 * dx / c;
    const field = () => new Float64Array(cells + 2);
    const density = field(), momentum = field(), stageD = field(), stageM = field();
    const sensor = Math.floor(cells * 0.75) + 1, source = sensor - cells / 2;
    for (let i = 1; i <= cells; ++i) {
        const shape = pulse ? Math.exp(-0.5 * ((i - source) / (0.035 * cells)) ** 2)
                            : Math.cos(Math.PI * (i - 0.5) / (2 * cells));
        const delta = rho * 0.001 * shape;
        density[i] = rho + delta;
        momentum[i] = pulse ? c * delta : 0;
    }

    // One finite-volume step with limited linear reconstruction and Rusanov flux.
    function step(d, m, nextD, nextM, blend) {
        d[0] = d[1]; m[0] = -m[1];                       // rigid wall
        d[cells + 1] = 2 * rho - d[cells]; m[cells + 1] = m[cells]; // pressure release
        let dl, ml, prevMass = 0, prevMomentum = 0;
        for (let i = 0; i <= cells; ++i) {
            const j = i + 1;
            const sd = i === cells ? 0 : 0.5 * minmod(d[j] - d[i], d[j + 1] - d[j]);
            const sm = i === cells ? 0 : 0.5 * minmod(m[j] - m[i], m[j + 1] - m[j]);
            // Mirror the reconstructed face values too, so the wall has zero mass flux.
            const dr = i === cells ? 2 * rho - dl : d[j] - sd;
            const mr = i === cells ? ml : m[j] - sm;
            if (!i) { dl = dr; ml = -mr; }
            const pl = ambient * (dl / rho) ** gamma, pr = ambient * (dr / rho) ** gamma;
            const speed = Math.max(Math.abs(ml / dl) + Math.sqrt(gamma * pl / dl),
                                   Math.abs(mr / dr) + Math.sqrt(gamma * pr / dr));
            const mass = 0.5 * (ml + mr - speed * (dr - dl));
            const mom = 0.5 * (ml * ml / dl + pl + mr * mr / dr + pr - speed * (mr - ml));
            if (i > 0) {
                const nd = d[i] + dt / dx * (prevMass - mass);
                const nm = m[i] + dt / dx * (prevMomentum - mom);
                nextD[i] = blend ? 0.5 * (density[i] + nd) : nd;
                nextM[i] = blend ? 0.5 * (momentum[i] + nm) : nm;
            }
            dl = d[j] + sd; ml = m[j] + sm;
            prevMass = mass; prevMomentum = mom;
        }
    }

    let peak = 0, sum = 0, moment = 0, last = density[sensor] - rho;
    const crossings = [];
    const end = (pulse ? 0.85 : 10) * length / c;
    for (let t = 0; t < end; t += dt) {
        step(density, momentum, stageD, stageM, false);
        step(stageD, stageM, density, momentum, true); // two-stage Runge–Kutta
        const value = density[sensor] - rho;
        assert(Number.isFinite(value));
        peak = Math.max(peak, value);
        sum += value; moment += (t + dt) * value;
        if (last > 0 && value <= 0) crossings.push(t + dt * last / (last - value));
        last = value;
    }
    if (pulse) {
        assert(peak > 0.0005 * rho, 'lost pulse');
        return moment / sum; // centroid before the first reflection arrives
    }
    assert.equal(crossings.length, 3, 'unexpected resonance crossings');
    return 2 / (crossings[2] - crossings[0]);
}

for (const [length, kelvin] of [[1, 310], [1, 850], [1.6, 850]]) {
    const c = Math.sqrt(gamma * R * kelvin);
    const flight = length / (2 * c), resonance = c / (4 * length);
    console.log(`${length} m at ${kelvin} K: expected ${(1000 * flight).toFixed(3)} ms, ${resonance.toFixed(2)} Hz`);
    for (const cells of [96, 192]) {
        const time = simulate(length, kelvin, cells, true);
        const frequency = simulate(length, kelvin, cells, false);
        console.log(`  ${cells} cells: ${(1000 * time).toFixed(3)} ms, ${frequency.toFixed(2)} Hz`);
        assert(Math.abs(time / flight - 1) < (cells === 96 ? 0.01 : 0.003), 'pulse arrival');
        assert(Math.abs(frequency / resonance - 1) < 0.001, 'quarter-wave mode');
    }
}
