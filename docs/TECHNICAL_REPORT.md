# EnviroSense-Dust — Technical Report

**Project:** digital twin of the AOTN EnviroSense-Dust installation, Phase 2
**Deliverable:** browser-native 3D twin + physics simulation + 8-state dust detector + operator
dashboard + MQTT telemetry backend + trained PM2.5 forecast model
**Live:** https://envirosense-dust-twin.vercel.app/
**Repository:** https://github.com/mejriahmednourallah/envirosense-dust-twin

---

## 1. Abstract

EnviroSense-Dust is an air-quality monitoring and control system for an industrial atelier: eight
optical dust nodes distributed over three rooms, an extractor fan, one operable window, two interior
doors and four machine tools. This project rebuilds that installation as an executable model. The
building is loaded from the team's own Blender export (1,044 meshes), the rooms are solved as lumped
mass and energy balances at one-minute resolution, the sensors are simulated with their real
non-idealities, and the same measurement stream that would come off an MQTT broker feeds an
eight-state classifier, an operator console and a trained forecasting model.

Everything is inspectable: the 3D plant, the numbers behind each classification, the raw telemetry
in SQLite, and the exported model as plain JSON.

> The twin is labelled **"simulated twin · not a measurement"** everywhere it appears. It reproduces
> the *behaviour* of the installation; it is not a calibration of it.

---

## 2. System overview

```
                    ┌──────────────────────────────────────────────┐
                    │  Browser (three.js 0.170, no framework)      │
                    │                                              │
  EnviroSense_Dust  │  index.html ── scene.js ── actuators.js       │
  _AOTN_Phase2.obj  │      │            (sash, doors, fan,         │
  (28 MB Blender    │      │             machines, laptop screen)   │
   export)  ────────┼──▶   │                                       │
                    │  main.js ── Engine (sim/*.js)  ── 5 s steps  │
                    │      │        psychro · weather · airflow    │
                    │      │        thermal · dust · sensors       │
                    │      │        detector · scenarios           │
                    │      │                                       │
                    │      └── postMessage bridge (v1, allow-list) │
                    │                    │                         │
                    │  dashboard.html (iframe) ── chart.js         │
                    │     evidence · tiles · chart · events ·      │
                    │     trust · control deck                     │
                    └───────────────────┬──────────────────────────┘
                                        │  aotn/bizerte/<node>/telemetry
                                        ▼
                    ┌──────────────────────────────────────────────┐
                    │  mosquitto / aedes  :1883 tcp · :9001 ws     │
                    └───────────────────┬──────────────────────────┘
                                        ▼
                    ┌──────────────────────────────────────────────┐
                    │  py/gateway  (paho-mqtt, SQLite)             │
                    │   ingest → data/gateway.db                   │
                    │   v2 detector per unit → aotn/…/events       │
                    │   alert classes         → aotn/…/alerts      │
                    │   trained forecast      → aotn/…/forecast    │
                    └──────────────────────────────────────────────┘
```

Two independent loops share one vocabulary:

- **Simulation loop** — 5 s physics steps in the browser, 1 Hz publishing to the panel, 0.34 s
  telemetry publishing.
- **Backend loop** — MQTT ingest into SQLite, a second implementation of the detector in Python,
  and the forecast model, all published back to the browser.

Keeping the two detectors separate is deliberate: the JavaScript one drives the screen, the Python
one proves the logic is a specification, not a UI artefact.

---

## 3. The physical model

### 3.1 Zones

| zone | volume | UA (envelope) | role |
|---|---|---|---|
| MAGASIN | 291.2 m³ | 140.8 W/K | warehouse, dock side |
| ATELIER | 364.0 m³ | 142.8 W/K | production floor, window W1 |
| BUREAU | 218.4 m³ | 112.0 W/K | office, supervisor desk |

Each zone is a single well-mixed node. That is enough for ingress logic and cheap enough to run at
60× real time in a browser; it is explicitly not CFD.

### 3.2 Psychrometrics

Standard Magnus/Tetens forms, evaluated in SI:

- saturation pressure `esat(T) = 610.94 · exp(17.625·T / (T + 243.04))`
- mixing ratio from relative humidity, and its inverse for display
- dew point, air density, and the water-vapour mass balance

Reference values used throughout: `esat(20 °C) = 2333.44 Pa`, `w(20 °C, 50 %) = 0.007246 kg/kg`.

### 3.3 Weather

Outdoor conditions are generated, not fetched:

- **temperature** — diurnal sinusoid with mean 16.5 °C and 4 K amplitude, damped by rain and wind
- **humidity** — mixing ratio following the diurnal cycle; optionally overridden (scenario 9)
- **solar elevation** — computed for the site and date (Bizerte, 8 November: **35.42°** at solar
  noon, declination −17.31°), which drives both the sky and the solar gain
- **wind** — Ornstein-like random walk with gusts, clamped to 0.2–8 m/s
- **rain** — Poisson onset, exponential decay of suspended dust
- **dust** — background, plus an injectable event that decays with a 4 h time constant, plus
  wind-driven resuspension above 2 m/s

### 3.4 Airflow

A small network: openings (W1 + two doors), the extractor, envelope infiltration and inter-zone
coupling. The stack effect is computed from the indoor/outdoor temperature difference — at ΔT = 5 K
the stack component is **0.1251 m³/s**, i.e. λ ≈ 1.24 h⁻¹. The extractor is rated **1200 m³/h**.

Consequences that the demo relies on:

| configuration | ACH | time constant |
|---|---|---|
| all shut | ~0.30 | τ ≈ 3.5 h (magasin) |
| window W1 open | ~2.3–3.8 | τ ≈ 15–26 min |
| extractor 100 % | ~7.0 | τ ≈ 17 min |

### 3.5 Thermal

Lumped energy balance per zone: envelope conduction (UA above), solar gain through glazing, internal
gains from lighting and machines, and ventilation/infiltration enthalpy exchange. Machines add heat
only when running. The integrator is explicit with a stability guard; the test suite checks that a
16,000-step run does not drift, and that day/night and window-open behaviour are physically right.

### 3.6 Dust

Mass balance per zone on PM2.5, with PM10 tied at 1.6×:

```
dC/dt = (ACH + λ_inf)·(C_outdoor − C_indoor) + S_machines − deposition − wet removal
```

Closed-room steady state with a typical outdoor level is **4.8 µg/m³**, which is the number the
panel shows when nothing is happening. Machines emit while running; rain removes; the extractor and
openings dilute.

---

## 4. The sensor model

Each node is an SPS30 (PM) plus an SHT31 (T/RH):

- **SPS30** — ±10 % reading plus absolute noise, 1-minute median used by the detector
- **hygroscopic bias** — optical sensors over-read in damp air. Above 60 % RH the model applies
  `1 + 0.9·((RH−60)/35)^2.3`, giving ≈ +25 % at 80 %, +64 % at 90 %, ≈ +90 % at 95 %
- **SHT31** — ±0.3 K / ±2 % RH
- **quality flags** — `TRUSTED`, `CAUTION`, `UNTRUSTED`, driven by RH > 90 %, boot mask, packet loss,
  stuck values, out-of-range and out-of-order samples, and a `fan-clean` window
- **fault injection** — `dropout`, `drift`, `stuck`, used by scenarios 5 and 10

Every reading the panel shows has passed through this layer; the `TRUSTED` badge is a conclusion,
not a decoration.

---

## 5. The detector

Eight states, one per node, evaluated once a minute:

`NORMAL · OUTDOOR_HIGH · INGRESS_RISK · INGRESS_OPEN · INGRESS_LEAK · INDOOR_SOURCE · RECOVERY · DATA_FAULT`

The decision uses an **uncertainty-aware upper bound** rather than fixed thresholds, so a margin
inherits the sensor's own noise instead of being tuned per installation:

| parameter | value | meaning |
|---|---|---|
| `outElev` | 15 µg/m³ | outdoor above its baseline |
| `outAboveIn` | 10 µg/m³ | outdoor above indoor (the driving condition) |
| `inElev` | 4 µg/m³ | indoor above its baseline |
| `trend` | 0.5 µg/m³ / 5 min | rising, as opposed to noisy |
| `openMemory` | 900 s | an opening counts for 15 min after it closes |
| `baselineTau` | 3600 s | slow baseline, so an event does not move its own reference |
| `faultMissing` | 12 min | silence becomes a fault |
| `faultExit` | 3 min | fault clears only after three good minutes |

The **evidence list** in the panel is exactly the five conditions the classifier evaluates — ordinal
levels, not probabilities, and labelled as such.

RH above 90 % suspends classification everywhere: a damp sensor is not a trustworthy one.

---

## 6. Comfort, and control that acts

Dust is not the only quantity that matters in the room, so temperature and humidity get their own
model with thresholds and consequences:

- band **17–26 °C**, **30–65 % RH**; dew point computed and displayed
- flags `hot`, `cold`, `humid`, `dry`
- a **recommendation** derived from whether outside air would help:
  - hot and outside cooler → *open the window*
  - hot and outside warmer → *extractor only* (opening would make it worse)
  - humid and outside drier → *ventilate*
  - humid and outside damper → *keep shut, run the extractor*
  - cold → *close, stop the extractor*

**Automatic control** (`auto: on`) turns those recommendations into the same commands an operator
would send, with one-minute evaluation and a precedence order:

1. **dust from outside** (open / risk / leak) → close W1, extractor 100 %
2. **indoor source** → stop the machines, extractor 100 %
3. **hot** → open W1 if it helps, otherwise extractor 60 %
4. **humid** → open W1 if it helps, otherwise extractor 100 %
5. **cold** → close W1, extractor off

Every decision is written to the timeline with its reason, prefixed `auto`, so the operator can
audit what the plant did on its own. Verified: scenario 4 with auto on stops machine P2 and raises
the extractor to 100 % within a minute of the source being classified.

---

## 7. Backend: MQTT, gateway, database

- **Broker** — mosquitto for the demo, `aedes` (Node) as a portable alternative, tcp 1883 + ws 9001
- **Telemetry** — the browser publishes one node at a time, outdoor reference every other message,
  ~3 Hz, topic `aotn/bizerte/<node>/telemetry`
- **Gateway** (`py/gateway`) — paho-mqtt client, SQLite at `data/gateway.db`, one detector instance
  per unit, publishes `events`, `alerts` (only actionable classes) and `forecast`
- **Clock** — the twin publishes *simulated* timestamps at up to 60× real time, so the gateway
  advances on its own step counter (one detector step per 2 s) rather than wall minutes. Hold times
  therefore stay meaningful at any simulation speed.
- **Durability** — the ingest thread and the detector loop each own a SQLite handle; a shared
  connection interleaves transactions and eventually fails to commit.

Verified end to end: 1,699+ telemetry rows across 9 nodes, ~19k detector events, 2,198 forecast rows
written while the page was live.

---

## 8. The forecast model

**Data.** UCI *Beijing Multi-Site Air Quality* (12 stations, hourly, 2013-03-01 → 2017-02-28),
401,307 usable rows. Downloaded by the training script itself; no manual step.

**Task.** Outdoor PM2.5, `h` hours ahead, from time of day, month, temperature, relative humidity,
dew point and three PM2.5 history terms (`pm25_now`, `pm25_lag1h`, `pm25_lag3h`).

**Horizon study.** Every horizon is scored against persistence on the same 80/20 chronological split:

| lead | model MAE | persistence MAE | gain | R² |
|-----:|----------:|----------------:|-----:|----:|
| 0.5 h | 5.07 | 5.03 | −0.04 | 0.985 |
| **1 h** | **9.80** | **10.07** | **+0.27** | **0.949** |
| 2 h | 15.91 | 16.30 | +0.40 | 0.874 |
| 3 h | 20.52 | 21.13 | +0.61 | 0.804 |
| 6 h | 30.23 | 31.94 | +1.70 | 0.626 |

A 30-minute target on hourly data is an interpolation, so persistence is near-oracle there and no
model can win; the pipeline therefore deploys the **shortest horizon that actually beats
persistence** — one hour — and deploys nothing if no horizon wins.

**Export.** `HistGradientBoostingRegressor` → `trees-v1` JSON (node keys `f/t/l/r/v`, `f = −1` for a
leaf, feature order stored in the file). One artefact, three consumers:

- `py/gateway/model.py` — Python evaluator
- `src/model.js` — browser evaluator
- `tests/fixtures/model-parity.json` — 20 held-out rows both must reproduce

Both agree to **< 1e-6**. In model mode the twin relaxes its outdoor level toward the forecast
(τ ≈ 100 s), so the boundary condition is genuinely model-driven — visible in the panel as
`environment: model`.

---

## 9. The 3D layer

- **Asset** — the team's Blender export, 1,044 meshes, 1,051 objects, loaded as OBJ + MTL with
  `OBJLoader`/`MTLLoader` (no conversion, so the asset stays byte-identical to the source)
- **Picking** — raycast against named meshes; selecting a unit moves the camera and tells the panel
- **Actuators** — window sash slides 0.82 m with the reed LED switching red/green; two door leaves
  rise into the wall; the extractor is built in code (the asset has none) with four blades, a shroud
  and a glowing duct; the two CNC arms swing and the lathe carriage slides while running
- **Dust FX** — 850 motes per room, opacity driven by concentration (`0.08 + 0.55·haze`)
- **Supervisor screen** — the desk laptop carries a live canvas: state, indoor/outdoor PM, T, RH and
  an `operator` / `auto` tag, redrawn 2.5×/s
- **Camera presets** — overview, magasin, atelier, bureau, window, outdoor, dashboard, supervisor
  (seated at the desk, looking at the wall board)
- **Performance** — 1,019 draw calls at 1,440 px is the ceiling of this machine; while the sheet is
  hidden the renderer call is skipped entirely, which keeps the zoomed dashboard smooth

---

## 10. The dashboard

An iframe over a versioned `postMessage` contract (12 → now 14 allowed command types, validated on
both sides). The panel is the operator's whole world: what is happening, why, what to do, and proof
that it worked.

### 10.1 Every control

| control | sends | what happens in the plant |
|---|---|---|
| **window W1 · open / close** | `window` | sash slides 0.82 m; ACH 0.3 → ~3; reed LED red/green |
| **door P1 / P2 · open / close** | `door` | leaf rises into the wall; zone coupling and ACH rise |
| **extractor fan slider** | `fan` | blades spin at the set speed; ACH up to ~7; duct glows |
| **machines P1–P4** | `machine` | CNC arm swings, carriage slides, heat and dust are emitted |
| **wind slider** | `weather` | resuspension above 2 m/s; convective cooling |
| **rain checkbox** | `weather` | wet removal of suspended dust; cooling |
| **inject dust event** | `weather` | adds an outdoor PM event that decays over ~4 h |
| **scenario** | `scenario` | loads S1–S10 from 09:00 with a fixed seed |
| **pause** | `play` | freezes the clock; actuators still animate |
| **1× / 10× / 60×** | `speed` | simulation time multiplier |
| **environment: physics / model** | `model` | weather boundary from physics, or from the trained forecast |
| **auto: off / on** | `auto` | the plant runs the comfort + ingress rules itself |
| **chart: PM2.5 / temperature / humidity** | local | switches the plotted quantity and its scale |
| **unit selector** | `focus` | selects a node in 3D |
| **camera tabs** | `camera` | nine preset viewpoints, including the supervisor's desk |
| **alert card buttons** | several | the actions that fix *that* state, confirmed from plant state |
| **Dashboard / hide panel / Esc** | local | zoomed supervisor view, collapse the panel, leave the zoom |
| **drag the left edge** | local | resizes the panel 420 px → 92 % of the window, remembered |

### 10.2 The operator loop

Alert → explanation with evidence → the actions that would fix it → **confirmation read back from
the plant state**, not assumed. If nothing changes within 5 s, the card says so.

### 10.3 Roles

- **normal view** — 3D plant on the left, panel docked on the right
- **supervisor view** — panel fills the window, the 3D sheet is hidden, a bar offers *◧ show 3D*
- **the wall board** and **the desk laptop** both carry the same numbers, so the twin can be read
  standing in the room or from the console

---

## 11. Scenarios

All ten run 300 simulated minutes from 09:00 with fixed seeds; each has an expected classification
that `scripts/check.mjs` asserts.

| # | name | what happens | expected | observed |
|---|---|---|---|---|
| 1 | calm day, all shut | nothing injected | none | NORMAL throughout |
| 2 | storm outside, shut | 09:20 outdoor PM → ~80 µg/m³ for 75 min, everything closed | leak or none | INGRESS_LEAK |
| 3 | storm outside, W1 opens | same storm, W1 open 09:30–09:48 | ingress open | INGRESS_OPEN within 5 min |
| 4 | machine starts indoors | CNC P2 runs 09:20–09:35, clean air outside | indoor source | INDOOR_SOURCE |
| 5 | sensor drops out | Unit_P1 silent for 20 min from 09:20 | fault | DATA_FAULT within 2 min |
| 6 | window open, clean air | W1 open from 09:10, no outdoor event | none | NORMAL |
| 7 | source on, dust outside | 09:20 storm, P2 runs 10:10–10:25 | mixed | INDOOR_SOURCE |
| 8 | three openings, long storm | 3 h storm; W1 + P1 + P2 open 09:40–11:10 | ingress open | INGRESS_OPEN |
| 9 | humid air, 94 % RH | W1 open 09:25, RH forced to 94 % 09:30–10:30 | fault | DATA_FAULT |
| 10 | heat swings, drift | ±6 K outdoor bias, slow drift on Unit_W1, no dust | none | NORMAL |

Each was run to its key minute and captured; the frames are in `docs/shots/scenarios/`.

---

## 12. Technologies

| layer | choice | why |
|---|---|---|
| 3D | three.js 0.170 | loads the existing OBJ directly, no pipeline conversion |
| build | Vite 6 | instant HMR while iterating on physics, static output for deployment |
| UI | vanilla JS, hand-rolled canvas chart | no framework, and the chart is testable with a stub 2D context |
| simulation | pure JS modules | deterministic, seedable, runnable in `node --test` without a DOM |
| tests | `node --test` (80) + scenario script (10) + unittest (5) | physics and detector logic are testable without a browser |
| messaging | MQTT (mosquitto / aedes), paho-mqtt | the protocol the real installation would speak |
| storage | SQLite | zero-config, one file, queryable during the demo |
| ML | scikit-learn, pandas, numpy | HistGradientBoosting + a JSON export small enough to ship to the browser |
| deploy | Vercel (static) | the twin is client-side; the backend is a process, not a function |

---

## 13. Deployment

The static site is the whole twin: `index.html`, `dashboard.html`, the bundled JS and the OBJ asset.
Vercel builds it from `main` on every push.

Two parts do **not** run there, by nature: the MQTT broker and the Python gateway are long-running
processes with a database. Without them the page still simulates fully and every button works; the
chips read `gateway —` and `forecast —` instead of inventing values.

The 28 MB OBJ is served as `text/plain` so the CDN compresses it. Measured on the deployed URL:
uncompressed it arrived at **177 kB/s, 160 s for 28.4 MB**, which left the page on *loading plant…*
for minutes; with `Content-Encoding: gzip` the same file transfers **5.34 MB in 5.4 s** and the twin
is interactive **14 s** after the first paint.

---

## 14. Verification

| check | result |
|---|---|
| unit tests | **80 / 80** |
| scenario assertions | **10 / 10** |
| Python detector tests | **5 / 5** |
| model export vs sklearn | **parity ok** (200 rows) |
| Python vs JS model evaluation | **< 1e-6** on 20 rows |
| MQTT round trip | tcp 1883 + ws 9001, both received |
| live pipeline | telemetry → SQLite → events → panel, forecasts written |
| operator action | confirmed from plant state, not assumed |
| supervisor view | 420 → 1440 px, 4 columns, Esc exits |

---

## 15. Annex A — data sources

| data | source | used for |
|---|---|---|
| PM2.5 + meteorology, hourly, 2013–2017 | UCI Machine Learning Repository, *Beijing Multi-Site Air Quality Data Set* (id 501), 12 stations, 401,307 rows | training and validating the forecast model |
| plant geometry | the team's Blender export `EnviroSense_Dust_AOTN_Phase2.obj` (1,044 meshes) | the 3D twin |
| envelope, volumes, opening areas | AOTN Phase 2 prototype report (Tables II–IV) | thermal and airflow models |
| detector thresholds, state definitions | AOTN Phase 2 prototype report (Table VI, Algorithm 1) | the classifier |
| solar geometry | computed for Bizerte, 8 Nov (declination −17.31°, elevation 35.42°) | solar gain and sky |
| psychrometric constants | standard Magnus/Tetens formulation | humidity, dew point, enthalpy |
| scenario definitions | this project (Table XI of the report, made executable) | S1–S10 |

Nothing is scraped at runtime. The only network call in the whole project is the training script
downloading the UCI archive once.

---

## 16. Annex B — file map

```
index.html                 3D shell, HUD, dock, supervisor bar
dashboard.html             the panel (iframe)
vercel.json                compression headers for the OBJ/MTL
src/main.js                wiring: loop, publish, bridge, panel width, keys
src/scene.js               loader, picking, camera presets, sky
src/actuators.js           sash, doors, fan, machines, laptop screen, OLEDs
src/dustfx.js              850 motes per room
src/model.js               browser evaluator for the exported model
src/bridge.js              postMessage contract + allow-list
src/sim/zones.js           geometry table
src/sim/psychro.js         humidity and dew point
src/sim/weather.js         outdoor conditions, events, rain, wind
src/sim/airflow.js         network, stack effect, ACH
src/sim/thermal.js         energy balance, solar
src/sim/dust.js            mass balance
src/sim/sensors.js         SPS30 + SHT31, quality flags
src/sim/detector.js        8 states, bounds, hold times
src/sim/engine.js          orchestration, comfort, auto control
src/sim/scenarios.js       S1–S10
src/dashboard/…            panel, chart, styles
py/train/…                 dataset, training, export, parity, model card
py/gateway/…               ingest, SQLite, detector, model, publisher
tests/…                    80 tests + parity fixture
scripts/check.mjs          scenario assertions
docs/…                     plan, demo script, this report, screenshots
```

---

## 17. Annex C — constants

| quantity | value |
|---|---|
| zone volumes | 291.2 / 364.0 / 218.4 m³ |
| zone UA | 140.8 / 142.8 / 112.0 W/K |
| stack flow at ΔT = 5 K | 0.1251 m³/s (λ 1.24 h⁻¹) |
| extractor | 1200 m³/h, τ ≈ 17 min |
| closed room | 0.30 ACH, τ ≈ 3.5 h |
| window open | 2.3–3.8 ACH |
| closed-room dust steady state | 4.8 µg/m³ |
| PM10 / PM2.5 ratio | 1.6 |
| comfort band | 17–26 °C, 30–65 % RH |
| RH classification limit | 90 % |
| simulation step | 5 s physics, 1 min detector, 1 Hz publish |
| model | trees-v1, 1 h lead, MAE 9.80, R² 0.949 |

---

## 18. Annex D — running it

```bash
npm install
npm run dev            # http://127.0.0.1:5173
npm test               # 80 unit tests
npm run check          # 10 scenario assertions
npm run broker         # optional MQTT broker (aedes, 1883 + 9001)
py/.venv/bin/python -m py.gateway.main   # optional gateway + forecast
py/.venv/bin/python py/train/train.py    # retrain and re-export the model
```

---

## 19. Limitations, stated plainly

- **Lumped zones** — one well-mixed node per room; no stratification, no CFD.
- **Airborne dust only** — no deposition or resuspension inventory beyond the simple terms.
- **Thresholds** — the detector's initial values are the report's, untuned; comfort thresholds
  (17–26 °C, 30–65 % RH) are workplace norms chosen here, not from the AOTN document.
- **Model transfer** — trained on Beijing data, applied to a Bizerte twin; it supplies a plausible
  boundary condition, not a local forecast. The gain over persistence is real but modest (2.7 % MAE
  at one hour, 5.3 % at six).
- **Deployed scope** — the static site has no broker and no gateway; those run locally.
- **Asset weight** — 28 MB, 1,019 draw calls. A GLB conversion would help; it must keep object
  names, because picking and every actuator resolve by name.
