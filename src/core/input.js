// Keyboard and gamepad, blended into smooth analogue controls.
import { clamp } from './util.js';
export class Input {
  constructor() {
    this.k = {}; this.on = {}; this.s = { throttle: 0, brake: 0, steer: 0, hand: 0, analog: false }; this.pad = {};
    addEventListener('keydown', (e) => { if (/INPUT|SELECT/.test(e.target.tagName) && e.code !== 'Escape') return; if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); if (!e.repeat) this.on[e.code]?.(); this.k[e.code] = true; });
    addEventListener('keyup', (e) => { this.k[e.code] = false; });
    addEventListener('blur', () => { this.k = {}; });
  }
  update(dt) {
    const k = this.k, s = this.s, d = (...c) => (c.some((q) => k[q]) ? 1 : 0);
    let t = d('KeyW', 'ArrowUp'), b = d('KeyS', 'ArrowDown'), st = d('KeyA', 'ArrowLeft') - d('KeyD', 'ArrowRight'), h = d('Space'), an = false;
    const g = [...(navigator.getGamepads?.() || [])].find((p) => p?.connected && p.mapping === 'standard');
    if (g) {
      const x = g.axes[0], dz = Math.abs(x) < 0.09 ? 0 : (x - Math.sign(x) * 0.09) / 0.91, B = (i) => g.buttons[i]?.value || 0;
      if (dz || B(7) > 0.03 || B(6) > 0.03) { an = true; st = st || -Math.sign(dz) * Math.abs(dz) ** 1.5; t = Math.max(t, B(7)); b = Math.max(b, B(6)); }
      h = Math.max(h, B(0));
      for (const [i, c] of [[3, 'KeyC'], [2, 'KeyR'], [9, 'Escape'], [12, 'KeyL']]) { const p = B(i) > 0.5; if (p && !this.pad[i]) this.on[c]?.(); this.pad[i] = p; }
    }
    const go = (n, v, up, dn) => { const r = (Math.abs(v) > Math.abs(s[n]) ? up : dn) * dt; s[n] += clamp(v - s[n], -r, r); };
    s.analog = an; go('throttle', t, an ? 20 : 4.5, 9); go('brake', b, an ? 20 : 5, 10); go('steer', st, an ? 20 : 4.2, 6); s.hand = h;
    return s;
  }
}
