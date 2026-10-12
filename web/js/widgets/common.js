// What the widgets share: a canvas that follows its box and the screen's pixel ratio, the theme's
// colours, and the binding of a widget to its source and target.

import { sourceById, prefixOf } from '../sources.js';

export function theme() {
  const css = getComputedStyle(document.documentElement);
  const v = (n) => css.getPropertyValue(n).trim();
  return {
    fg: v('--fg'), dim: v('--fg-dim'), faint: v('--line'), bg: v('--panel'), track: v('--track'),
    ok: v('--ok'), warn: v('--warn'), over: v('--over'), accent: v('--accent'),
    font: v('--font-mono') || 'monospace',
  };
}

/** A canvas filling `el`; `draw(ctx2d, width, height)` in CSS pixels. */
export function canvasIn(el) {
  const c = document.createElement('canvas');
  c.className = 'fill';
  el.appendChild(c);
  const g = c.getContext('2d');
  let w = 0, h = 0;
  const fit = () => {
    const r = el.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    w = Math.max(1, Math.floor(r.width));
    h = Math.max(1, Math.floor(r.height));
    c.width = w * dpr;
    c.height = h * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const ro = new ResizeObserver(fit);
  ro.observe(el);
  fit();
  return {
    canvas: c,
    draw(fn) {
      g.clearRect(0, 0, w, h);
      fn(g, w, h);
    },
    size: () => ({ w, h }),
    destroy() {
      ro.disconnect();
      c.remove();
    },
  };
}

/**
 * Binds a widget to its target: subscribes to its values and, for a flow, WATCHes it.
 * `onField(field, value)`; returns { source, prefix, release }.
 */
export function bind(cfg, mode, layout, onField) {
  const source = sourceById(cfg.source);
  const prefix = prefixOf(cfg.target);
  if (!source || !prefix) return { source, prefix, release() {} };
  const off = source.on(prefix, onField);
  const unwatch = cfg.target.kind === 'flow' ? source.watch(cfg.target.id, mode, layout) : () => {};
  return {
    source,
    prefix,
    release() {
      off();
      unwatch();
    },
  };
}

/** "1-4,7" -> [0,1,2,3,6] (0-based); empty: all `n`. */
export function channelList(spec, n) {
  const all = Array.from({ length: n }, (_, i) => i);
  if (!spec || !String(spec).trim()) return all;
  const out = [];
  for (const part of String(spec).split(',')) {
    const [a, b] = part.split('-').map((x) => parseInt(x, 10));
    if (Number.isNaN(a)) continue;
    for (let i = a; i <= (Number.isNaN(b) ? a : b); i++) if (i >= 1 && i <= n) out.push(i - 1);
  }
  return out.length ? out : all;
}

export function fmtDb(v, digits = 1) {
  return v === null || v === undefined || !Number.isFinite(v) ? '-∞' : v.toFixed(digits);
}

/** A message in the widget's box (no target, not connected...). */
export function note(el, text) {
  let n = el.querySelector(':scope > .note');
  if (!text) {
    n?.remove();
    return;
  }
  if (!n) {
    n = document.createElement('div');
    n.className = 'note';
    el.appendChild(n);
  }
  n.textContent = text;
}
