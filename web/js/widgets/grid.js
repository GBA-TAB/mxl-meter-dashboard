// The audio grid: the flows of a source's domain as rows, their channels as cells lit by level
// (overview mode: cheap for hundreds of flows). Presence = above the floor. A filter picks rows by
// label; hovering a cell names it.

import { sourceById } from '../sources.js';
import { canvasIn, theme, fmtDb, note } from './common.js';

/** The label cut to `width` pixels, its end kept (flow names differ at the end). */
function fit(g, text, width) {
  if (g.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`…${t}`).width > width) t = t.slice(1);
  return `…${t}`;
}

export default {
  title: 'Audio grid',
  needsTarget: false,
  defaults: { filter: '', metric: 'peak-db', floor: -60 },
  fields: [
    { key: 'filter', label: 'Flows whose label contains (empty: all)', type: 'text' },
    { key: 'metric', label: 'Level', type: 'select', options: [['peak-db', 'Peak'], ['rms-db', 'RMS']] },
    { key: 'floor', label: 'Presence floor (dBFS)', type: 'number' },
  ],

  create(el, cfg) {
    const source = sourceById(cfg.source);
    const floor = Number(cfg.floor ?? -60);
    let rows = []; // {id, label, channels}
    const levels = new Map(); // flow -> values
    const seen = new Map(); // flow -> last update
    const subs = new Map(); // flow -> release
    const box = canvasIn(el);
    let hover = null;

    const sync = (init) => {
      const f = String(cfg.filter || '').toLowerCase();
      rows = (init?.topology?.available || []).filter((r) => !f || String(r.label).toLowerCase().includes(f));
      const want = new Set(rows.map((r) => r.id));
      for (const [id, rel] of subs) {
        if (!want.has(id)) {
          rel();
          subs.delete(id);
        }
      }
      for (const r of rows) {
        if (subs.has(r.id)) continue;
        const off = source.on(`meter/flow/${r.id}`, (field, v) => {
          if (field === cfg.metric && Array.isArray(v)) {
            levels.set(r.id, v);
            seen.set(r.id, performance.now());
          }
        });
        const unwatch = source.watch(r.id, 'overview', null);
        subs.set(r.id, () => {
          off();
          unwatch();
        });
      }
    };
    const offInit = source ? source.onInit(sync) : () => {};
    box.canvas.addEventListener('mousemove', (e) => {
      const r = box.canvas.getBoundingClientRect();
      hover = { x: e.clientX - r.left, y: e.clientY - r.top };
    });
    box.canvas.addEventListener('mouseleave', () => (hover = null));
    let t = theme();
    const themeTimer = setInterval(() => (t = theme()), 2000);
    const colour = (db) => {
      if (db === null || db === undefined || db < floor) return null;
      const k = Math.min(1, (db - floor) / -floor);
      return db > -6 ? [t.over, 1] : db > -18 ? [t.warn, 1] : [t.ok, 0.35 + 0.65 * k];
    };

    return {
      frame() {
        if (!source) return note(el, 'No source: open the settings');
        note(el, rows.length ? '' : source.status === 'open' ? (source.init ? 'no flows match' : 'waiting for the source…') : `${source.label()}: ${source.status}`);
        box.draw((g, w, h) => {
          const labelW = Math.min(220, w * 0.4);
          const maxCh = Math.max(1, ...rows.map((r) => r.channels || 1));
          const rh = Math.max(8, Math.min(20, (h - 14) / Math.max(rows.length, 1)));
          const cw = Math.max(4, Math.min(22, (w - labelW - 8) / maxCh));
          g.font = `${Math.min(11, rh - 3)}px ${t.font}`;
          g.textBaseline = 'middle';
          g.textAlign = 'right';
          g.fillStyle = t.dim;
          for (let c = 0; c < maxCh; c++) if (cw >= 12 || c % 4 === 0) g.fillText(String(c + 1), labelW + 4 + c * cw + cw - 2, 6);
          let tip = null;
          rows.forEach((r, i) => {
            const y = 14 + i * rh;
            const vals = levels.get(r.id) || [];
            const fresh = performance.now() - (seen.get(r.id) || 0) < 1500;
            const present = vals.some((v) => v !== null && v >= floor);
            g.textAlign = 'right';
            g.fillStyle = !fresh ? t.dim : present ? t.fg : t.dim;
            g.fillText(fit(g, String(r.label), labelW - 8), labelW - 4, y + rh / 2);
            for (let c = 0; c < (r.channels || vals.length); c++) {
              const x = labelW + 4 + c * cw;
              const col = fresh ? colour(vals[c]) : null;
              g.fillStyle = t.track;
              g.fillRect(x, y + 1, cw - 2, rh - 2);
              if (col) {
                g.fillStyle = col[0];
                g.globalAlpha = col[1];
                g.fillRect(x, y + 1, cw - 2, rh - 2);
                g.globalAlpha = 1;
              }
              if (hover && hover.x >= x && hover.x < x + cw && hover.y >= y && hover.y < y + rh) tip = `${r.label} · ch ${c + 1} · ${fmtDb(vals[c])} dBFS`;
            }
          });
          if (tip) {
            g.font = `11px ${t.font}`;
            const tw = g.measureText(tip).width + 10;
            const x = Math.min(hover.x + 12, w - tw), y = Math.min(hover.y + 12, h - 18);
            g.fillStyle = t.bg;
            g.fillRect(x, y, tw, 18);
            g.strokeStyle = t.faint;
            g.strokeRect(x, y, tw, 18);
            g.fillStyle = t.fg;
            g.textAlign = 'left';
            g.fillText(tip, x + 5, y + 9);
          }
        });
      },
      destroy() {
        clearInterval(themeTimer);
        offInit();
        for (const rel of subs.values()) rel();
        box.destroy();
      },
    };
  },
};
