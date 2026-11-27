# EnviroSense-Dust — digital twin

[![Live](https://img.shields.io/badge/live-envirosense--dust--twin.vercel.app-3f8fd0)](https://envirosense-dust-twin.vercel.app/)
[![Tests](https://img.shields.io/badge/tests-80%2F80-2f9e6b)](#verification)
[![Scenarios](https://img.shields.io/badge/scenarios-10%2F10-2f9e6b)](#ten-scenarios-all-asserted)

**A dust-monitored production atelier, rebuilt as an executable model: 3D plant, physics,
eight-state detector, operator console, MQTT backend and a trained forecast — all inspectable.**

[**Live demo**](https://envirosense-dust-twin.vercel.app/) · [Technical report (PDF)](docs/EnviroSense_Dust_Technical_Report.pdf) · [Demo script](docs/DEMO_SCRIPT.md)

![Supervisor view](docs/shots/16-supervisor-live.png)

---

## What it is

Eight optical dust nodes over three rooms, an extractor fan, one operable window, two doors and four
machine tools. The building is loaded from the team's own Blender export — 1,044 meshes, no
conversion — and every room is solved as a lumped mass and energy balance at one-minute resolution.
The sensors are simulated with their real non-idealities, and the same stream that would come off an
MQTT broker feeds a classifier, a console and a forecasting model.

Press a button and the plant reacts: the sash slides, the fan spins, the CNC arm swings, the room
cools, the dust thins, and the panel confirms the change **from plant state**, not from a promise.

> Labelled **simulated twin · not a measurement** wherever it appears. It reproduces the behaviour
> of the installation; it is not a calibration of it.

---

## Thirty seconds

```bash
npm install
npm run dev          # http://127.0.0.1:5173
```

Open it, set the speed to **60×**, and wait. At 09:20 a dust storm arrives outside; at 09:30 the
window opens by itself and the room starts filling. Press **Start extractor** and watch it clear.

Optional backend — MQTT, database and the forecast model:

```bash
npm run broker                            # aedes on 1883 + 9001
py/.venv/bin/python -m py.gateway.main    # ingest, detect, forecast
```

---

## What is modelled

| layer | detail | where |
|---|---|---|
| **psychrometrics** | Magnus saturation pressure, mixing ratio, dew point, enthalpy | `src/sim/psychro.js` |
| **weather** | solar position for 8 Nov at 37.27 °N, diurnal T (16.5 ± 4 K, max 15:00), wind gusts, rain, boundary-layer dust cycle, wet deposition | `src/sim/weather.js` |
| **airflow** | stack flow `(1/3)·Cd·A·√(2ghΔT/T̄)`, single-sided wind, doorway exchange, 0.3 ACH shell leakage, 0–1200 m³/h extractor | `src/sim/airflow.js` |
| **thermal** | lumped capacitance per room, UA from geometry, internal gains, sol-air roof gain, humidity as mixing ratio | `src/sim/thermal.js` |
| **dust** | `V·dC/dt = ΣQ·P·C_in − (Q_out + kV/3600)·C + G`, P = 0.8 outside / 1.0 through doors, k = 0.3 /h | `src/sim/dust.js` |
| **sensors** | SPS30 gain/offset/noise/packet loss with hygroscopic growth (×1.25 at 80 %, ×1.63 at 90 %), SHT31 noise and self-heating, reed debounce, quality flags, injected faults | `src/sim/sensors.js` |
| **detector** | 8 states, EWMA baselines (τ 60 min), 1-minute medians, report thresholds and hold times, evidence per event | `src/sim/detector.js` |
| **comfort** | 17–26 °C, 30–65 % RH, dew point, and a recommendation computed from *whether outside air would help* | `src/sim/engine.js` |
| **control** | manual buttons, or `auto` which runs the same rules and logs every decision with its reason | `src/sim/engine.js` |

### The eight states

`NORMAL` · `OUTDOOR_HIGH` · `INGRESS_RISK` · `INGRESS_OPEN` · `INGRESS_LEAK` · `INDOOR_SOURCE` ·
`RECOVERY` · `DATA_FAULT`

The panel lists the five conditions behind each classification — ordinal evidence, not a
probability. Above **90 % RH** the classifier suspends itself: a damp sensor is not a trustworthy one.

Key numbers: closed-room steady state **4.8 µg/m³**; extractor at 100 % → **~7 ACH**, τ ≈ **17 min**;
window open → **2.3–3.8 ACH**.

---

## Ten scenarios, all asserted

Every scenario runs 300 simulated minutes from 09:00 with a fixed seed, and `npm run check` asserts
its expected classification.

| # | scenario | expected |
|---|---|---|
| 1 | calm day, everything shut | nothing |
| 2 | storm outside, everything shut | leak or nothing |
| 3 | storm outside, window opens | ingress open |
| 4 | a machine starts indoors | indoor source |
| 5 | a sensor drops out | data fault |
| 6 | window open, clean air | nothing |
| 7 | indoor source while dust lingers outside | mixed |
| 8 | three openings during a long storm | ingress open |
| 9 | humid air at 94 % RH | data fault |
| 10 | heat swings and sensor drift, no dust | nothing |

![Scenario matrix](docs/shots/scenarios/contact-sheet.png)

---

## The forecast model

Trained on the **UCI Beijing Multi-Site Air Quality** dataset — 12 stations, 401,307 hourly rows —
and exported as plain JSON that both Python and the browser evaluate identically (**< 1e-6**).

| lead | model MAE | persistence MAE | gain |
|-----:|----------:|----------------:|-----:|
| 0.5 h | 5.07 | 5.03 | −0.04 |
| **1 h** | **9.80** | **10.07** | **+0.27** |
| 2 h | 15.91 | 16.30 | +0.40 |
| 3 h | 20.52 | 21.13 | +0.61 |
| 6 h | 30.23 | 31.94 | +1.70 |

A 30-minute target on hourly data is an interpolation, so persistence is near-oracle there. The
pipeline deploys the **shortest horizon that genuinely beats persistence** — and deploys nothing when
none does. In `model` mode the twin's outdoor boundary relaxes toward that forecast.

---

## Architecture

```
 three.js plant ──▶ Engine (psychro · weather · airflow · thermal · dust · sensors · detector)
       │                    │
       │                    └── 1 Hz frames ──▶ dashboard iframe (postMessage, allow-listed)
       │                                              │
       └──────────── actuators (sash, doors, fan, machines, laptop screen)
                                                      │ commands
                                                      ▼
                    MQTT ──▶ py/gateway ──▶ SQLite ──▶ events · alerts · forecast ──▶ panel
```

The browser and the gateway each run their own detector, on purpose: the JavaScript one drives the
screen, the Python one proves the logic is a specification rather than a UI artefact.

---

## Verification

| check | result |
|---|---|
| unit tests | **80 / 80** |
| scenario assertions | **10 / 10** |
| Python detector tests | **5 / 5** |
| model export vs sklearn | **parity ok** |
| Python vs JS model output | **< 1e-6** |
| MQTT round trip | tcp **1883** + ws **9001** |

```bash
npm test          # 80 unit tests
npm run check     # scenario assertions
npm run build     # static dist/
```

---

## Dashboard, in one table

| control | effect |
|---|---|
| window W1 | sash slides 0.82 m, λ 0.3 → ~2.3 /h, reed LED red/green |
| doors P1/P2 | leaf rises, interior openings 4.14 m² |
| extractor | blades spin, λ up to +3.3 /h, duct glows |
| machines P1–P4 | +800 W and +60 µg/m³/h each, arms and carriage move |
| wind / rain / dust event | resuspension, wet removal, injected episode |
| scenario · speed · pause | load S1–S10, 1×/10×/60×, freeze the clock |
| environment | boundary from physics, or from the trained forecast |
| auto | the plant runs the ingress and comfort rules, logging each decision |
| chart tabs | PM2.5 · temperature · humidity, each with its own scale |
| Dashboard / hide panel / Esc | zoomed supervisor view, collapse, leave |
| drag the panel edge | resize 420 px → 92 % of the window, remembered |

---

## Tech

`three.js 0.170` · `Vite 6` · vanilla JS modules (no framework) · hand-rolled canvas chart ·
`node --test` · MQTT (`mosquitto` / `aedes`, `paho-mqtt`) · SQLite · `scikit-learn` · Vercel

---

## Honest limits

- Single well-mixed zone per room — no stratification, no CFD.
- Airborne PM2.5/PM10 only; deposition is a simple term, not an inventory.
- The detector's thresholds are the report's untuned initial values; the comfort band is a workplace
  norm chosen here.
- The forecast is trained on Beijing data applied to a Bizerte twin — a plausible boundary
  condition, not a local forecast. The gain over persistence is real but modest.
- The deployed static site has no broker; the twin simulates fully and the chips read `gateway —`
  rather than inventing values.
- The 28 MB OBJ at 1,019 draw calls is the performance ceiling. It stays byte-identical to the source
  export because picking and every actuator resolve objects by name.

---

## Layout

```
src/sim/       psychro · weather · airflow · thermal · dust · sensors · detector · engine · scenarios
src/           scene · actuators · dustfx · bridge · model · main
src/dashboard/ panel · chart · styles
py/train/      dataset, training, export, parity, model card
py/gateway/    ingest · detector · model · publisher
tests/         80 tests + model parity fixture
scripts/       scenario checker · PDF builder · MQTT smoke test
docs/          report (PDF) · demo script · plan · screenshots
```
