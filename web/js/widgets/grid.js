// The audio grid: the flows of a source's domain as rows, their channels as cells lit by level
// (overview mode: cheap for hundreds of flows). Presence = above the floor. A filter picks rows by
// label (terms, `!` to leave out); hovering a cell names it. Two views: rows (a label per flow) and
// tiles (a flow per tile, packed: hundreds of flows at a glance, a 2110 pool).

import { sourceById } from '../sources.js';
import { canvasIn, theme, fmtDb, note } from './common.js';

/**
 * The filter: comma-separated terms, a label matches when it contains any term (none: all), and
 * a term starting with `!` leaves out the labels containing it. Case does not matter.
 */
export function matcher(filter) {
  const terms = String(filter || '').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  const out = terms.filter((x) => x.startsWith('!')).map((x) => x.slice(1).trim()).filter(Boolean);
  const any = terms.filter((x) => !x.startsWith('!'));
  return (label) => {
    const l = String(label).toLowerCase();
    if (out.some((x) => l.includes(x))) return false;
    return !any.length || any.some((x) => l.includes(x));
  };
}

const FILTER_HELP = `
<p><b>Which flows the grid shows</b>, by their label. Case does not matter.</p>
<table><tr><th>filter</th><th>shows</th></tr>
<tr><td><span data-example="">(empty)</span></td><td>every audio flow of the meter's domain</td></tr>
<tr><td><span data-example="music">music</span></td><td>labels containing "music"</td></tr>
<tr><td><span data-example="music, ident">music, ident</span></td><td>labels containing "music" or "ident"</td></tr>
<tr><td><span data-example="!(2110 in)">!(2110 in)</span></td><td>everything but the 2110 receivers</td></tr>
<tr><td><span data-example="rx, !rx2">rx, !rx2</span></td><td>"rx" labels, leaving out rx2…</td></tr>
</table>
<p>Terms are separated by commas; a term starting with <code>!</code> leaves out what contains it.
Click an example to use it.</p>`;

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
  defaults: { filter: '', metric: 'peak-db', floor: -60, view: 'rows' },
  fields: [
    {
      key: 'filter',
      label: 'Flows (label contains; commas: any of; ! leaves out)',
      type: 'text',
      help: FILTER_HELP,
      check: (v) => {
        const terms = String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
        if (!terms.length) return { text: 'all audio flows of the domain' };
        const inc = terms.filter((x) => !x.startsWith('!')), exc = terms.filter((x) => x.startsWith('!')).map((x) => x.slice(1).trim());
        if (exc.some((x) => !x)) return { bad: true, text: 'a lone ! leaves nothing out: write what to leave out after it' };
        return { text: `${inc.length ? `labels containing ${inc.map((x) => `"${x}"`).join(' or ')}` : 'all labels'}${exc.length ? `, without ${exc.map((x) => `"${x}"`).join(' or ')}` : ''}` };
      },
    },
    { key: 'view', label: 'View', type: 'select', options: [['rows', 'Rows: a labelled row per flow'], ['tiles', 'Tiles: a flow per tile (hundreds of flows)']],
      help: '<p><b>Rows</b> name every flow: for up to a few dozen. <b>Tiles</b> pack the flows into a block of small tiles, one per flow, its channels side by side: a 2110 pool of 256 at a glance. The first flow of each tile row is named at its left; hovering a cell names the flow and channel.</p>' },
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
      const match = matcher(cfg.filter);
      rows = (init?.topology?.available || []).filter((r) => match(r.label));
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

    // tiles: a flow per tile, as wide as its channels, packed line after line like words; the
    // first flow of each line named at its left
    const drawTiles = (g, w, h) => {
      const labelW = Math.min(120, w * 0.22);
      const gap = 4;
      const avail = w - labelW - 4;
      // where every tile goes for a cell size: [line, x] per flow, and the lines used
      const pack = (cell) => {
        const at = [];
        let line = 0, x = 0;
        for (const r of rows) {
          const tw = (r.channels || 1) * cell;
          if (x > 0 && x + tw > avail) {
            line++;
            x = 0;
          }
          at.push([line, x]);
          x += tw + gap;
        }
        return { at, lines: line + 1 };
      };
      // the largest cell that fits every tile in the box
      let cell = 22, p = pack(cell);
      for (; cell > 3; cell--) {
        p = pack(cell);
        if (p.lines * (cell + gap) <= h - 4) break;
      }
      g.font = `${Math.max(9, Math.min(11, cell))}px ${t.font}`;
      g.textBaseline = 'middle';
      let tip = null;
      rows.forEach((r, i) => {
        const [line, xo] = p.at[i];
        const x0 = labelW + 4 + xo, y0 = 2 + line * (cell + gap);
        if (xo === 0 && cell >= 8) {
          g.textAlign = 'right';
          g.fillStyle = t.dim;
          g.fillText(fit(g, String(r.label), labelW - 6), labelW - 2, y0 + cell / 2);
        }
        const vals = levels.get(r.id) || [];
        const fresh = performance.now() - (seen.get(r.id) || 0) < 1500;
        for (let c = 0; c < (r.channels || 1); c++) {
          const x = x0 + c * cell;
          const cl = fresh ? colour(vals[c]) : null;
          g.fillStyle = t.track;
          g.fillRect(x, y0, cell - 1, cell - 1);
          if (cl) {
            g.fillStyle = cl[0];
            g.globalAlpha = cl[1];
            g.fillRect(x, y0, cell - 1, cell - 1);
            g.globalAlpha = 1;
          }
          if (hover && hover.x >= x && hover.x < x + cell && hover.y >= y0 && hover.y < y0 + cell) tip = `${r.label} · ch ${c + 1} · ${fmtDb(vals[c])} dBFS`;
        }
      });
      if (tip) {
        g.font = `11px ${t.font}`;
        const tw2 = g.measureText(tip).width + 10;
        const x = Math.min(hover.x + 12, w - tw2), y = Math.min(hover.y + 12, h - 18);
        g.fillStyle = t.bg;
        g.fillRect(x, y, tw2, 18);
        g.strokeStyle = t.faint;
        g.strokeRect(x, y, tw2, 18);
        g.fillStyle = t.fg;
        g.textAlign = 'left';
        g.fillText(tip, x + 5, y + 9);
      }
    };

    return {
      frame() {
        if (!source) return note(el, 'No source: open the settings');
        note(el, rows.length ? '' : source.status === 'open' ? (source.init ? 'no flows match' : 'waiting for the source…') : `${source.label()}: ${source.status}`);
        box.draw((g, w, h) => {
          if (cfg.view === 'tiles') return drawTiles(g, w, h);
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
