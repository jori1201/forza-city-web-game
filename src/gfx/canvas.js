// Canvas -> GPU texture helpers. Every surface in the game is generated here at
// load time, so there are no external image files that could fail to load.
import * as THREE from 'three';

export const canvas = (w, h, fill) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, w, h); }
  return [c, g];
};

export let anisotropy = 8;
export const setAnisotropy = (a) => { anisotropy = a; };

export function tex(src, { srgb = false, repeat = true, flipY = true } = {}) {
  const t = new THREE.CanvasTexture(src);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = anisotropy;
  t.flipY = flipY;
  return t;
}

// Fill a canvas from a per-pixel function returning [r,g,b,a?] in 0..255.
export function pixels(w, h, fn) {
  const [c, g] = canvas(w, h), im = g.createImageData(w, h), d = im.data;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const p = fn(x / w, y / h, x, y);
    d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = p[3] === undefined ? 255 : p[3];
  }
  g.putImageData(im, 0, 0);
  return [c, g];
}

// Height canvas (red channel) -> tangent-space normal map canvas.
export function normalFrom(src, strength = 2, wrap = true) {
  const w = src.width, h = src.height;
  const s = src.getContext('2d').getImageData(0, 0, w, h).data;
  const [c, g] = canvas(w, h), im = g.createImageData(w, h), d = im.data;
  const X = (x) => (wrap ? (x + w) % w : Math.min(w - 1, Math.max(0, x)));
  const Y = (y) => (wrap ? (y + h) % h : Math.min(h - 1, Math.max(0, y)));
  for (let y = 0, i = 0; y < h; y++) {
    const r0 = Y(y - 1) * w, r1 = Y(y + 1) * w, r = y * w;
    for (let x = 0; x < w; x++, i += 4) {
      const nx = (s[(r + X(x - 1)) * 4] - s[(r + X(x + 1)) * 4]) / 255 * strength;
      const ny = (s[(r1 + x) * 4] - s[(r0 + x) * 4]) / 255 * strength;
      const l = 1 / Math.hypot(nx, ny, 1);
      d[i] = (nx * l * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * l * 0.5 + 0.5) * 255;
      d[i + 2] = (l * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  g.putImageData(im, 0, 0);
  return c;
}
