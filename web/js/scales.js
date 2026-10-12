// Meter scales and their ballistics. The meters send decimated values (10 Hz: the peak, or the
// RMS, of each 100 ms); the browser runs the needle at the display's frame rate from them:
// - peak types follow a rise at once (the value is already the window's maximum) and fall at the
//   scale's return rate; a peak hold sits above for `hold` seconds, then falls too;
// - average types (VU, K-system) settle exponentially with their time constant.
//
// Alignment: EBU R68, 0 dBu = -18 dBFS: the PPMs' test marks, 0 VU, sit at -18 dBFS unless
// noted. Each scale maps a dBFS value to a position 0..1 and lists its marks.

const lin = (lo, hi) => (db) => (db - lo) / (hi - lo);

/** Piecewise linear over [dB, position] points. */
const pieces = (pts) => (db) => {
  if (db <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [d0, p0] = pts[i - 1], [d1, p1] = pts[i];
    if (db <= d1) return p0 + (p1 - p0) * (db - d0) / (d1 - d0);
  }
  return pts[pts.length - 1][1];
};

export const SCALES = {
  dbfs: {
    label: 'Digital peak (dBFS)', input: 'peak', kind: 'peak', min: -60, max: 0, release: 20 / 1.7, hold: 2,
    pos: lin(-60, 0),
    marks: [0, -3, -6, -9, -12, -18, -24, -30, -40, -50, -60].map((d) => ({ db: d, text: String(d) })),
    zones: [[-60, -18, 'ok'], [-18, -6, 'warn'], [-6, 0, 'over']],
  },
  truepeak: {
    label: 'True peak (dBTP)', input: 'tp', kind: 'peak', min: -60, max: 3, release: 20 / 1.7, hold: 3,
    pos: lin(-60, 3),
    marks: [3, 0, -1, -3, -6, -12, -18, -24, -36, -48, -60].map((d) => ({ db: d, text: String(d) })),
    zones: [[-60, -18, 'ok'], [-18, -1, 'warn'], [-1, 3, 'over']],
  },
  'ppm-ebu': {
    label: 'EBU PPM (IEC 60268-10 IIa)', input: 'peak', kind: 'peak', min: -32, max: -4, release: 24 / 2.8, hold: 0,
    // TEST (0) = -18 dBFS, marks -12..+12 in 2 dB steps
    pos: lin(-32, -4),
    marks: [-12, -8, -4, 0, 4, 8, 12].map((r) => ({ db: r - 18, text: r === 0 ? 'TEST' : (r > 0 ? '+' : '') + r })),
    zones: [[-32, -18, 'ok'], [-18, -9, 'warn'], [-9, -4, 'over']],
  },
  'ppm-din': {
    label: 'DIN PPM (DIN 45406)', input: 'peak', kind: 'peak', min: -59, max: -4, release: 20 / 1.5, hold: 0,
    // 0 dB = -9 dBFS; the upper part expanded as on the DIN scale
    pos: pieces([[-59, 0], [-19, 0.4], [-9, 0.83], [-4, 1]]),
    marks: [-50, -40, -30, -20, -10, -5, 0, 5].map((r) => ({ db: r - 9, text: (r > 0 ? '+' : '') + r })),
    zones: [[-59, -9, 'ok'], [-9, -4, 'over']],
  },
  'ppm-nordic': {
    label: 'Nordic PPM (IEC 60268-10 I)', input: 'peak', kind: 'peak', min: -54, max: -6, release: 20 / 1.7, hold: 0,
    // TEST (0) = -18 dBFS, -36..+12
    pos: lin(-54, -6),
    marks: [-36, -30, -24, -18, -12, -6, 0, 6, 12].map((r) => ({ db: r - 18, text: r === 0 ? 'TEST' : (r > 0 ? '+' : '') + r })),
    zones: [[-54, -18, 'ok'], [-18, -9, 'warn'], [-9, -6, 'over']],
  },
  'ppm-bbc': {
    label: 'BBC PPM (IEC 60268-10 IIa)', input: 'peak', kind: 'peak', min: -34, max: -6, release: 24 / 2.8, hold: 0,
    // mark 4 = -18 dBFS, 4 dB per mark, mark 1 is 6 dB below mark 2
    pos: lin(-34, -6),
    marks: [1, 2, 3, 4, 5, 6, 7].map((m) => ({ db: (m === 1 ? -14 : (m - 4) * 4) - 18, text: String(m) })),
    zones: [[-34, -14, 'ok'], [-14, -10, 'warn'], [-10, -6, 'over']],
  },
  vu: {
    label: 'VU (0 VU = -18 dBFS)', input: 'rms', kind: 'average', tau: 0.065, min: -38, max: -15, hold: 0,
    // linear in voltage, as a VU's scale is
    pos: (db) => {
      const v = Math.pow(10, (db + 18) / 20), lo = Math.pow(10, -20 / 20), hi = Math.pow(10, 3 / 20);
      return (v - lo) / (hi - lo);
    },
    marks: [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3].map((r) => ({ db: r - 18, text: (r > 0 ? '+' : '') + r })),
    zones: [[-38, -18, 'ok'], [-18, -15, 'over']],
  },
};

// K-system (Bob Katz): average with 0 at -20 / -14 / -12 dBFS, peak beside it
for (const k of [20, 14, 12]) {
  SCALES[`k${k}`] = {
    label: `K-${k} (0 = -${k} dBFS)`, input: 'rms', kind: 'average', tau: 0.3 / 4.6, min: -k - 40, max: 0, hold: 0, peakTrace: true,
    pos: lin(-k - 40, 0),
    marks: [-40, -30, -20, -12, -8, -4, 0, 4, 8, 12, 16, 20].filter((r) => r <= k).map((r) => ({ db: r - k, text: (r > 0 ? '+' : '') + r })),
    zones: [[-k - 40, -k, 'ok'], [-k, -k + 4, 'warn'], [-k + 4, 0, 'over']],
  };
}

/** One channel's needle. `set` takes each decimated value (dBFS, or null for silence), `step`
 * advances it by `dt` seconds and returns { level, hold }. */
export class Needle {
  constructor(scale) {
    this.scale = scale;
    this.target = -Infinity;
    this.level = scale.min;
    this.holdLevel = scale.min;
    this.holdAge = 0;
  }

  set(db) {
    this.target = db === null || db === undefined ? -Infinity : db;
    if (this.scale.kind === 'peak' && this.target > this.level) this.level = this.target;
  }

  step(dt) {
    const s = this.scale;
    const t = Math.max(this.target, s.min);
    if (s.kind === 'peak') {
      if (this.level > t) this.level = Math.max(t, this.level - s.release * dt);
    } else {
      this.level += (t - this.level) * (1 - Math.exp(-dt / s.tau));
    }
    this.level = Math.min(Math.max(this.level, s.min), s.max);
    if (this.level >= this.holdLevel) {
      this.holdLevel = this.level;
      this.holdAge = 0;
    } else {
      this.holdAge += dt;
      if (this.holdAge > (s.hold || 1.5)) this.holdLevel = Math.max(this.level, this.holdLevel - 20 * dt);
    }
    return { level: this.level, hold: this.holdLevel };
  }
}

/** Colour of a value on a scale: its zone. */
export function zoneOf(scale, db) {
  for (const [lo, hi, z] of scale.zones) if (db >= lo && db <= hi) return z;
  return db > scale.max ? 'over' : 'ok';
}
