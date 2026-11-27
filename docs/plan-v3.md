# ADDENDUM — v3: detector v2, real MQTT, trained model (12 Nov 2026 report)

This section supersedes the earlier detector/MQTT sections of this plan. The v1 build proved the
3D + dashboard loop; the v2 report changes the *science*, so the software has to follow it.

## What the v2 report changes (read Section II, Table I, VIII, IX)

| # | v1 build (current) | v2 requirement | Consequence for this repo |
|---|---|---|---|
| 1 | source test = indoor > 30-min outdoor max + 5 | **16-corner model ensemble** upper bound `C_up`, started from the measured indoor level, plus a **rate test** | new `src/sim/bound.js`; Python mirror in the gateway |
| 2 | fixed margins 4 / 5 / 10 µg/m³ | **uncertainty-aware** `M(C) = z·√2·(u_off + u_g·C)` | thresholds become functions of concentration |
| 3 | RH gate at 95 % | **RH > 90 % at either sensor suspends classification** (80–90 % = CAUTION) | quality table + DATA_FAULT |
| 4 | no start-up/cleaning mask | **60 s start-up mask**, 30 s after cleaning, SPS30 status register | sensor model emits `st` and `mask` |
| 5 | INGRESS risk before open | order: fault → source → open → leak → risk → outdoor high → recovery | state machine order fixed |
| 6 | 6 scenarios, 120 min | **10 scenarios (S1–S10), 300 min, 3 conditions** | scenario table + check.mjs |
| 7 | dashboard: state + timeline | **evidence checklist "5 of 5" (ordinal, not a probability)** + model bound on the chart | dashboard section |
| 8 | local JS detector only | gateway process owns detection over **real MQTT** | Python gateway |

## MQTT topology (real broker, real clients)

Mosquitto is not installable here without root, so the broker is **aedes** (spec-compliant
MQTT 3.1.1/5 broker in Node): TCP `127.0.0.1:1883` for the Python gateway, WebSocket
`ws://127.0.0.1:8883` for the browser. Everything else — topics, QoS, retained, LWT — is the
report's.

```
browser sim (8 units + OUT)  --ws-->  brokers/broker.mjs (aedes)  --tcp-->  py/gateway (paho)
        aotn/bizerte/<node>/telemetry   QoS1          aotn/bizerte/events      QoS1
        aotn/bizerte/<node>/status      retained      aotn/bizerte/alerts      QoS1
                                                      aotn/bizerte/forecast    QoS1
                                                      aotn/bizerte/model       retained
```

Payload v2, exactly as Table V:

```json
{"v":2,"node":"indoor-P1","ts":"2026-11-27T09:30:05Z","seq":18231,
 "pm1":4.1,"pm25":5.0,"pm4":5.6,"pm10":5.8,"t":27.4,"rh":46.2,
 "open":0,"st":0,"q":"TRUSTED"}
```

The gateway answers on `aotn/bizerte/events` with `{"node","class","evidence":[5 bools],"c_up",
"co","ci","t"}` and on `.../forecast` with `{"pm25_30min","lo","hi","model","rmse"}`.

## Gateway (Python, `py/gateway/`)

* `paho-mqtt` client, QoS 1, clean session, LWT on every node topic.
* Schema validation (version, required keys, ranges); rejects out-of-order or duplicate `seq`.
* SQLite WAL: `telemetry(ts,node,pm25,pm10,t,rh,open,q,seq)` indexed on `(node,ts)`; `events`;
  `node_status`; `forecast`. 30-day retention, 1-min medians computed on read.
* Detector: verbatim port of Algorithm 1 + the annex code (`ensemble_bound`, `M_s`, `M_g`, `M_r`).
* Model: loads `py/train/model.json`, scores the last 3 h of telemetry, publishes a 30-min
  PM2.5 forecast + interval every minute.
* `--replay trace.json` re-runs a recorded median trace through the same detector for parity
  testing against the JS implementation.

## Model (Python, `py/train/`)

Data: **UCI 501 Beijing Multi-Site Air Quality** (12 stations, hourly, 2013–2017: PM2.5, PM10,
TEMP, PRES, DEWP, RAIN, WSPM, wind direction). Chosen because it is the closest public analogue
of what the SPS30+SHT31 pair measures (PM + T/RH + wind), is hourly like the gateway's medians,
and is free to download.

Features are **derivable from node telemetry alone**, so training and deployment cannot drift:

```
hour_sin hour_cos month_sin month_cos | TEMP  RH (from T/DEWP)  dewpoint | pm25_lag1h  pm25_lag3h
```

Target: `pm25_lead30` (PM2.5 30 minutes ahead).

* Train `HistGradientBoostingRegressor` (and Ridge as the portable baseline).
* Report MAE / RMSE / R² on a **time-ordered holdout** (last 20 % of the record) and per season.
* Export `model.json` in a tree format that both Python and JS evaluate
  (`{"format":"trees-v1","features":[…],"base":…,"trees":[{"nodes":[…]}]}`), plus
  `metrics.json` and `MODEL_CARD.md`.
* **Parity gate:** Python `predict()` vs the exported JSON vs the JS evaluator must agree to
  1e-6 on a fixed 20-row fixture, or the export is rejected (fall back to Ridge weights).

## Environment uses the model

The sim gets a `modelMode` switch (HUD + dashboard):

* **off** — outdoor PM from the physical weather model (current behaviour);
* **on** — outdoor PM follows the model forecast received on `.../forecast` (blended in over a
  10-minute ramp), so the 3D dust, the detector and the dashboard are all driven by the trained
  model. The dashboard shows `model · RMSE x µg/m³` next to the number so it is never mistaken
  for a measurement.

## Dashboard changes

1. **Dynamic unit list** — populate `#unit-sel` from `frame.units` (id + zone + state), rebuilt
   when the set changes. No hardcoded `UNITS`.
2. **Evidence checklist** — five ticks (outdoor above baseline, opening open, indoor rising,
   indoor within model bound, data trusted) and an ordinal `5 of 5`, never a percentage.
3. **Model bound on the chart** — dashed `C_up` series beside outdoor/indoor, as in Fig. 5.
4. **Gateway indicator** — `live · gateway` vs `live · local` vs `offline`, plus last event age.
5. **Forecast chip** — `30-min forecast 42 (28–61) µg/m³ · model trees-v1 · RMSE 18`.

## Screenshot matrix (the review artefacts)

`scripts/shots.mjs` drives a headless browser over:

* 7 camera presets × 8 detector states (overview, magasin, atelier, bureau, window, outdoor,
  dashboard × NORMAL … DATA_FAULT), forced through the engine's scenario/inject commands;
* 4 dashboard situations (no alert, alert open, action sent, action confirmed);
* 2 model modes (off/on) and 2 times of day (10:00, 22:00) for the night lighting;
* contact sheet assembled with PIL into `docs/shots/contact-sheet.png` plus the individual PNGs.

## Build order

| # | Task | Done when |
|---|---|---|
| V3-1 | broker + npm scripts | `npm run broker` accepts a paho publish and an mqtt.js publish |
| V3-2 | JS detector v2 (`bound.js`, uncertainty margins, RH gate, masks) + tests | S1–S10 assertions in `check.mjs` |
| V3-3 | sensor model: `st`, masks, RH 90 % gate | quality tests updated |
| V3-4 | training pipeline + export + parity gate | `py/train/metrics.json` written, parity test green |
| V3-5 | gateway: ingest, SQLite, detector, forecast, replay | `py/gateway` ingests 5 min of live telemetry into SQLite |
| V3-6 | browser MQTT publisher/subscriber | gateway receives every node; dashboard shows `live · gateway` |
| V3-7 | dashboard: dynamic units, evidence, bound, forecast chip | unit list follows `frame.units`; checklist ticks |
| V3-8 | model mode in the environment | forecast drives outdoor PM; dashboard says so |
| V3-9 | screenshot matrix + contact sheet | 56+ images, contact sheet reviewed |
