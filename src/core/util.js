// Small maths helpers shared by every module.
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapAngle = (a) => {
  a = (a + Math.PI) % (Math.PI * 2);
  return a < 0 ? a + Math.PI : a - Math.PI;
};

// Deterministic PRNG: the city must be identical on every load.
export function rng(seed) {
  let s = seed >>> 0;
  const f = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(a + (b - a + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.chance = (p) => f() < p;
  return f;
}

// Monotone cubic interpolation through [x, y] knots: no overshoot, so body
// panels never ripple between control points.
export function pchip(knots) {
  const k = knots.slice().sort((a, b) => a[0] - b[0]);
  const n = k.length;
  if (n === 1) return () => k[0][1];
  const h = [], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) {
    h[i] = k[i + 1][0] - k[i][0];
    d[i] = (k[i + 1][1] - k[i][1]) / h[i];
  }
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  return (x) => {
    if (x <= k[0][0]) return k[0][1];
    if (x >= k[n - 1][0]) return k[n - 1][1];
    let i = 0;
    while (x > k[i + 1][0]) i++;
    const t = (x - k[i][0]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h[i] * m[i]
      + (-2 * t3 + 3 * t2) * k[i + 1][1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

// Knots -> smooth lookup table. Gaussian smoothing removes the curvature breaks
// that would otherwise show up as kinks in paint reflections.
export function smoothCurve(knots, sigma = 0.045) {
  const f = pchip(knots);
  const a = Math.min(...knots.map((k) => k[0])), b = Math.max(...knots.map((k) => k[0]));
  const n = 512, st = (b - a) / (n - 1), r = Math.ceil((sigma * 2.5) / st);
  const raw = Float32Array.from({ length: n }, (_, i) => f(a + i * st));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const rr = Math.min(r, i, n - 1 - i);
    let s = 0, w = 0;
    for (let j = -rr; j <= rr; j++) {
      const g = Math.exp(-0.5 * ((j * st) / sigma) ** 2);
      s += raw[i + j] * g;
      w += g;
    }
    out[i] = s / w;
  }
  return (x) => {
    const t = clamp((x - a) / st, 0, n - 1.0001), i = Math.floor(t);
    return lerp(out[i], out[i + 1], t - i);
  };
}

// Tileable value noise on an n x n lattice.
export function tileNoise(seed, n) {
  const r = rng(seed), g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = r();
  return (x, y) => {
    x = ((x % 1) + 1) % 1 * n;
    y = ((y % 1) + 1) % 1 * n;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    let fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const x1 = (x0 + 1) % n, y1 = (y0 + 1) % n, a = x0 % n, b = y0 % n;
    return lerp(lerp(g[b * n + a], g[b * n + x1], fx), lerp(g[y1 * n + a], g[y1 * n + x1], fx), fy);
  };
}
export function tileFbm(seed, base, oct) {
  const L = Array.from({ length: oct }, (_, i) => tileNoise(seed + i * 17, base << i));
  return (x, y) => {
    let s = 0, a = 0.5, t = 0;
    for (const f of L) { s += f(x, y) * a; t += a; a *= 0.5; }
    return s / t;
  };
}
