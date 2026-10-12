// Bar meters: a channel per bar on a chosen scale (digital peak, true peak, PPMs, VU, K-system),
// with its ballistics and peak hold.

import { SCALES, Needle, zoneOf } from '../scales.js';
import { bind, canvasIn, channelList, theme, fmtDb, note } from './common.js';

export default {
  title: 'Bar meters',
  /** The scale's short name, for the automatic title. */
  titleFor: (cfg) => (SCALES[cfg.scale] || SCALES.dbfs).label.replace(/ \(.*\)$/, ''),
  defaults: { scale: 'dbfs', channels: '', labels: '', numbers: true },
  fields: [
    { key: 'scale', label: 'Scale', type: 'select', options: Object.entries(SCALES).map(([k, s]) => [k, s.label]) },
    { key: 'channels', label: 'Channels (e.g. 1-2,5; empty: all)', type: 'text' },
    { key: 'labels', label: 'Channel labels (comma separated)', type: 'text' },
    { key: 'numbers', label: 'Show values', type: 'checkbox' },
  ],

  create(el, cfg) {
    const scale = SCALES[cfg.scale] || SCALES.dbfs;
    const field = { peak: 'peak-db', tp: 'true-peak-db', rms: 'rms-db' }[scale.input];
    let values = [], peaks = [], needles = [], peakNeedles = [];
    const box = canvasIn(el);
    const b = bind(cfg, scale.input === 'tp' ? 'full' : 'overview', null, (f, v) => {
      if (!Array.isArray(v)) return;
      if (f === field) values = v;
      if (f === 'peak-db') peaks = v;
    });
    const labels = String(cfg.labels || '').split(',').map((x) => x.trim());
    let t = theme();
    const themeTimer = setInterval(() => (t = theme()), 2000);

    return {
      frame(dt) {
        if (!b.source) return note(el, 'No source: open the settings');
        note(el, values.length ? '' : b.source.status === 'open' ? 'waiting for audio…' : `${b.source.label()}: ${b.source.status}`);
        const chans = channelList(cfg.channels, values.length);
        while (needles.length < values.length) needles.push(new Needle(scale));
        while (peakNeedles.length < values.length) peakNeedles.push(new Needle(SCALES.dbfs));
        chans.forEach((c) => {
          needles[c].set(values[c]);
          if (scale.peakTrace) peakNeedles[c].set(peaks[c]);
        });
        box.draw((g, w, h) => {
          const scaleW = 34, top = cfg.numbers ? 16 : 6, bottom = 16;
          const barArea = w - scaleW - 4;
          const n = Math.max(chans.length, 1);
          const gap = n > 16 ? 1 : 3;
          const bw = Math.max(2, Math.min(36, (barArea - gap * (n - 1)) / n));
          const hh = h - top - bottom;
          const y = (db) => top + hh * (1 - Math.min(1, Math.max(0, scale.pos(db))));
          g.font = `10px ${t.font}`;
          g.textAlign = 'right';
          g.textBaseline = 'middle';
          let lastY = -Infinity;
          for (const m of scale.marks) {
            const yy = y(m.db);
            if (Math.abs(yy - lastY) < 13) continue;
            lastY = yy;
            g.fillStyle = t.dim;
            g.fillText(m.text, scaleW - 4, yy);
            g.fillStyle = t.faint;
            g.fillRect(scaleW, yy, barArea + 4, 1);
          }
          chans.forEach((c, i) => {
            const x = scaleW + 4 + i * (bw + gap);
            const { level, hold } = needles[c].step(dt);
            g.fillStyle = t.track;
            g.fillRect(x, top, bw, hh);
            // the bar in its zones' colours
            for (const [lo, hi, z] of scale.zones) {
              if (level <= lo) continue;
              const y0 = y(Math.min(level, hi)), y1 = y(lo);
              g.fillStyle = t[z];
              g.fillRect(x, y0, bw, y1 - y0);
            }
            if (scale.peakTrace) {
              const p = peakNeedles[c].step(dt).level;
              g.fillStyle = t.fg;
              g.fillRect(x, y(p) - 1, bw, 2);
            }
            if (hold > scale.min) {
              g.fillStyle = t[zoneOf(scale, hold)];
              g.fillRect(x, y(hold) - 1, bw, 2);
            }
            g.textAlign = 'center';
            g.fillStyle = t.dim;
            g.fillText(labels[c] || String(c + 1), x + bw / 2, h - bottom / 2);
            if (cfg.numbers && bw >= 18) {
              g.fillStyle = t.fg;
              g.fillText(fmtDb(values[c], 0), x + bw / 2, top / 2 + 1);
            }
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
