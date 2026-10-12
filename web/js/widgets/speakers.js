// The layout view: a programme's loudspeakers placed by azimuth and elevation (seen from above,
// front up; heights on the inner ring, the LFE below), each lit by its level.

import { LAYOUTS, LAYOUT_NAMES } from '../layouts.js';
import { SCALES, Needle, zoneOf } from '../scales.js';
import { bind, canvasIn, theme, fmtDb, note } from './common.js';

export default {
  title: 'Speaker layout',
  defaults: { layout: '5.1', first: 1 },
  fields: [
    { key: 'layout', label: 'Layout', type: 'select', options: LAYOUT_NAMES.map((n) => [n, n]) },
    { key: 'first', label: 'Its first channel in the flow', type: 'number' },
  ],

  create(el, cfg) {
    const speakers = LAYOUTS[cfg.layout] || LAYOUTS['5.1'];
    const first = Math.max(1, Number(cfg.first || 1)) - 1;
    const scale = SCALES.dbfs;
    const needles = speakers.map(() => new Needle(scale));
    let values = [];
    const b = bind(cfg, 'overview', null, (f, v) => {
      if (f === 'peak-db' && Array.isArray(v)) values = v;
    });
    const box = canvasIn(el);
    let t = theme();
    const themeTimer = setInterval(() => (t = theme()), 2000);

    return {
      frame(dt) {
        if (!b.source) return note(el, 'No source: open the settings');
        note(el, values.length ? '' : b.source.status === 'open' ? 'waiting for audio…' : `${b.source.label()}: ${b.source.status}`);
        box.draw((g, w, h) => {
          const cx = w / 2, cy = h / 2 - 8;
          const R = Math.max(20, Math.min(w, h) / 2 - 26);
          g.strokeStyle = t.faint;
          g.lineWidth = 1;
          for (const k of [1, 0.7]) {
            g.beginPath();
            g.arc(cx, cy, R * k, 0, 2 * Math.PI);
            g.stroke();
          }
          g.fillStyle = t.dim;
          g.font = `10px ${t.font}`;
          g.textAlign = 'center';
          g.fillText('front', cx, cy - R - 8);
          speakers.forEach((s, i) => {
            needles[i].set(values[first + i]);
            const { level } = needles[i].step(dt);
            let x, y;
            if (s.lfe) {
              x = cx + R * 0.25;
              y = cy + R + 12;
            } else {
              // azimuth positive to the left; elevation pulls inward
              const r = R * (1 - (Math.max(0, s.el) / 90) * 0.9);
              const a = (s.az * Math.PI) / 180;
              x = cx - r * Math.sin(a);
              y = cy - r * Math.cos(a);
            }
            const p = Math.max(0, scale.pos(level));
            const rad = 9 + 9 * p;
            g.fillStyle = t.track;
            g.beginPath();
            g.arc(x, y, 18, 0, 2 * Math.PI);
            g.fill();
            if (level > scale.min) {
              g.fillStyle = t[zoneOf(scale, level)];
              g.globalAlpha = 0.35 + 0.65 * p;
              g.beginPath();
              g.arc(x, y, rad, 0, 2 * Math.PI);
              g.fill();
              g.globalAlpha = 1;
            }
            g.fillStyle = t.fg;
            g.textBaseline = 'middle';
            g.fillText(s.label, x, y - 1);
            g.fillStyle = t.dim;
            g.fillText(fmtDb(level > scale.min ? level : null, 0), x, y + 26);
          });
        });
      },
      destroy() {
        clearInterval(themeTimer);
        b.release();
        box.destroy();
      },
    };
  },
};
