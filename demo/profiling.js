// The empty timer interval and stages 3–6 run once per cylinder or rotor face.
// All other stages run once per sample. See profileMark in simulation.h and studio.h.
export function stageShares(time, count) {
    const overhead = time[0] / count;
    const net = time.slice(1).map((ms, i) => Math.max(0, ms - overhead * (i >= 2 && i <= 5 ? count : 1)));
    const total = net.reduce((a, b) => a + b, 0);
    if (!(total > 0)) throw Error('Stage timing unavailable. Check the profile build and timer precision.');
    return Array.from(net, ms => ms / total);
}

export const batches = 48;
export const budget = 128000000 / 48000;

export function summarize(samples) {
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const sorted = [...samples].sort((a, b) => a - b);
    const tail = sorted[Math.ceil(samples.length * .95) - 1];
    return {samples, mean, tail, percent:mean / budget * 100, left:(budget - mean) / 1000};
}
