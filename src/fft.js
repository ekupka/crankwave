// In-place radix-2 FFT, length must be a power of two.
export function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; ++i) {
        let bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) {
            const a = re[i], b = im[i];
            re[i] = re[j]; im[i] = im[j];
            re[j] = a; im[j] = b;
        }
    }
    for (let len = 2; len <= n; len <<= 1) {
        const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < n; i += len) {
            let cr = 1, ci = 0;
            for (let k = 0; k < len/2; ++k) {
                const a = i+k, c = a + len/2;
                const tr = re[c]*cr - im[c]*ci, ti = re[c]*ci + im[c]*cr;
                re[c] = re[a] - tr; im[c] = im[a] - ti;
                re[a] += tr; im[a] += ti;
                const next = cr*wr - ci*wi;
                ci = cr*wi + ci*wr;
                cr = next;
            }
        }
    }
}
