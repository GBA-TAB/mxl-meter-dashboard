# mxl-meter-dashboard

Dashboards of audio meters for the MXL / NMOS system: RTW-style meter instances (PPM, VU, K-system,
true peak), EBU R128 / ITU-R BS.1770 loudness, multichannel and immersive layout views, correlation
and goniometer, and the **audio grid** (streams × channels: presence and level), laid out freely,
any number of instances, kiosk mode for wall displays.

A client-side web app. It reads any source that follows the "command proxy" principles
(mxl-audiomixer `engine/PARAMETERS.md`: a self-describing `init` and one `{path, value}` wire
shape): the meter services (GBA-TAB/mxl-audio-meter), the audiomixers, and the bridges' and
gateways' BCP-008 monitors. It WATCHes only what its open dashboards show, and runs the
ballistics in the browser from decimated values.

Design: [mxl-audio-meter docs/METERING.md](https://github.com/GBA-TAB/mxl-audio-meter/blob/master/docs/METERING.md),
section 3. Status: not started (phase 3 of that design).
