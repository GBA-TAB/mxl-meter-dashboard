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
