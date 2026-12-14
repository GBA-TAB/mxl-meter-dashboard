// One meter's view (?source=<id>): the dashboard a meter's ui-meters control opens (IS-04, the
// global categories proposal §3). Built from the meter's init, never stored: a row per slot, its
// bars over all channels beside its loudness; a meter without slots shows its domain's flows.
// The operator keeps it only by saving it under a name.

import bars from './widgets/bars.js';
import loudness from './widgets/loudness.js';
import grid from './widgets/grid.js';

const ROW_H = 10;

/** The unsaved dashboard of `source` ({id, label}) from its `init`; `uid()` names the widgets. */
export function sourceDashboard(source, init, uid) {
  const slots = [...(init?.topology?.slots || [])];
  // the slots that read something first, in the meter's order otherwise
  slots.sort((a, b) => Number(!!b.active) - Number(!!a.active));
  const widgets = [];
  slots.forEach((s, i) => {
    const target = { kind: 'slot', id: s.id };
    const y = i * ROW_H;
    widgets.push({ id: uid(), type: 'bars', x: 0, y, w: 10, h: ROW_H, config: { ...bars.defaults, source: source.id, target } });
    // a slot is metered with the meter's own layout: the field only names the programmes here
    const layout = s.layout || loudness.defaults.layout;
    widgets.push({ id: uid(), type: 'loudness', x: 10, y, w: 14, h: ROW_H, config: { ...loudness.defaults, layout, source: source.id, target } });
  });
  if (!widgets.length) {
    widgets.push({ id: uid(), type: 'grid', x: 0, y: 0, w: 24, h: 16, config: { ...grid.defaults, source: source.id } });
  }
  return { title: source.label || source.id, widgets };
}
