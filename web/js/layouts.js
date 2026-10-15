// Loudspeaker layouts in channel order (ITU-R BS.2051 positions, SMPTE / ITU order), as the meter
// knows them (mxl-audio-meter src/loudness/layout.rs): azimuth positive to the left, elevation up.

const s = (label, az, el = 0) => ({ label, az, el, lfe: false });
const lfe = () => ({ label: 'LFE', az: 0, el: -30, lfe: true });
const base51 = () => [s('L', 30), s('R', -30), s('C', 0), lfe(), s('Ls', 110), s('Rs', -110)];
const base71 = () => [s('L', 30), s('R', -30), s('C', 0), lfe(), s('Lss', 90), s('Rss', -90), s('Lrs', 135), s('Rrs', -135)];

export const LAYOUTS = {
  '1.0': [s('M', 0)],
  '2.0': [s('L', 30), s('R', -30)],
  '5.0': [s('L', 30), s('R', -30), s('C', 0), s('Ls', 110), s('Rs', -110)],
  '5.1': base51(),
  '7.1': base71(),
  '5.1.2': [...base51(), s('Ltm', 90, 45), s('Rtm', -90, 45)],
  '5.1.4': [...base51(), s('Ltf', 30, 30), s('Rtf', -30, 30), s('Ltr', 110, 30), s('Rtr', -110, 30)],
  '7.1.4': [...base71(), s('Ltf', 45, 30), s('Rtf', -45, 30), s('Ltr', 135, 30), s('Rtr', -135, 30)],
};

export const LAYOUT_NAMES = Object.keys(LAYOUTS);

/**
 * A layout spec as the meter reads it (mxl-audio-meter `layout::groups`): programmes in channel
 * order, `+` between them, `*N` (or `xN`) to repeat one. `{ programmes: [{ name, first, count }],
 * channels, error }`, `first` 0-based; an empty spec is automatic (no programmes, no error).
 */
export function parseLayout(spec) {
  const programmes = [];
  let first = 0;
  const text = String(spec || '').trim();
  if (!text) return { programmes, channels: 0, error: null };
  for (const raw of text.split('+')) {
    const item = raw.trim();
    const m = item.match(/^([^*x]+?)\s*(?:[*x]\s*(\d+))?$/);
    const name = m?.[1].trim();
    if (!item || !m) return { programmes, channels: first, error: `'${item}' is not a layout (a name, optionally *N)` };
    if (!LAYOUTS[name]) return { programmes, channels: first, error: `unknown layout '${name}': ${LAYOUT_NAMES.join(' ')}` };
    const times = m[2] ? Number(m[2]) : 1;
    if (times < 1) return { programmes, channels: first, error: `'${item}': repeat at least once` };
    for (let i = 0; i < times; i++) {
      programmes.push({ name, first, count: LAYOUTS[name].length });
      first += LAYOUTS[name].length;
    }
  }
  return { programmes, channels: first, error: null };
}

/** The programmes of a spec, or none when it is not valid. */
export function programmesOf(spec) {
  const p = parseLayout(spec);
  return p.error ? [] : p.programmes;
}
