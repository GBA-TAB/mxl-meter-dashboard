# mxl-meter-dashboard

Dashboards of audio meters for the MXL / NMOS system. You lay out any number of widgets on a grid
and save the dashboard on the server, where everyone who opens the page shares it. A kiosk mode
serves wall displays.

Design: [mxl-audio-meter docs/METERING.md](https://github.com/GBA-TAB/mxl-audio-meter/blob/master/docs/METERING.md),
section 3.

## Widgets

| Widget | What it shows | Meter mode |
|---|---|---|
| **Bar meters** | A bar per channel on a chosen scale, with ballistics and peak hold | overview; full for true peak |
| **Loudness (R128)** | The EBU-mode loudness meter (see below) | full, with the flow's layout |
| **Audio grid** | Every audio flow of a meter's domain as a row, each channel a cell lit by level | overview |
| **Speaker layout** | A programme's loudspeakers placed by azimuth and elevation, each lit by its level | overview |

- **Bar meter scales:**
  - digital peak (dBFS) and true peak (dBTP);
  - EBU, DIN, Nordic and BBC PPMs (IEC 60268-10);
  - VU;
  - K-20, K-14 and K-12.

  The PPM test marks and 0 VU sit at -18 dBFS (EBU R68).
- **Loudness (R128):**
  - momentary and short-term bars, integrated, loudness range and true-peak maximum;
  - relative (LU) or absolute (LUFS) against a target (R128 -23, A/85 -24, streaming -16 / -14);
  - EBU +9 or +18 scale;
  - a history of short-term and momentary;
  - start, stop and reset of the measurement;
  - the layout splits the flow into programmes (`2.0*4`: four pairs, `5.1+2.0`), and the
    Programme setting lists them by channels ("2.0 · ch 3–4");
  - a programme quieter than the scale's foot is marked there (▼ and its value), not drawn as an
    empty bar.
- **Audio grid:**
  - a filter picks flows by label: commas for any of several terms, `!` to leave some out
    (`!(2110 in), !music`);
  - two views: rows (a labelled row per flow) and tiles (a flow per tile, as wide as its channels,
    packed: a 2110 pool of 256 receivers at a glance);
  - hovering a cell names the flow and channel.
- **Speaker layout:** 1.0 to 7.1.4; the LFE is shown below the circle.

A widget meters a meter's slot (IS-05) or any audio flow of its domain, and the page asks the
meter only for what is on screen. The meters send values ten times a second, and the browser runs
the ballistics at the display's frame rate. See [web/js/scales.js](web/js/scales.js).

## Using it

- Pick a dashboard in the top bar, or make a **New** one.
- **Edit:**
  - **Add widget** adds a widget to the board;
  - drag a widget's title bar to move it, its corner to resize it;
  - ⚙ opens a widget's settings: the meter, what it meters, the scale, and so on;
  - **?** beside a setting opens its rules: the layout's grammar, the layout names with their
    channel order, and examples that fill the field when clicked;
  - a line under a typed setting reads it back ("2 programmes on 8 channels: 5.1 ch 1–6, 2.0 ch
    7–8") or names the mistake;
  - ✕ removes the widget.

  Changes are saved as you go.
- **Kiosk** opens the dashboard alone, without the bar: `?d=<name>&kiosk=1`.
- **One meter:** `?source=<id>` (a registry meter's id is its IS-04 Device id: the href of the
  meter's `urn:x-mxl:control:ui-meters/v1.0` control) opens a view of that meter alone, its bars
  and loudness per slot, titled with its label and not saved until **Save** names it; an unknown
  id says so above the usual dashboard.
- Phones show the widgets one under another.

## Server

`src/main.rs` (Rust, axum) serves the page and three things for it:

- **Sources** (`/api/sources`):
  - devices in the NMOS registry that advertise a meter feed (`urn:x-mxl:control:meter/v1`;
    mxl-audio-meter does since 2026-10-12);
  - plus fixed ones from `DASH_SOURCES`.
- **Relay** (`/ws/source/{id}`): one upstream connection per browser connection, frames passed
  through as they are.
  - A browser reaches meters on networks it cannot reach itself.
  - Each browser connection keeps its own WATCHes at the meter, released when it closes.
- **Dashboards** (`/api/dashboards[/{name}]`): JSON files in `DASH_DATA`.

| Setting | Default | |
|---|---|---|
| `DASH_PORT` | 5310 | |
| `DASH_REGISTRY` | `http://172.30.3.201` | the NMOS Query API base; `none`: no discovery |
| `DASH_SOURCES` | | fixed sources, `label=ws://host:port/ws;...` |
| `DASH_DATA` | `./data` | the dashboards |
| `DASH_WEB` | `./web` | the page |

## Running it

```
cargo run --release           # http://localhost:5310/
docker build -t mxl-meter-dashboard .
```

In the lab it runs on the host that holds the lab services, next to the router, at
`http://<host>:5310/`: mxl-stack `k8s/pipeline/services.sh` applies Intercom
`deploy/k8s/lab-services/meter-dashboard.yaml`, and `images.sh <host> mxl-meter-dashboard` builds
the image.

## Not yet

- Correlation meter and goniometer: they need a sample stream from the meter.
- BCP-008 status tiles: they need the router's or the devices' IS-12.
- The audiomixers as sources: their `init` has a different shape.
- Saved per user: dashboards are shared by everyone today.
