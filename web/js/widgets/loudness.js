// The loudness meter (EBU R128 / ITU-R BS.1770, the "EBU mode" of Tech 3341): momentary and
// short-term bars, integrated, loudness range and true-peak maximum, in LU relative to the target
// or in LUFS; EBU +9 or +18 scale; a history of short-term and momentary; programme start, stop,
// reset. A flow is metered in full with the layout given here.

import { bind, canvasIn, theme, fmtDb, note } from './common.js';
import { LAYOUTS, LAYOUT_NAMES, parseLayout, programmesOf } from '../layouts.js';

const chans = (p) => (p.count === 1 ? `ch ${p.first + 1}` : `ch ${p.first + 1}–${p.first + p.count}`);
const ex = (spec) => `<span data-example="${spec}">${spec}</span>`;

// the layout's rules for the operator: what the field means, its grammar, the names, examples
const LAYOUT_HELP = `
<p><b>What it is.</b> How the flow's channels form programmes, in channel order. Each programme is
measured on its own (ITU-R BS.1770: surrounds weighted +1.5 dB, the LFE not counted).</p>
<p><b>How to type it.</b> A layout name; <code>+</code> puts the next programme on the following
channels; <code>*N</code> (or <code>xN</code>) repeats one N times. Spaces do not matter.</p>
<table><tr><th>name</th><th>channels, in order</th></tr>
${LAYOUT_NAMES.map((n) => `<tr><td>${ex(n)}</td><td>${LAYOUTS[n].map((s) => s.label).join(' ')}</td></tr>`).join('')}
</table>
<table><tr><th>example</th><th>gives</th></tr>
<tr><td>${ex('2.0')}</td><td>stereo on ch 1–2</td></tr>
<tr><td>${ex('2.0*4')}</td><td>four pairs: 1–2, 3–4, 5–6, 7–8</td></tr>
<tr><td>${ex('5.1+2.0')}</td><td>5.1 on ch 1–6, stereo on 7–8</td></tr>
<tr><td>${ex('5.1+2.0*2')}</td><td>5.1 on 1–6, then pairs 7–8 and 9–10</td></tr>
<tr><td>${ex('1.0*8')}</td><td>eight mono programmes</td></tr>
</table>
<p><b>Rules.</b> The layout may use fewer channels than the flow has: the rest is not measured.
It may not use more: the meter refuses it. Empty: automatic (1 channel = 1.0, 2 = 2.0, more =
no programme). Click an example to use it.</p>`;


const TARGETS = [[-23, 'EBU R128 (-23 LUFS)'], [-24, 'ATSC A/85 (-24 LKFS)'], [-16, 'Streaming (-16 LUFS)'], [-14, 'Streaming (-14 LUFS)']];

export default {
  title: 'Loudness (R128)',
  defaults: { layout: '2.0', programme: 0, reference: -23, display: 'relative', scale: '9', history: 120, tolerance: 1 },
  fields: [
    {
      key: 'layout',
      label: 'Layout of the flow',
      type: 'text',
      list: [...LAYOUT_NAMES, '2.0*2', '2.0*4', '2.0*8', '5.1+2.0', '5.1+2.0*2'],
      help: LAYOUT_HELP,
      check: (v) => {
        const r = parseLayout(v);
        if (r.error) return { bad: true, text: r.error };
        if (!r.programmes.length) return { text: 'automatic: 1 channel = 1.0, 2 = 2.0, more = no programme' };
        const n = r.programmes.length;
        return { text: `${n} programme${n > 1 ? 's' : ''} on ${r.channels} channels: ${r.programmes.map((p) => `${p.name} ${chans(p)}`).join(', ')}` };
      },
    },
    {
      key: 'programme',
      label: 'Programme (the channels measured)',
      type: 'select',
      help: '<p>The programme this meter shows, from the layout above: change the layout to get other choices. Start, stop and reset act on this programme only; the others keep measuring.</p>',
      numeric: true,
      optionsFrom: {
        key: 'layout',
        options: (spec) => {
          const ps = programmesOf(spec);
          if (!ps.length) return [['0', 'the first (check the layout)']];
          return ps.map((p, i) => [String(i), `${p.name} · ${chans(p)}`]);
        },
      },
    },
    { key: 'reference', label: 'Target', type: 'select', options: TARGETS, help: '<p>The loudness the programme should have. 0 LU on the meter is this target; the numbers turn green within the tolerance, red above, blue below.</p>' },
    { key: 'display', label: 'Display', type: 'select', options: [['relative', 'Relative (LU)'], ['absolute', 'Absolute (LUFS)']], help: '<p><b>Relative:</b> LU from the target (0 = on target, −3 = 3 dB too quiet). <b>Absolute:</b> LUFS as measured.</p>' },
    { key: 'scale', label: 'Scale', type: 'select', options: [['9', 'EBU +9'], ['18', 'EBU +18']], help: '<p>The span of the bars and history (EBU Tech 3341). <b>+9:</b> −18 to +9 LU around the target, for programme near target. <b>+18:</b> −36 to +18 LU, for quiet or wide-ranging sources. Below the scale, a ▼ marks the bars and the level is written under the graph.</p>' },
    { key: 'tolerance', label: 'Tolerance (± LU)', type: 'number', help: '<p>How far from the target still counts as on target (the green band). R128 delivery: ±1 LU for live, ±0.5 LU for file-based (0.5).</p>' },
    { key: 'history', label: 'History (s)', type: 'number', help: '<p>The seconds of short-term (line) and momentary (faint) shown across the graph.</p>' },
  ],

  create(el, cfg) {
    el.classList.add('loudness');
    el.innerHTML = `
      <div class="ld-nums">
        <div class="ld-big"><span class="k">M</span><span class="v" data-v="m">-∞</span></div>
        <div class="ld-big"><span class="k">S</span><span class="v" data-v="s">-∞</span></div>
        <div class="ld-big main"><span class="k">I</span><span class="v" data-v="i">-∞</span></div>
        <div class="ld-row"><span class="k">LRA</span><span data-v="lra">-</span></div>
        <div class="ld-row"><span class="k">TP max</span><span data-v="tp">-∞</span></div>
        <div class="ld-row"><span class="k" data-v="name"></span><span data-v="dur"></span></div>
        <div class="ld-buttons">
          <button data-op="START" title="Start (resume) the measurement">▶</button>
          <button data-op="STOP" title="Stop (pause) the measurement">❚❚</button>
          <button data-op="RESET" title="Reset integrated, range and maxima">⟲</button>
        </div>
      </div>
      <div class="ld-graph"></div>`;
    const graph = canvasIn(el.querySelector('.ld-graph'));
    const ref = Number(cfg.reference ?? -23);
    const rel = cfg.display !== 'absolute';
    const tol = Number(cfg.tolerance ?? 1);
    const span = cfg.scale === '18' ? [-36, 18] : [-18, 9]; // LU around the target
    const unit = rel ? 'LU' : 'LUFS';
    const show = (lufs) => (Number.isFinite(lufs) && lufs !== null ? (rel ? lufs - ref : lufs) : null);
    const fmt = (lufs) => {
      const v = show(lufs);
      return v === null ? '-∞' : (rel && v > 0 ? '+' : '') + v.toFixed(1);
    };
    let p = null, lastAt = 0;
    const hist = []; // [t, short-term, momentary]
    const pIndex = Number(cfg.programme || 0);
    const b = bind(cfg, 'full', cfg.target?.kind === 'flow' ? cfg.layout || null : null, (f, v) => {
      if (f !== 'programmes' || !Array.isArray(v)) return;
      p = v[pIndex] || null;
      lastAt = performance.now();
      if (p) hist.push([lastAt / 1000, p.short_term, p.momentary]);
      const keep = Number(cfg.history || 120);
      while (hist.length && hist[0][0] < lastAt / 1000 - keep) hist.shift();
    });
    el.querySelectorAll('button[data-op]').forEach((btn) =>
      btn.addEventListener('click', () => {
        b.source?.command(btn.dataset.op, b.prefix, { programme: pIndex }).catch((e) => alert(e.message));
      }),
    );
    const set = (k, text, cls) => {
      const e = el.querySelector(`[data-v="${k}"]`);
      if (!e) return;
      e.textContent = text;
      if (cls !== undefined) e.className = `v ${cls}`;
    };
    const status = (lufs) => {
      const v = show(lufs);
      if (v === null) return '';
      const d = rel ? v : v - ref;
      return Math.abs(d) <= tol ? 'ok' : d > tol ? 'over' : 'under';
    };
    let t = theme();
    const themeTimer = setInterval(() => (t = theme()), 2000);

    return {
      frame() {
        if (!b.source) return note(el, 'No source: open the settings');
        const stale = performance.now() - lastAt > 2000;
        note(el, !p ? (b.source.status === 'open' ? 'waiting for loudness… (no programme? check the layout)' : `${b.source.label()}: ${b.source.status}`) : stale ? 'no data for 2 s' : '');
        if (p) {
          set('m', fmt(p.momentary), status(p.momentary));
          set('s', fmt(p.short_term), status(p.short_term));
          set('i', fmt(p.integrated), status(p.integrated));
          set('lra', p.lra === null ? '-' : `${p.lra.toFixed(1)} LU`);
          set('tp', `${fmtDb(p.max_true_peak_db)} dBTP`);
          el.querySelector('[data-v="tp"]').className = p.max_true_peak_db > -1 ? 'over' : '';
          const d = Math.floor(p.duration_s);
          set('name', `${p.name}${p.running ? '' : ' (stopped)'}`);
          set('dur', `${Math.floor(d / 3600)}:${String(Math.floor(d / 60) % 60).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`);
        }
        graph.draw((g, w, h) => {
          const barsW = 52, pad = 14;
          const y = (lu) => pad + (h - 2 * pad) * (1 - (Math.min(span[1], Math.max(span[0], lu)) - span[0]) / (span[1] - span[0]));
          g.font = `10px ${t.font}`;
          g.textBaseline = 'middle';
          // grid: the scale's marks, the target and its tolerance
          const step = span[1] - span[0] > 30 ? 6 : 3;
          for (let lu = span[0]; lu <= span[1]; lu += step) {
            g.fillStyle = t.faint;
            g.fillRect(barsW, y(lu), w - barsW, 1);
            g.fillStyle = t.dim;
            g.textAlign = 'right';
            g.fillText(rel ? (lu > 0 ? '+' : '') + lu : String(lu + ref), barsW - 30, y(lu));
          }
          g.fillStyle = t.ok;
          g.globalAlpha = 0.15;
          g.fillRect(barsW, y(tol), w - barsW, y(-tol) - y(tol));
          g.globalAlpha = 1;
          g.fillRect(barsW, y(0), w - barsW, 1);
          // M and S bars
          const bar = (x, lufs, label) => {
            const v = show(lufs);
            const lu = v === null ? span[0] : rel ? v : v - ref;
            g.fillStyle = t.track;
            g.fillRect(x, pad, 10, h - 2 * pad);
            g.fillStyle = lu > tol ? t.over : lu >= -tol ? t.ok : t.accent;
            g.fillRect(x, y(lu), 10, y(span[0]) - y(lu));
            if (v !== null && lu < span[0]) {
              // below the scale: a mark at its foot, not an empty bar
              g.fillStyle = t.accent;
              g.beginPath();
              g.moveTo(x, h - pad - 7);
              g.lineTo(x + 10, h - pad - 7);
              g.lineTo(x + 5, h - pad);
              g.fill();
            }
            g.fillStyle = t.dim;
            g.textAlign = 'center';
            g.fillText(label, x + 5, h - 5);
          };
          bar(barsW - 26, p?.momentary, 'M');
          bar(barsW - 13, p?.short_term, 'S');
          // history: short-term (line), momentary (faint)
          const keep = Number(cfg.history || 120);
          const now = performance.now() / 1000;
          const x = (ts) => barsW + 4 + (w - barsW - 8) * (1 - (now - ts) / keep);
          const line = (k, colour, width) => {
            g.strokeStyle = colour;
            g.lineWidth = width;
            g.beginPath();
            let on = false;
            for (const hpt of hist) {
              const v = show(hpt[k]);
              if (v === null) {
                on = false;
                continue;
              }
              const yy = y(rel ? v : v - ref);
              on ? g.lineTo(x(hpt[0]), yy) : g.moveTo(x(hpt[0]), yy);
              on = true;
            }
            g.stroke();
          };
          line(2, t.dim, 1);
          line(1, t.accent, 2);
          if (p && Number.isFinite(p.integrated) && p.integrated !== null) {
            const v = show(p.integrated);
            g.setLineDash([4, 4]);
            g.strokeStyle = t.fg;
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(barsW, y(rel ? v : v - ref));
            g.lineTo(w, y(rel ? v : v - ref));
            g.stroke();
            g.setLineDash([]);
          }
          g.fillStyle = t.dim;
          g.textAlign = 'right';
          g.fillText(`${unit} · ${keep} s`, w - 4, 7);
          // a programme quieter than the scale's foot reads as dead: say where it is
          const st = show(p?.short_term ?? p?.momentary);
          if (st !== null && (rel ? st : st - ref) < span[0]) {
            g.fillStyle = t.accent;
            g.textAlign = 'center';
            const at = `${(rel && st > 0 ? '+' : '') + st.toFixed(1)} ${unit}`;
            const hint = cfg.scale === '18' ? '' : ' · EBU +18 shows it';
            g.fillText(`▼ below the scale: ${at}${hint}`, barsW + (w - barsW) / 2, h - pad - 8);
          }
        });
      },
      destroy() {
        clearInterval(themeTimer);
        b.release();
        graph.destroy();
      },
    };
  },
};
