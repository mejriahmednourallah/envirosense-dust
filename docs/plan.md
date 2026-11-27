# ENVIROSENSE-DUST DIGITAL TWIN — IMPLEMENTATION PLAN (v2, realistic physics + live control)

`2026-11-27 · supersedes PLAN.md v1 (loader-only scope) · workspace: /home/ahmednour/Desktop/Mariem`

---

## 0. Goal

Build a browser digital twin of the EnviroSense-Dust plant: a three.js scene loaded from the
supplied Blender OBJ, driven by a **physically-plausible simulation** (diurnal weather, room
heat balance, humidity transport, dust mass balance, sensor error models, the report's 8-state
detector), where an **iframe dashboard both reads the state and changes the environment**
(opens the window, rolls the doors, spins an extractor fan, cuts machine load) fast enough to
watch the room clear out.

---

## 1. Current context and assumptions

### 1.1 What already exists

| Path | State |
|---|---|
| `/home/ahmednour/Desktop/Mariem/PLAN.md` | v1 plan (scope: loader + dashboard + bridge). **Superseded by this file**; delete it or keep as history. Nothing from it is built yet. |
| `/home/ahmednour/Desktop/Mariem/preview.png` | three.js screenshot of the loaded scene. |
| `/home/ahmednour/Desktop/Mariem/.hermes/plans/` | this plan. |
| Source asset | RAR extracted during planning to `/home/ahmednour/.hermes/cache/scratch/envirosense/src/` |

**No application code exists yet.** There is no `package.json`, no `node_modules`, no `src/`.
The implementer starts from an empty directory.

The extracted asset has **not** been copied into the workspace. First task copies it; the
extracted copy in the scratch dir may be pruned after 24 h, so copy it immediately.

### 1.2 Asset facts (measured, do not re-derive by guessing)

| Fact | Value |
|---|---|
| Files | `EnviroSense_Dust_AOTN_Phase2.obj` (28.4 MB), `.mtl` (31.6 KB), `.blend` (ignore) |
| Geometry | 299,827 vertices · 291,155 faces · **1,044 named meshes** · 312,077 triangles |
| Load in three.js r170 (OBJLoader + MTLLoader, local disk) | **1.8 s** |
| Bounds (Y-up, **metres**) | x −45…45 · y −0.43…17.34 · z −45…90 |
| Materials | flat `Kd` only, **zero `map_` lines** — no image textures anywhere |
| Picking | `raycaster` on a `Unit_P1_marker` centre returns `Unit_P1_marker` |
| Blender version in MTL header | 5.3.0 (irrelevant to three.js) |

Scene regions (all coordinates are x, y, z in metres):

| Region | Extent | Contents |
|---|---|---|
| Building shell | x −12.25…12.25, z −7.25…7.25, walls y 0…2.6, **south side cut away** (cutaway view) | `Slab`, `Wall_W`, `Wall_E`, `Wall_N_*`, `Floor_Magasin/Atelier/Bureau` |
| Magasin | x −12…−4, floor 8×14 m | `RackA_*`, `RackB_*`, pallets, drums, bags; units **W1–W4** |
| Atelier | x −4…6, floor 10×14 m | `CNC1/2`, `Tour`, `Presse`, `Etabli`, `Operateur_*`; units **P1–P4**; window **W1** |
| Bureau | x 6…12, floor 6×14 m | `Bureau_*`, `Superviseur_*`, **`Laptop_*` = gateway** at (9.6, 0.79, −1.3) |
| Window W1 | north wall z ≈ −7, x 1.45…3.35, y 0.8…2.3 | `W1_glass` 1.68×1.18, sliding sashes `W1_sash_L` (x 1.53) / `W1_sash_R` (x 3.27), `W1_ReedContact`, `W1_ReedMagnet`, `W1_ReedContact_LED` |
| Doorways | partitions at **x = −4** (`P1_south/north/lintel`, z 3.2…5.2) and **x = 6** (`P2_*`) | reveals only — **no door leaves exist**, the plan adds them |
| `Node_IN` | (0.6, 1.6, −4.5) on `Post_IN` | indoor reference unit |
| `Node_OUT` | (0.75, 1.57, −8.69) on `Post_OUT`, with sun shield | outdoor reference |
| Units | each **34** named sub-objects: `_SPS30 _SHT31 _ESP32 _OLED_screen _LED_R/G/A _Buzzer _coverage` (Ø4.6 m disc) `_marker` (0.18 m sphere at y 1.9) | `Unit_P1 (-3.1,·,3.0)` `P2 (4.0,·,2.9)` `P3 (5.35,·,2.2)` `P4 (-1.9,·,-3.8)` `W1 (-9.65,·,-2.8)` `W2 (-9.7,·,1.8)` `W3 (-7.0,·,-3.1)` `W4 (-4.9,·,2.2)` |
| Baked fake dashboard | `Dash_panel` (9.0, 3.3, −5.4) 5.6×3.6 m + 25 `Dash_*` children | **must be hidden** (`visible = false` on the `Dash_` prefix) or it contradicts the live panel |
| Presentation zone | z 45…90 | `Podium`, `EV_IN_*`, `EV_OUT_*`, `Leg_*`, `Flow_*`, `Banner_*`, `Scope_*` — **not navigated**, camera stays on the plant |

### 1.3 Environment

Node **v24.21.0**, npm 11.19.0, network to npm registry OK. Linux desktop, Chromium driven by
the Hermes browser tool for verification. No Blender installed (irrelevant — no conversion
step in this plan).

### 1.4 The physics source of truth

`AOTN_EnviroSense_Dust_Prototype_Report.pdf` §VIII (Eq. 1–3, Table VI, Table VII, Fig. 5) and
§IX-A (parameters). Every constant below comes from it or from the geometry in §1.2. Where this
plan goes beyond the report it says so (**[beyond report]**) and justifies it.

The report models **two nodes**; the scene has **eight indoor units plus one outdoor
reference**. Resolution: one detector instance per indoor unit, all sharing `Node_OUT`. The
physics runs per **room**, not per unit, so the 4 atelier units read the same air — which is
what a real installation would show.

---

## 2. Architecture

One deterministic simulation core (`src/sim/*`, no DOM, importable from Node) advances a single
state object in 5-second steps: weather → airflow network → room heat/humidity → dust, then
sensor models sample it and eight detectors classify it. A three.js view (`src/main.js`)
renders that state and applies actuator animations, and a separate `dashboard.html` in an
iframe reads frames and posts commands over `postMessage`; both ends touch nothing but the
state object, so the same command list can be replayed headlessly by `node --test`.

```
        ┌───────────── src/sim/engine.js (state, 5 s tick) ─────────────┐
        │ weather → airflow → thermal+humidity → dust → sensors → detector│
        └───────┬──────────────────────────────────────────┬───────────┘
  1 Hz frame    │                                          │ commands (window/door/fan/…)
        ┌───────▼────────┐                        ┌────────▼─────────┐
        │ src/main.js    │  postMessage (origin-  │ dashboard.html   │
        │ three.js view  │◄──── checked) ────────►│ + dashboard/*.js │
        │ + actuators.js │                        │ (iframe)         │
        └────────────────┘                        └──────────────────┘
```

Everything under `src/sim/` is ESM that runs unchanged in Node and in the browser. That is the
only architectural rule that matters: **if it can be wrong without looking wrong, it lives in
`src/sim/` and has a test.**

---

## 3. Module map

| File | Responsibility | Tested |
|---|---|---|
| `src/sim/prng.js` | seeded RNG (mulberry32) + gaussian | yes |
| `src/sim/psychro.js` | Magnus saturation pressure, w↔RH, dew point, air density | yes |
| `src/sim/weather.js` | solar position, outdoor T, wind, rain, outdoor PM | yes |
| `src/sim/zones.js` | room table (volume, UA, capacitance, exterior area) + entity→zone map | yes |
| `src/sim/airflow.js` | stack flow, single-sided wind flow, doorway flow, extractor | yes |
| `src/sim/thermal.js` | one step of T and humidity-ratio for a room | yes |
| `src/sim/dust.js` | one step of PM2.5 / PM10 for a room | yes |
| `src/sim/sensors.js` | SPS30/SHT31/reed models, fan-clean, faults, quality flags | yes |
| `src/sim/detector.js` | EWMA baselines, 8-state machine, hold times, event log | yes |
| `src/sim/scenarios.js` | S1–S6 as timed command scripts | yes |
| `src/sim/engine.js` | owns state, applies commands, ticks subsystems | yes |
| `src/bridge.js` | message constructors + inbound validator (both sides import) | yes |
| `src/scene.js` | OBJ load, materials, anchors, picking, camera presets | browser smoke |
| `src/actuators.js` | window sash, door leaves, extractor fan, coverage colours, OLED textures, wifi pulses, day/night lights | browser smoke |
| `src/main.js` | wires engine ↔ scene ↔ bridge, frame publisher | browser smoke |
| `dashboard.html` + `src/dashboard/*.js` | rebuilt dashboard + control deck | browser smoke |
| `scripts/check.mjs` | headless end-to-end assertions (the report's headline claims) | is the check |
| `tests/*.test.mjs` | unit tests, `node --test` | — |

---

## 4. Physical model specification

All SI inside `sim/`. Concentrations µg/m³, temperatures °C, humidity as **mixing ratio w
(kg water/kg dry air)** — never RH, RH is derived for display and for sensor quality flags.
Time `dt` in seconds; rates given per hour are divided by 3600 at use.

### 4.1 Rooms (`src/sim/zones.js`)

Derived from floor extents × 2.6 m height, exterior wall area from §1.2, U-values assumed for
an uninsulated masonry shell (`U_wall 0.7`, `U_roof 0.5`, `U_floor 0.4` W/m²K). Effective
capacitance = 5 × air capacity (building fabric + contents).

| Zone | Floor m² | V m³ | A_ext m² | UA W/K | C J/K | τ = C/UA |
|---|---|---|---|---|---|---|
| MAGASIN | 112 | 291.2 | 57.2 (W wall 36.4 + N wall 20.8) | 140.8 | 1.755e6 | 3.46 h |
| ATELIER | 140 | 364.0 | 24.0 (N wall 26.0 − window 2.0) | 142.8 | 2.195e6 | 4.27 h |
| BUREAU | 84 | 218.4 | 52.0 (E wall 36.4 + N wall 15.6) | 112.0 | 1.317e6 | 3.27 h |

`AIR_RHO = 1.2`, `CP = 1005`, `G = 9.81`, `P_ATM = 101325`.

### 4.2 Weather (`src/sim/weather.js`)

Simulated day: **8 November, day-of-year 312, latitude 37.27° N** (Bizerte), 24 h loop at
UTC+1, default start **09:00**.

- Solar declination `δ = −23.44° · cos(2π(312+10)/365)` = **−17.31°**; elevation from the
  standard hour-angle formula → **35.4° at 12:00**, negative before 06:45 and after 17:15.
  Sun direction feeds the DirectionalLight (§5.6) so the scene actually goes dark at night.
- Outdoor temperature `T_out = 16.5 + 4.0·cos(2π(h−15)/24) − 1.2·rain − 0.25·wind + bias`
  (max ≈ 20.5 °C at 15:00, min ≈ 12.5 °C at 03:00).
- Wind: slowly-varying 0.5–6 m/s (Ornstein–Uhlenbeck, τ = 3 h) + gusts (`1 + 0.35·gauss`,
  clamped). Rain episodes: Bernoulli per hour, intensity 0–6 mm/h.
- Outdoor PM2.5 `C_out = max(1, (12·bl + 0.9·max(0,wind−2)² + event) )`, with the
  boundary-layer factor `bl = 1 + 0.45·cos(2π(h−3)/24)` (night inversion 1.45 → afternoon
  0.55) and per-step wet deposition `C ·= exp(−0.18·rain·dt_h)`. Outdoor PM10 = 1.6 × PM2.5.
- `event` is a commanded injection (`{type:'weather', pmEvent: 80, hours: 0.75}`) — this is how
  scenarios S2/S3 create a dust episode.

### 4.3 Airflow network (`src/sim/airflow.js`)

Nodes: EXT, MAGASIN, ATELIER, BUREAU. Openings:

| Opening | Type | Area m² | Height m | Cd |
|---|---|---|---|---|
| W1 window | exterior, sliding | 0.99 (0.84 open × 1.18) when open | 1.18 | 0.6 |
| P1 door | interior magasin↔atelier | 4.14 (1.8 × 2.3) when open | 2.3 | 0.6 |
| P2 door | interior atelier↔bureau | 4.14 when open | 2.3 | 0.6 |
| shell leakage | exterior | — | — | λ 0.3 /h (**report Table** §IX-A) |
| extractor | atelier→EXT, mechanical | 0–1200 m³/h, default 1200 | — | — |

Flow per opening, direction from the temperature difference:

```
Q_stack = (1/3)·Cd·A·√(2·g·h·|ΔT| / T̄)          buoyancy, T̄ = 290 K
Q_wind  = 0.1·A·U                                single-sided ventilation [beyond report]
Q_open  = √(Q_stack² + Q_wind²)                  m³/s
```

Checks: W1 open with ΔT = 5 K → 450 m³/h stack, 713 m³/h wind at 2 m/s, **842 m³/h total =
λ 2.3 /h for the atelier** (report assumes λ_open = 3.0 — same order, and it is now a function
of the weather instead of a constant). Door P1 open at ΔT = 3 K → ≈ 1,050 m³/h between the two
rooms, i.e. the warehouse breathes through the workshop.

Interior doors are modelled **bidirectionally** (symmetric exchange, direction of net flow from
sign of ΔT). Exterior openings admit dust with penetration `P = 0.8` (report §IX-A); interior
doorways transport whatever the source room has (`P = 1`).

### 4.4 Heat and humidity (`src/sim/thermal.js`)

Per room, explicit Euler at `dt = 5 s` (stable: smallest τ after the extractor is
`C/(UA + ρcp·0.33) ≈ 1,900 s`, i.e. 380× dt):

```
C·dT/dt = UA·(T_out − T) + ρ·cp·Σ(Q_in·(T_in − T)) + Q_int + Q_solar
V·ρ·dw/dt = Σ(Q_in·ρ·(w_in − w)) + ṁ_gen − condensation
```

- `Q_int`: machines 800 W each when running × duty, people 100 W each, lighting 5 W/m² during
  06:00–20:00. Atelier with two CNCs cycling ≈ 1.1 kW → **+8 K** above outdoor when closed.
- `Q_solar`: sol-air term on opaque envelope only,
  `U·A_ext·(α·I_roof/23)` with `α = 0.6`, `I_roof = 700·sin(elev)` W/m² — the north window gets
  no direct sun (correct for 37° N), so sunlight enters the model as roof gain, not glare.
- `ṁ_gen`: 50 g/h per person present (bureau, 08:00–18:00).
- Condensation: if `w > w_sat(T)` clamp to saturation (and note it in the frame as
  `condensing: true`); no latent-heat feedback (documented simplification).

Effect the user will actually see: open W1 on a cold evening → atelier T falls toward outdoor
with τ ≈ 25 min, **RH rises even though no water was added** (w constant, T falling) → the
quality flag flips to CAUTION/UNTRUSTED, exactly the report's §VIII-B behaviour.

### 4.5 Dust (`src/sim/dust.js`)

Report Eq. (1) per room, plus inter-room transport:

```
V·dC/dt = Σ(Q_in·P_in·C_in) − (ΣQ_out + k·V/3600)·C + G
```

`k = 0.3 /h` (report), `P = 0.8` on shell infiltration and W1, `P = 1` through doors.
Sources `G` (µg/s): each active machine 60 µg/m³/h × V/3600 (report §IX-A "indoor source
150 µg/m³/h for 15 min" is the single-source case; per machine we use 60 so two machines
cycling reproduce it). PM10 = PM2.5 × 2.2 for machining, × 1.6 outdoors; the detector only ever
uses PM2.5 (report Table I revision 2).

Closed-room checks: `C_ss = λ·P·C_out/(λ+k) = 4.8 µg/m³` at `C_out = 12`. Extractor at
1200 m³/h → λ 3.3 /h → decay time constant 17 min, i.e. **the room clears in ~35 min** —
visible at 60× speed in 35 s of wall clock.

### 4.6 Sensors (`src/sim/sensors.js`)

| Model | Behaviour |
|---|---|
| SPS30 | `C_meas = C·(1+gain)·hygro(RH) + offset + noise`, `gain ~ N(0, 0.05)`, `offset ~ N(0, 1 µg/m³)`, `noise ~ N(0, 0.6 + 0.02·C)`, 0.3 % packet loss. `hygro(RH) = (1 − RH/100)^−0.28` above 40 % RH (hygroscopic growth — the physical reason the report refuses to trust high-RH samples). |
| fan-clean | every 7 days at 02:00 for 10 s: samples are marked `unreliable` and the detector skips them (report Table I rev. 7). Demo shortcut: trigger with a command `{type:'fanClean'}` so it can be shown. |
| SHT31 | `T ± N(0, 0.3)`, `RH ± N(0, 2)`; **self-heating +0.35 K** when the SPS30 fan has been running (the unit is small), reduced to +0.1 K for `Node_OUT` (shielded, upwind). |
| reed switch | 50 ms debounce; state change published within 2 s (report R3). |
| faults | `dropout` (no frames for N min), `stuck` (variance < 0.05 over 60 s), `out_of_range`, `out_of_order`. Injected by command, used by S5. |
| quality | Table VI verbatim: TRUSTED 10–40 °C, 20–80 %RH, outside fan-clean, sequence continuous; CAUTION 80–95 %RH or fast RH change or first 30 s or temperature in rated-but-not-recommended range; UNTRUSTED RH > 95 %, temp outside rated, checksum error, missing/stuck ≥ 60 s, out-of-order. |

### 4.7 Detector (`src/sim/detector.js`)

Report Algorithm 1 + Table VII, evaluated every **60 s** on 1-min medians of PM2.5.

Thresholds: `outElev 15`, `outAboveIn 10`, `inElev 4`, `trend 0.5 per 5 min`, `srcMargin 5`
over the 30-min outdoor max, `openMemory 15 min`, baseline EWMA τ = 60 min (updated only in
NORMAL), hold times `NORMAL 3 min, OUTDOOR HIGH 1, INGRESS RISK 30 s, INGRESS OPEN 1,
INGRESS LEAK 3, INDOOR SOURCE 1, RECOVERY 2, DATA FAULT 1`.

Decision order (report Fig. 5 + Algorithm 1, ambiguity resolved and documented):

```
fault = untrusted ≥ 60 s                       → DATA_FAULT
src   = rise ∧ C_in > max(C_out, 30 min) + 5   → INDOOR_SOURCE
        rise ∧ high ∧ opened                   → INGRESS_OPEN
        high ∧ window currently open           → INGRESS_RISK
        rise ∧ ¬opened                         → INGRESS_LEAK
        high                                   → OUTDOOR_HIGH
        C_in − baseline_in > 1.5               → RECOVERY
        else                                   → NORMAL
```
`high = C_out − baseOut > 15 ∧ C_out > C_in + 10`, `rise = C_in − baseIn > 4 ∧ ΔC(5 min) > 0.5`,
`opened = open ∨ (t − lastOpen) < 15 min`. Every state change writes an event with the values
and timestamps that caused it (report §VIII-D: evidence, not proof).

### 4.8 Actuators (the dashboard's levers)

| Command | Physics | Visual |
|---|---|---|
| `window {open}` | W1 area 0/0.99, λ atelier 0.3 → ~2.3 /h | `W1_sash_R` slides −0.82 m in x over 0.6 s; `W1_ReedContact_LED` green→red; glass tints |
| `door {id:'P1'\|'P2', open}` | interior opening 0/4.14 m² | added roller leaf translates +2.3 m in y |
| `fan {pct}` | extractor 0–1200 m³/h, λ +0…3.3 /h | added 4-blade fan spins at 6 rev/s × pct/100; duct ring glows |
| `machine {id, on}` | +800 W, +60 µg/m³/h | `CNC1_arm` / `Tour_carriage` oscillate |
| `weather {wind, rain, pmEvent, Tbias}` | weather state | rain dims the sun light; wind sways the trees (`Tree*_crown` rotation z) |
| `scenario {id}` | restart with a script | — |
| `speed {x}` | 1× / 10× / 60× | — |

---

## 5. Interaction contract (`src/bridge.js`)

Single channel, origin-checked, `v` versioned, ids == object-name prefixes so nothing needs a
translation table.

**iframe → 3D** (validated by `parseInbound`, unknown types dropped):

| type | payload | effect |
|---|---|---|
| `hello` | — | dashboard ready; 3D starts publishing |
| `focus` | `{id}` | camera flies to that entity |
| `window` | `{open}` | W1 actuator |
| `door` | `{id:'P1'\|'P2', open}` | door actuator |
| `fan` | `{pct}` | extractor 0–100 |
| `machine` | `{id:'P1'..'P4', on}` | machine load |
| `weather` | `{wind?, rain?, pmEvent?, Tbias?}` | weather override |
| `scenario` | `{id:'S1'..'S6'\|'live'}` | restart |
| `play` / `speed` | `{on}` / `{x}` | time control |
| `camera` | `{preset}` | `overview·magasin·atelier·bureau·window·outdoor·dashboard` |
| `inject` | `{fault:'dropout'\|'stuck'\|'fanClean', target, minutes}` | fault injection |

**3D → iframe**, 1 Hz `frame`:
`{v, type:'frame', t, hour, scenario, speed, playing, weather:{Tout,wOut,wind,rain,pm25Out,sunEl}, zone:{id,T,rh,pm25,pm10,condensing}, unit:{id,pm25,pm10,T,rh,open,quality,flags[],detector:{state}}, units:[…8 summaries], events:[…], series:{t[],out[],in[]}}`

Message dispatch lives in **one** place per side; no `eval`, no shared globals, no touching
`parent.document`.

---

## 6. Task list

**Protocol for every task below** (call it the cycle; do not skip it):

1. Write the test file first, exactly as given.
2. Run the command → it must fail (`ℹ fail 1` or `ERR_MODULE_NOT_FOUND`).
3. Write the implementation.
4. Run the same command → `ℹ pass N`, `ℹ fail 0`.
5. `git add -A && git commit -m "<message from the task>"`.

Commands assume cwd `/home/ahmednour/Desktop/Mariem/prototype`.

---

### M0 — Scaffold, asset, scene (T1–T7)

#### T1 — Repo + toolchain
```bash
cd /home/ahmednour/Desktop/Mariem && mkdir -p prototype && cd prototype
git init -q
npm init -y
npm pkg set type=module name=envirosense-twin private=true
npm i three@0.170.0
npm i -D vite@6
npm pkg set scripts.dev="vite" scripts.build="vite build" scripts.test="node --test tests/" scripts.check="node scripts/check.mjs"
printf 'node_modules\ndist\n' > .gitignore
```
Expected: `npm i` prints `added N packages`; `npm pkg get scripts` shows all four scripts.
Commit: `m0: scaffold`.

#### T2 — Asset in place
```bash
mkdir -p public/assets
cp /home/ahmednour/.hermes/cache/scratch/envirosense/src/EnviroSense_Dust_AOTN_Phase2.{obj,mtl} public/assets/
ls -l public/assets
```
Expected: `EnviroSense_Dust_AOTN_Phase2.obj` **28435016** bytes, `.mtl` **31606** bytes.
Commit: `m0: asset`.

#### T3 — `vite.config.js` with two HTML entries
```js
// vite.config.js
import { defineConfig } from 'vite';
export default defineConfig({
  server: { port: 5173, open: false },
  build: { target: 'es2022', rollupOptions: { input: { main: 'index.html', dashboard: 'dashboard.html' } } },
});
```
Verify: `npx vite build --emptyOutDir` errors only about the missing `index.html`.
Commit: `m0: vite config`.

#### T4 — `src/sim/zones.js` (table + entity map). **Test first.**

`tests/zones.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { ZONES, ENTITIES, entityOf, zoneOf } from '../src/sim/zones.js';

test('volumes and UA come from the floor geometry', () => {
  assert.equal(ZONES.ATELIER.V, 364);
  assert.equal(ZONES.MAGASIN.V, 291.2);
  assert.equal(ZONES.BUREAU.V, 218.4);
  assert.ok(Math.abs(ZONES.ATELIER.UA - 142.8) < 0.01);
});
test('every unit maps to a room', () => {
  for (const id of ['Unit_P1','Unit_P2','Unit_P3','Unit_P4']) assert.equal(zoneOf(id), 'ATELIER');
  for (const id of ['Unit_W1','Unit_W2','Unit_W3','Unit_W4']) assert.equal(zoneOf(id), 'MAGASIN');
  assert.equal(zoneOf('Node_OUT'), 'EXT');
  assert.equal(zoneOf('Laptop'), 'BUREAU');
});
test('entityOf resolves prefixes and rejects furniture', () => {
  assert.equal(entityOf('Unit_P1_SPS30'), 'Unit_P1');
  assert.equal(entityOf('W1_ReedContact'), 'W1');
  assert.equal(entityOf('Node_OUT_shield_l2'), 'Node_OUT');
  assert.equal(entityOf('Slab'), null);
  assert.equal(entityOf('Dash_panel'), null);
});
```
```bash
node --test tests/zones.test.mjs
# ℹ fail 2  (module not found)
```

`src/sim/zones.js`
```js
// Room constants derived from the Blender scene's floor extents x 2.6 m ceiling.
const AIR_RHO = 1.2, CP = 1005;
const cap = (V) => 5 * AIR_RHO * CP * V;          // fabric + contents, see plan §4.1
export const ZONES = {
  MAGASIN: { id:'MAGASIN', V:291.2, Afloor:112, Aext:57.2, UA:140.8, C:cap(291.2), lightW:(h)=> (h>6&&h<20 ? 5*112 : 0) },
  ATELIER: { id:'ATELIER', V:364.0, Afloor:140, Aext:24.0, UA:142.8, C:cap(364.0), lightW:(h)=> (h>6&&h<20 ? 5*140 : 0) },
  BUREAU:  { id:'BUREAU',  V:218.4, Afloor:84,  Aext:52.0, UA:112.0, C:cap(218.4), lightW:(h)=> (h>6&&h<20 ? 5*84  : 0) },
};
export const ZONE_IDS = Object.keys(ZONES);

export const ENTITIES = {
  Unit_P1:{kind:'unit', zone:'ATELIER'}, Unit_P2:{kind:'unit', zone:'ATELIER'},
  Unit_P3:{kind:'unit', zone:'ATELIER'}, Unit_P4:{kind:'unit', zone:'ATELIER'},
  Unit_W1:{kind:'unit', zone:'MAGASIN'}, Unit_W2:{kind:'unit', zone:'MAGASIN'},
  Unit_W3:{kind:'unit', zone:'MAGASIN'}, Unit_W4:{kind:'unit', zone:'MAGASIN'},
  Node_OUT:{kind:'node', zone:'EXT'}, Node_IN:{kind:'node', zone:'ATELIER'},
  W1:{kind:'opening', zone:'ATELIER'}, Laptop:{kind:'gateway', zone:'BUREAU'},
};
const PREFIXES = Object.keys(ENTITIES).sort((a, b) => b.length - a.length);
export function entityOf(name) {
  const hit = PREFIXES.find((p) => name === p || name.startsWith(p + '_'));
  return hit ?? null;
}
export const zoneOf = (id) => ENTITIES[id]?.zone ?? null;
```
```bash
node --test tests/zones.test.mjs      # ℹ pass 3  ℹ fail 0
```
Commit: `sim: zones and entity map`.

#### T5 — three.js loader + `index.html` (no unit test; browser verification)

`index.html`
```html
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>EnviroSense-Dust · digital twin</title>
<link rel="stylesheet" href="/src/app.css"></head>
<body>
  <canvas id="view"></canvas>
  <header id="hud">
    <strong>EnviroSense-Dust</strong><span id="clock">09:00</span>
    <span id="state-chip">NORMAL</span>
    <nav id="presets"></nav>
    <button id="dock-toggle" aria-expanded="true">Dashboard</button>
  </header>
  <iframe id="dash" src="/dashboard.html" title="EnviroSense dashboard"></iframe>
  <script type="module" src="/src/main.js"></script>
</body></html>
```

`src/scene.js` (complete):
```js
import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { entityOf } from './sim/zones.js';

export const HIDDEN_PREFIXES = ['Dash_'];

export async function loadScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0e13);
  scene.fog = new THREE.Fog(0x0b0e13, 60, 130);

  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
  camera.position.set(16, 10, 15);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.2, 0);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;      // never below the floor
  controls.minDistance = 3; controls.maxDistance = 55;

  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(10, 16, 8);
  scene.add(sun, new THREE.HemisphereLight(0xbfd4ff, 0x2a2f38, 1.2));

  const mtl = new MTLLoader().load('/assets/EnviroSense_Dust_AOTN_Phase2.mtl');
  mtl.preload();
  const root = await new OBJLoader().setMaterials(mtl)
    .loadAsync('/assets/EnviroSense_Dust_AOTN_Phase2.obj');

  const picks = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.frustumCulled = true;
    if (HIDDEN_PREFIXES.some((p) => o.name.startsWith(p))) o.visible = false;
    const id = entityOf(o.name);
    if (id) picks.push(o);
  });
  scene.add(root);

  const anchors = new Map();                     // id -> Vector3 (marker, fallback bbox centre)
  for (const id of new Set(picks.map((o) => entityOf(o.name)))) {
    const marker = root.getObjectByName(`${id}_marker`) ?? root.getObjectByName(`${id}_base`);
    anchors.set(id, new THREE.Box3().setFromObject(marker ?? picks.find((o) => entityOf(o.name) === id))
      .getCenter(new THREE.Vector3()));
  }
  return { renderer, scene, camera, controls, root, picks, anchors, sun };
}
```
`src/main.js` for this task only:
```js
import { loadScene } from './scene.js';
const app = await loadScene(document.querySelector('#view'));
window.__app = app;
app.renderer.setAnimationLoop(() => { app.controls.update(); app.renderer.render(app.scene, app.camera); });
```
Verify (browser tool, dev server in a background terminal):
```bash
npm run dev          # background=true
```
```
new_tab('http://localhost:5173'); poll js('!!window.__app'); then
js("", ...) → window.__app.root.children.length, count meshes, count picks
```
Expected in the probe: **1044 meshes loaded, 25 of them `Dash_*` hidden → 1019 visible**, and
`picks.length === 352` (8 units × 34 + `Node_OUT` 35 + `Node_IN` 28 + `W1` 13 + `Laptop` 4;
groups without faces make the object count 1,051 while meshes are 1,044 — trust the mesh count),
`app.anchors.get('Unit_P1')` is a Vector3 within 0.1 m of `(-3.1, 1.9, 3.0)`, and a screenshot showing the
plant from (16,10,15) looking at the origin. If the screenshot is a grey slab, the camera target
is wrong — target the **building** bbox, not the scene bbox (which extends to z 90 for the
exhibition area).
Commit: `scene: load OBJ, hide baked dashboard, resolve anchors`.

#### T6 — `src/actuators.js` day/night lighting
```js
import * as THREE from 'three';
import { solarDirection } from './sim/weather.js';

const DAY = new THREE.Color(0xfff3e0), DUSK = new THREE.Color(0xffa257), NIGHT = new THREE.Color(0x2a3b6b);

export function applySky({ sun, hemi, scene, hour, doy = 312, rain = 0 }) {
  const d = solarDirection(doy, hour);
  const s = Math.max(0, Math.sin(d.el));
  sun.position.set(d.x * 30, Math.max(2, d.y * 30), d.z * 30);
  sun.intensity = 3.0 * s * (1 - 0.6 * Math.min(1, rain / 4));
  sun.color.copy(DUSK).lerp(DAY, Math.min(1, s * 3));
  hemi.intensity = 0.35 + 1.05 * s;
  scene.background.copy(NIGHT).lerp(new THREE.Color(0x8fb4e8), s * 0.8);
}
```
Verify: `applySky({..., hour: 12})` then `sun.intensity` ≈ 3×sin(35.4°) = **1.74**; `hour: 2` → 0.
Commit: `scene: day/night lighting from solar position`.

#### T7 — `.hermes/plans` housekeeping
```bash
git rm --cached -r .hermes 2>/dev/null; printf '.hermes/\n' >> .gitignore
```
(plans stay on disk, out of the repo). Commit: `chore: ignore .hermes`.

---

### M1 — Deterministic core (T8–T11)

#### T8 — PRNG. Test first.
`tests/prng.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, Rng } from '../src/sim/prng.js';

test('same seed, same stream', () => {
  const a = mulberry32(42), b = mulberry32(42);
  const seq = Array.from({ length: 100 }, () => a());
  assert.deepEqual(seq, Array.from({ length: 100 }, () => b()));
  assert.ok(seq.every((v) => v >= 0 && v < 1));
});
test('gaussian is standard', () => {
  const r = new Rng(7); const xs = Array.from({ length: 20000 }, () => r.gauss());
  const m = xs.reduce((s, v) => s + v, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / xs.length);
  assert.ok(Math.abs(m) < 0.05, `mean ${m}`);
  assert.ok(Math.abs(sd - 1) < 0.05, `sd ${sd}`);
});
```
Implementation: `mulberry32(seed)` and `class Rng` with `next/range/gauss` (Box–Muller, cache the
spare). Run → `ℹ pass 2`. Commit: `sim: seeded prng`.

#### T9 — Time helpers. Test first.
`tests/clock.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { hourOfDay, hhmm } from '../src/sim/clock.js';
test('hour wraps a 24 h loop', () => {
  assert.equal(hhmm(0), '00:00');
  assert.ok(Math.abs(hourOfDay(3600 * 9.5) - 9.5) < 1e-9);
  assert.ok(Math.abs(hourOfDay(3600 * 25) - 1) < 1e-9);
  assert.equal(hhmm(3600 * 25 + 60), '01:01');
});
```
Implementation in `src/sim/clock.js`:
```js
export const DAY = 86400;
export const hourOfDay = (t) => ((t % DAY) + DAY) % DAY / 3600;
export function hhmm(t) {
  const s = Math.floor(((t % DAY) + DAY) % DAY);
  return String(Math.floor(s / 3600)).padStart(2, '0') + ':' + String(Math.floor((s % 3600) / 60)).padStart(2, '0');
}
```
Commit: `sim: clock helpers`.

#### T10 — Bridge validator. Test first.
`tests/bridge.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { cmd, parseInbound, VERSION } from '../src/bridge.js';

test('constructs versioned commands', () => {
  assert.deepEqual(cmd('window', { open: true }), { v: VERSION, type: 'window', open: true });
});
test('drops junk and unknown types', () => {
  assert.equal(parseInbound(null), null);
  assert.equal(parseInbound({ v: 99, type: 'window' }), null);
  assert.equal(parseInbound({ v: VERSION, type: 'eval' }), null);
  assert.equal(parseInbound({ v: VERSION, type: 'window', open: true }).type, 'window');
});
```
Implementation: `VERSION = 1`, `ALLOWED = new Set([...11 types from §5])`, `cmd(type, payload)`,
`parseInbound(data)` → `null` unless `data.v === VERSION && ALLOWED.has(data.type)`.
Commit: `bridge: protocol validator`.

#### T11 — Engine skeleton + determinism. Test first.
`tests/engine.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/sim/engine.js';

test('two engines with the same seed run identical ticks', () => {
  const a = new Engine({ seed: 99 }), b = new Engine({ seed: 99 });
  for (let i = 0; i < 120; i++) { a.tick(5); b.tick(5); }
  assert.equal(a.t, b.t);
  assert.deepEqual(a.zones.ATELIER.T, b.zones.ATELIER.T);
  assert.deepEqual(a.zones.ATELIER.pm25, b.zones.ATELIER.pm25);
});
test('commands are applied once at their time', () => {
  const e = new Engine({ seed: 1 });
  e.plan({ at: 30, cmd: { type: 'window', open: true } });
  for (let i = 0; i < 6; i++) e.tick(5);          // t = 30
  assert.equal(e.openings.W1.open, true);
  assert.equal(e.applied.length, 1);
});
```
`src/sim/engine.js` (skeleton; physics filled in later tasks):
```js
import { ZONES, ZONE_IDS, ENTITIES } from './zones.js';
import { Rng } from './prng.js';
import { hourOfDay } from './clock.js';

export const DT = 5;
export class Engine {
  constructor({ seed = 1, startHour = 9, scenario = 'live' } = {}) {
    this.seed = seed; this.rng = new Rng(seed);
    this.t = startHour * 3600; this.startHour = startHour;
    this.scenario = scenario;
    this.playing = true; this.speed = 1;
    this.zones = {}; this.sensors = {}; this.detectors = {};
    for (const id of ZONE_IDS) this.zones[id] = { id, T: 20, w: 0.008, pm25: 8, pm10: 12 };
    this.openings = { W1: { open: false, since: null }, P1: { open: false }, P2: { open: false } };
    this.machines = { P1: { on: false }, P2: { on: false }, P3: { on: false }, P4: { on: false } };
    this.fan = { pct: 0 };
    this.queue = []; this.applied = []; this.events = [];
  }
  get hour() { return hourOfDay(this.t); }
  plan({ at, cmd }) { this.queue.push({ at, cmd }); this.queue.sort((a, b) => a.at - b.at); }
  tick(dt = DT) {
    this.t += dt;
    while (this.queue.length && this.queue[0].at <= this.t) {
      const { cmd } = this.queue.shift(); this.apply(cmd); this.applied.push(cmd);
    }
  }
  apply(c) {
    if (c.type === 'window') this.openings.W1 = { open: !!c.open, since: this.t };
    if (c.type === 'door') this.openings[c.id] = { open: !!c.open };
    if (c.type === 'fan') this.fan.pct = Math.max(0, Math.min(100, c.pct | 0));
    if (c.type === 'machine') this.machines[c.id] = { on: !!c.on };
    if (c.type === 'play') this.playing = !!c.on;
    if (c.type === 'speed') this.speed = c.x;
  }
}
```
Run → `ℹ pass 2`. Commit: `sim: engine skeleton`.

---

### M2 — Psychrometrics and weather (T12–T17)

#### T12 — `psychro.js`. Test first.
`tests/psychro.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { esat, wFromRH, rhFromW, dewPoint, airDensity } from '../src/sim/psychro.js';

test('magnus saturation pressure', () => {
  assert.ok(Math.abs(esat(20) - 2333.44) < 1, String(esat(20)));
  assert.ok(Math.abs(esat(0) - 610.94) < 1);
});
test('w and rh round-trip', () => {
  const w = wFromRH(20, 50);
  assert.ok(Math.abs(w - 0.007246) < 2e-5, String(w));
  assert.ok(Math.abs(rhFromW(20, w) - 50) < 0.01);
});
test('dew point of 20 C / 50 % RH', () => {
  assert.ok(Math.abs(dewPoint(20, 50) - 9.3) < 0.3, String(dewPoint(20, 50)));
});
test('air density', () => {
  assert.ok(Math.abs(airDensity(20) - 1.204) < 0.01);
});
```
`src/sim/psychro.js`
```js
export const P_ATM = 101325;
export const esat = (T) => 610.94 * Math.exp(17.625 * T / (T + 243.04));
export const wFromRH = (T, rh, P = P_ATM) => { const e = Math.min(rh, 100) / 100 * esat(T); return 0.622 * e / (P - e); };
export const rhFromW = (T, w, P = P_ATM) => { const e = w * P / (0.622 + w); return Math.max(0, Math.min(100, 100 * e / esat(T))); };
export const wSat = (T, P = P_ATM) => wFromRH(T, 100, P);
export function dewPoint(T, rh) {
  const g = Math.log(Math.max(rh, 1) / 100) + 17.625 * T / (243.04 + T);
  return 243.04 * g / (17.625 - g);
}
export const airDensity = (T, P = P_ATM) => P / (287.05 * (T + 273.15));
```
Run → `ℹ pass 4`. Commit: `sim: psychrometrics`.

#### T13 — Solar position. Test first.
`tests/solar.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { solarDirection, solarElevation } from '../src/sim/weather.js';
test('Bizerte 8 Nov noon elevation ≈ 35.4 deg', () => {
  assert.ok(Math.abs(solarElevation(312, 12) - 35.42) < 1.0, String(solarElevation(312, 12)));
});
test('night has negative elevation', () => {
  assert.ok(solarElevation(312, 2) < 0);
  assert.ok(solarElevation(312, 22) < 0);
});
test('direction is a unit vector pointing up at noon', () => {
  const d = solarDirection(312, 12);
  assert.ok(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-9);
  assert.ok(d.y > 0.5);
});
```
`src/sim/weather.js` (first half)
```js
const RAD = Math.PI / 180;
export const SITE = { lat: 37.27, lon: 9.87, doy: 312 };
const decl = (doy) => -23.44 * RAD * Math.cos(2 * Math.PI * (doy + 10) / 365);

export function solarElevation(doy, hour, lat = SITE.lat) {
  const H = (hour - 12) * 15 * RAD;
  const s = Math.sin(lat * RAD) * Math.sin(decl(doy)) + Math.cos(lat * RAD) * Math.cos(decl(doy)) * Math.cos(H);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}
export function solarDirection(doy, hour, lat = SITE.lat) {
  const H = (hour - 12) * 15 * RAD, d = decl(doy);
  const sinEl = Math.sin(lat * RAD) * Math.sin(d) + Math.cos(lat * RAD) * Math.cos(d) * Math.cos(H);
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat * RAD) - Math.tan(d) * Math.cos(lat * RAD));
  return { el, az, x: Math.cos(el) * Math.sin(az), y: Math.sin(el), z: Math.cos(el) * Math.cos(az) };
}
```
Run → `ℹ pass 3`. Commit: `sim: solar position`.

#### T14 — Outdoor temperature. Test first.
`tests/weather-temp.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { outdoorTemperature } from '../src/sim/weather.js';
test('diurnal shape: max at 15 h, min at 03 h', () => {
  const w = { Tmean: 16.5, Tamp: 4, rain: 0, wind: 0, Tbias: 0 };
  assert.ok(Math.abs(outdoorTemperature(15, w) - 20.5) < 0.01);
  assert.ok(Math.abs(outdoorTemperature(3, w) - 12.5) < 0.01);
});
test('rain and wind cool the air', () => {
  const w = { Tmean: 16.5, Tamp: 4, rain: 2, wind: 4, Tbias: 0 };
  assert.ok(outdoorTemperature(15, w) < 20.5 - 2);
});
```
```js
export const outdoorTemperature = (hour, w) =>
  w.Tmean + w.Tamp * Math.cos(2 * Math.PI * (hour - 15) / 24) - 1.2 * w.rain - 0.25 * w.wind + (w.Tbias ?? 0);
```
Run → `ℹ pass 2`. Commit: `sim: outdoor temperature`.

#### T15 — Outdoor PM. Test first.
`tests/weather-pm.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { outdoorPM } from '../src/sim/weather.js';
const base = { pmBg: 12, pmEvent: 0 };
test('night inversion is dirtier than afternoon', () => {
  assert.ok(outdoorPM(3, { ...base, wind: 1 }) > outdoorPM(15, { ...base, wind: 1 }));
  assert.ok(outdoorPM(3, { ...base, wind: 1 }) > 15);
});
test('wind resuspension only above 2 m/s', () => {
  assert.equal(outdoorPM(12, { ...base, wind: 2 }), outdoorPM(12, { ...base, wind: 1 }));
  assert.ok(outdoorPM(12, { ...base, wind: 5 }) > outdoorPM(12, { ...base, wind: 1 }) + 5);
});
test('an injected event is visible and bounded', () => {
  assert.ok(outdoorPM(12, { ...base, wind: 2, pmEvent: 80 }) > 70);
});
```
```js
export function outdoorPM(hour, w) {
  const bl = 1 + 0.45 * Math.cos(2 * Math.PI * (hour - 3) / 24);
  const resusp = 0.9 * Math.max(0, w.wind - 2) ** 2;
  return Math.max(1, w.pmBg * bl + resusp + (w.pmEvent ?? 0));
}
```
Run → `ℹ pass 3`. Commit: `sim: outdoor PM model`.

#### T16 — `Weather` stateful class. Test first.
`tests/weather-class.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Weather } from '../src/sim/weather.js';
test('advances and stays bounded over 24 h', () => {
  const w = new Weather({ seed: 5 });
  for (let i = 0; i < 17280; i++) w.step(5, (i * 5) / 3600);
  assert.ok(w.wind >= 0 && w.wind <= 8, `wind ${w.wind}`);
  assert.ok(w.rain >= 0 && w.rain <= 6);
  assert.ok(w.pm25 > 0 && w.pm25 < 400);
});
test('injected event decays via wet deposition in rain', () => {
  const w = new Weather({ seed: 5 });
  w.inject({ pmEvent: 80, hours: 1 });
  let peak = 0;
  for (let i = 0; i < 720; i++) { w.step(5, 12); peak = Math.max(peak, w.pm25); }
  assert.ok(peak > 60);
});
```
```js
import { Rng } from './prng.js';
import { outdoorTemperature, outdoorPM, solarElevation } from './weather.js';

export class Weather {
  constructor({ seed = 1 } = {}) {
    this.rng = new Rng(seed);
    this.wind = 1.5; this.rain = 0; this.pmEvent = 0; this.eventUntil = -1;
    this.gameRng = new Rng(seed + 1);
    this.pmBg = 12; this.Tbias = 0; this.pm25 = 12; this.pm10 = 19; this.Tout = 16; this.wOut = 0.008;
  }
  inject({ pmEvent = 0, hours = 1, wind = null, rain = null, Tbias = null }) {
    this.pmEvent += pmEvent;
    this.eventUntil = Math.max(this.eventUntil, (this.now ?? 0) + hours * 3600);
    if (wind != null) this.wind = wind;
    if (rain != null) this.rain = rain;
    if (Tbias != null) this.Tbias = Tbias;
  }
  step(dt, hour) {
    this.now = (this.now ?? 0) + dt;
    const th = this.rng.next();
    const gust = 1 + 0.35 * this.rng.gauss();
    this.wind = Math.min(8, Math.max(0.2, this.wind + (1.8 - this.wind) * dt / 10800 * 3 + 0.15 * this.rng.gauss() * Math.sqrt(dt / 60)));
    this.wind = Math.min(8, Math.max(0.2, this.wind * gust));
    if (th < dt / 21600) this.rain = this.rain > 0 ? 0 : 1 + 5 * this.rng.next();
    if (this.now > this.eventUntil) this.pmEvent = Math.max(0, this.pmEvent * Math.exp(-dt / 240));
    this.Tout = outdoorTemperature(hour, { Tmean: 16.5, Tamp: 4, rain: this.rain, wind: this.wind, Tbias: this.Tbias });
    const wOut = 0.0072 + 0.0006 * Math.cos(2 * Math.PI * (hour - 4) / 24);   // damp night, dry afternoon
    this.wOut = wOut;
    this.pm25 = outdoorPM(hour, { pmBg: this.pmBg, pmEvent: this.pmEvent, wind: this.wind });
    this.pm25 *= Math.exp(-0.18 * this.rain * dt / 3600);
    this.pm10 = this.pm25 * 1.6;
    this.sunEl = solarElevation(312, hour);
    return this;
  }
}
```
Run → `ℹ pass 2`. Commit: `sim: stateful weather with gusts, rain, events`.

#### T17 — Wire weather into the engine. Test first.
```js
// append to tests/engine.test.mjs
test('engine weather follows the weather model', () => {
  const e = new Engine({ seed: 3 });
  for (let i = 0; i < 12; i++) e.tick(5);
  assert.ok(e.weather.Tout > 0 && e.weather.Tout < 40);
  assert.ok(e.weather.pm25 > 0);
  assert.equal(e.hour.toFixed(3), (9 + 60 / 3600).toFixed(3));
});
```
Implement: construct `this.weather = new Weather({ seed })` in the constructor; call
`this.weather.step(dt, this.hour)` first inside `tick`. Run → `ℹ pass 3`. Commit: `sim: engine owns weather`.

---

### M3 — Airflow, heat, humidity (T18–T24)

#### T18 — Flow primitives. Test first.
`tests/airflow.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { stackFlow, windFlow, openingFlow, extractorFlow } from '../src/sim/airflow.js';
test('window stack flow matches the hand calculation', () => {
  const q = stackFlow(0.99, 1.18, 5);
  assert.ok(Math.abs(q - 0.1251) < 0.001, String(q));       // 450 m3/h
  assert.ok(Math.abs(q * 3600 - 450) < 4);
});
test('stack flow uses |dT| and hits zero when isothermal', () => {
  assert.equal(stackFlow(0.99, 1.18, 0), 0);
  assert.ok(stackFlow(0.99, 1.18, -5) > 0);
});
test('single-sided wind flow', () => {
  assert.ok(Math.abs(windFlow(0.99, 2) - 0.198) < 1e-3);
});
test('combined opening flow is the hypotenuse', () => {
  const a = 0.1251, b = 0.198;
  assert.ok(Math.abs(openingFlow(0.99, 1.18, 5, 2) - Math.hypot(a, b)) < 1e-3);
});
test('extractor 0-100 % of 1200 m3/h', () => {
  assert.equal(extractorFlow(0), 0);
  assert.ok(Math.abs(extractorFlow(100) - 1200 / 3600) < 1e-9);
  assert.equal(extractorFlow(150), 1200 / 3600);
});
```
`src/sim/airflow.js`
```js
export const CD = 0.6, G = 9.81, RHO = 1.2, TREF = 290;
export const stackFlow = (area, height, dT) =>
  (1 / 3) * CD * area * Math.sqrt(2 * G * height * Math.abs(dT) / TREF);   // m3/s
export const windFlow = (area, wind) => 0.1 * area * Math.max(0, wind);    // single-sided, m3/s
export const openingFlow = (area, height, dT, wind) => Math.hypot(stackFlow(area, height, dT), windFlow(area, wind));
export const doorFlow = (area, height, dT) => stackFlow(area, height, dT);
export const extractorFlow = (pct, maxM3h = 1200) => (Math.max(0, Math.min(100, pct)) / 100) * maxM3h / 3600;
```
Run → `ℹ pass 5`. Commit: `sim: airflow primitives`.

#### T19 — Ventilation network for a tick. Test first.
`tests/network.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork } from '../src/sim/airflow.js';

const zones = { MAGASIN:{T:19,V:291.2}, ATELIER:{T:22,V:364}, BUREAU:{T:21,V:218.4} };
test('closed: only shell infiltration, 0.3 ACH each', () => {
  const n = buildNetwork({ zones, openings:{ W1:{open:false}, P1:{open:false}, P2:{open:false} },
    fan:{pct:0}, weather:{ wind: 1 } });
  for (const z of ['MAGASIN','ATELIER','BUREAU']) {
    assert.ok(Math.abs(n.totQ[z] / zones[z].V * 3600 - 0.3) < 0.01, `${z} ${n.totQ[z]}`);
  }
});
test('window open raises atelier to 1.5-4 ACH and nothing else', () => {
  const n = buildNetwork({ zones, openings:{ W1:{open:true}, P1:{open:false}, P2:{open:false} },
    fan:{pct:0}, weather:{ wind: 2 } });
  const ach = n.totQ.ATELIER / zones.ATELIER.V * 3600;
  assert.ok(ach > 1.5 && ach < 4, String(ach));
  assert.ok(Math.abs(n.totQ.MAGASIN / zones.MAGASIN.V * 3600 - 0.3) < 0.01);
  assert.equal(n.links.length, 1);
});
test('doors couple rooms; extractor adds mechanical flow', () => {
  const n = buildNetwork({ zones, openings:{ W1:{open:false}, P1:{open:true}, P2:{open:true} },
    fan:{pct:100}, weather:{ wind: 1 } });
  assert.equal(n.links.length, 2);
  assert.ok(n.totQ.ATELIER / zones.ATELIER.V * 3600 > 3);
});
```
`buildNetwork` returns
```js
{ links: [{ from, to, Q, P, T }], totQ: {zone: m3/s}, fanQ, ach: {zone: 1/h} }
```
— inflows are resolved per zone by the sign of ΔT, `P = 0.8` for exterior, `1` for interior.
Implement with `stackFlow`/`doorFlow`/`extractorFlow`, shell leakage `0.3*V/3600`. Run →
`ℹ pass 3`. Commit: `sim: ventilation network`.

#### T20 — Thermal step. Test first.
`tests/thermal.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepThermal } from '../src/sim/thermal.js';
import { ZONES } from '../src/sim/zones.js';

const Z = ZONES.MAGASIN;
test('drifts to outdoor temperature when nothing else acts', () => {
  let s = { T: 20, w: 0.008 };
  // tau = C/UA = 12 466 s, so 16 000 steps (22 h) is ~6.4 tau -> residual < 0.03 K
  for (let i = 0; i < 16000; i++) s = stepThermal(s, 5, { zone: Z, Tout: 10, wOut: 0.006, inflows: [], Qint: 0, solar: 0, wGen: 0 });
  assert.ok(Math.abs(s.T - 10) < 0.25, String(s.T));
});
test('internal gain raises temperature by Q/UA', () => {
  let s = { T: 10, w: 0.006 };
  for (let i = 0; i < 16000; i++) s = stepThermal(s, 5, { zone: Z, Tout: 10, wOut: 0.006, inflows: [], Qint: 1500, solar: 0, wGen: 0 });
  assert.ok(Math.abs(s.T - (10 + 1500 / Z.UA)) < 0.4, String(s.T));
});
test('cooling at constant w raises RH', () => {
  const w = 0.008;
  let s = { T: 24, w };
  for (let i = 0; i < 4000; i++) s = stepThermal(s, 5, { zone: Z, Tout: 10, wOut: w, inflows: [], Qint: 0, solar: 0, wGen: 0 });
  assert.ok(Math.abs(s.w - w) < 1e-6);
  assert.ok(s.T < 16);
});
test('condensation clamps w at saturation', () => {
  let s = { T: 14, w: 0.02 };
  s = stepThermal(s, 5, { zone: Z, Tout: 14, wOut: 0.02, inflows: [], Qint: 0, solar: 0, wGen: 0 });
  assert.ok(s.w <= 0.0102, String(s.w));
});
```
`src/sim/thermal.js`
```js
import { airDensity, wSat } from './psychro.js';
const CP = 1005;

export function stepThermal(s, dt, ctx) {
  const { zone, Tout, wOut, inflows, Qint, solar, wGen } = ctx;
  const rho = airDensity(s.T);
  let ventW = 0, ventT = 0, ventWw = 0;
  for (const a of inflows) {
    const m = a.Q * airDensity(a.T);
    ventW += m; ventT += m * a.T; ventWw += m * a.w;
  }
  const dT = (zone.UA * (Tout - s.T) + CP * (ventT - ventW * s.T) + Qint + solar) / zone.C;
  const mass = zone.V * rho;
  const dw = (ventWw - ventW * s.w + (wGen ?? 0)) / mass;
  let T = s.T + dT * dt;
  let w = s.w + dw * dt;
  const ws = wSat(T);
  if (w > ws) w = ws;
  return { T, w };
}
```
Run → `ℹ pass 4`. Commit: `sim: room heat and humidity`.

#### T21 — Solar gain. Test first.
```js
// tests/solar-gain.test.mjs
import { solarGainW } from '../src/sim/thermal.js';
test('roof gain is zero at night and positive at noon', () => {
  assert.equal(solarGainW({ Aext: 24, UA: 142.8 }, -10), 0);
  assert.ok(solarGainW({ Aext: 24, UA: 142.8 }, 35) > 100);
});
```
```js
export const solarGainW = (zone, elevDeg, alpha = 0.6) => {
  if (elevDeg <= 0) return 0;
  const I = 700 * Math.sin(elevDeg * Math.PI / 180);
  return 0.7 * zone.UA * 0.5 * (alpha * I / 23);   // sol-air on the envelope share
};
```
Run → `ℹ pass 1`. Commit: `sim: solar gain`.

#### T22 — Inter-zone humidity/heat exchange test (integration).
```js
// tests/network-thermal.test.mjs
test('opening the atelier->magasin door warms the warehouse', () => {
  const e = new Engine({ seed: 2 });
  e.zones.ATELIER.T = 26; e.zones.MAGASIN.T = 16;
  e.apply({ type: 'door', id: 'P1', open: true });
  for (let i = 0; i < 360; i++) e.stepPhysics(5);      // 30 min
  assert.ok(e.zones.MAGASIN.T > 17.5, String(e.zones.MAGASIN.T));
  assert.ok(e.zones.ATELIER.T < 25.5);
});
```
`stepPhysics(dt)` = network → per-zone `stepThermal` → per-zone dust (T24). Split `tick()` into
`tick()` (time + commands) and `stepPhysics()` (numbers), because tests need the latter alone.
Run → `ℹ pass 1`. Commit: `sim: physics step split from ticking`.

#### T23 — Engine physics wiring for all zones.
```js
// inside stepPhysics
const net = buildNetwork({ zones: this.zones, openings: this.openings, fan: this.fan, weather: this.weather });
for (const id of ZONE_IDS) {
  const z = ZONES[id];
  const inflows = net.inflows[id];
  const Qint = this.internalGainW(id) + z.lightW(this.hour);
  const solar = solarGainW(z, this.weather.sunEl);
  const next = stepThermal(this.zones[id], dt, { zone: z, Tout: this.weather.Tout, wOut: this.weather.wOut, inflows, Qint, solar, wGen: this.wGen(id) });
  this.zones[id].T = next.T; this.zones[id].w = next.w;
}
```
`internalGainW`: 800 W × active machines in that zone + 100 W × occupants
(BUREAU 1 occupant 08:00–18:00, ATELIER 1 occupant 07:00–17:00).
`wGen`: occupant 50 g/h ÷ 3600 kg/s.
Test: `for 24 h at 60x`, assert every zone T within 5…35 °C and relative humidity 10…99 % —
i.e. no numerical blow-up. Run → pass. Commit: `sim: full thermal loop`.

#### T24 — Dust step. Test first.
`tests/dust.test.mjs`
```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { stepDust } from '../src/sim/dust.js';
import { ZONES } from '../src/sim/zones.js';
const Z = ZONES.ATELIER;

test('closed-room steady state equals lambda*P*Cout/(lambda+k)', () => {
  let s = { pm25: 0 };
  const Q = 0.3 * Z.V / 3600;
  for (let i = 0; i < 20000; i++)
    s = stepDust(s, 5, { V: Z.V, inflows: [{ Q, C: 12, P: 0.8 }], Qout: Q, k: 0.3, G: 0 });
  assert.ok(Math.abs(s.pm25 - 4.8) < 0.1, String(s.pm25));
});
test('extractor at 1200 m3/h clears 3x faster than closed', () => {
  const decay = (Q) => {
    let s = { pm25: 60 };
    for (let i = 0; i < 3600; i++) s = stepDust(s, 5, { V: Z.V, inflows: [], Qout: Q, k: 0.3, G: 0 });
    return s.pm25;
  };
  const closed = decay(0.3 * Z.V / 3600), purge = decay(1200 / 3600);
  assert.ok(purge < closed * 0.2, `${closed} vs ${purge}`);
});
test('a source with no ventilation accumulates without bound but slowly', () => {
  let s = { pm25: 0 };
  for (let i = 0; i < 720; i++) s = stepDust(s, 5, { V: Z.V, inflows: [], Qout: 0.3 * Z.V / 3600, k: 0.3, G: 60 * Z.V / 3600 });
  assert.ok(s.pm25 > 15, String(s.pm25));
});
```
`src/sim/dust.js`
```js
export function stepDust(s, dt, ctx) {
  const { V, inflows, Qout, k, G } = ctx;
  let inMass = 0;
  for (const a of inflows) inMass += a.Q * a.P * a.C;        // µg/s (Q m3/s, C µg/m3)
  const dC = inMass / V - (Qout / V + k / 3600) * s.pm25 + G / V;
  return { pm25: Math.max(0, s.pm25 + dC * dt) };
}
```
Run → `ℹ pass 3`. Commit: `sim: dust mass balance`.

#### T25 — Dust wiring + PM10.
- Engine: per zone, `inflows` from the same network (with `P` 0.8 / 1.0), `Qout = net.totQ[id]`,
  `G = 60*V/3600 × active machines in that zone`.
- `zone.pm10 = zone.pm25 * (hasActiveMachine ? 2.2 : 1.6)`.
- Test: `S4` machine on for 15 min raises atelier PM2.5 by **+10…25 µg/m³** and magasin by less.
Run → pass. Commit: `sim: dust per zone`.

---

### M4 — Sensors (T26–T30)

#### T26 — SPS30 model. Test first.
```js
// tests/sensor-sps.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { sps30 } from '../src/sim/sensors.js';
import { Rng } from '../src/sim/prng.js';
test('unbiased at moderate humidity', () => {
  const r = new Rng(1); let sum = 0, n = 20000;
  for (let i = 0; i < n; i++) sum += sps30(20, { gain: 0, offset: 0 }, 50, r).pm25;
  assert.ok(Math.abs(sum / n - 20) < 0.6, String(sum / n));
});
test('hygroscopic growth inflates at high RH', () => {
  const r = new Rng(1);
  const dry = sps30(20, { gain: 0, offset: 0 }, 40, r).pm25;
  const wet = sps30(20, { gain: 0, offset: 0 }, 90, r).pm25;
  assert.ok(wet > dry * 1.5, `${dry} -> ${wet}`);
});
test('fan-clean window is flagged, value still returned', () => {
  const r = new Rng(1);
  const out = sps30(20, { gain: 0, offset: 0 }, 50, r, { fanClean: true });
  assert.equal(out.fanClean, true);
  assert.ok(Number.isFinite(out.pm25));
});
```
`src/sim/sensors.js` (start)
```js
export const hygro = (rh) => (rh <= 40 ? 1 : Math.pow(1 / (1 - Math.min(rh, 96) / 100), 0.28));

export function sps30(C, bias, rh, rng, { fanClean = false, packetLoss = 0.003 } = {}) {
  if (rng.next() < packetLoss) return { pm25: null, pm10: null, lost: true, fanClean };
  const gain = 1 + (bias.gain ?? 0);
  const noise = rng.gauss() * (0.6 + 0.02 * C);
  const pm25 = Math.max(0, C * gain * hygro(rh) + (bias.offset ?? 0) + noise);
  return { pm25, pm10: pm25 * 1.6, lost: false, fanClean };
}
```
Run → `ℹ pass 3`. Commit: `sim: SPS30 sensor model`.

#### T27 — SHT31 + reed. Test first.
```js
test('self-heating is smaller on the shielded outdoor node', () => {
  const a = sht31(20, 50, { heatK: 0.35 }), b = sht31(20, 50, { heatK: 0.1 });
  assert.ok(a.T > b.T);
  assert.ok(Math.abs(a.rh - 50) < 4);
});
test('reed debounces a 30 ms bounce', () => {
  const r = new Reed({ debounceMs: 50 });
  assert.equal(r.update(true, 10), false);
  assert.equal(r.update(false, 20), false);
  assert.equal(r.update(true, 100), true);
});
```
Run → pass. Commit: `sim: SHT31 and reed models`.

#### T28 — Quality flags per Table VI. Test first.
```js
// tests/quality.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { quality } from '../src/sim/sensors.js';
test('table VI thresholds', () => {
  assert.equal(quality({ T: 25, rh: 50, fanClean: false, stuck: false }).status, 'TRUSTED');
  assert.equal(quality({ T: 25, rh: 88, fanClean: false, stuck: false }).status, 'CAUTION');
  assert.equal(quality({ T: 25, rh: 97, fanClean: false, stuck: false }).status, 'UNTRUSTED');
  assert.equal(quality({ T: 45, rh: 50, fanClean: false, stuck: false }).status, 'UNTRUSTED');
  assert.equal(quality({ T: 25, rh: 50, fanClean: true, stuck: false }).status, 'CAUTION');
  assert.equal(quality({ T: 25, rh: 50, fanClean: false, stuck: true }).status, 'UNTRUSTED');
});
```
Implement with a reasons array (`['rh-high']` etc.) so the dashboard can print why.
Run → `ℹ pass 5`. Commit: `sim: measurement quality`.

#### T29 — Fault injection. Test first.
```js
test('dropout flags after 60 s, clears after 180 s of data', () => {
  const f = new Faults({ target: 'Unit_P2' });
  for (let t = 0; t < 65; t += 5) f.step({ t, value: null });
  assert.equal(f.state, 'dropout');
  for (let t = 65; t < 260; t += 5) f.step({ t, value: 12 });
  assert.equal(f.state, 'ok');
});
test('stuck is detected from variance', () => {
  const f = new Faults({ target: 'Unit_P2' });
  for (let t = 0; t < 120; t += 5) f.step({ t, value: 12 });
  assert.equal(f.state, 'stuck');
});
```
Run → pass. Commit: `sim: fault injection`.

#### T30 — Sensor set for the 8 units + 2 nodes.
Test: `buildSensors(engine)` returns 10 entries; `Node_IN` reads the atelier air; `Unit_W3`
reads the magasin air; each has `bias` drawn from the seeded RNG so the two runs of the same
seed agree, and two different seeds disagree. Run → pass. Commit: `sim: sensor set`.

---

### M5 — Detector and scenarios (T31–T36)

#### T31 — Baselines and 1-min medians. Test first.
```js
test('median of 12 samples ignores one spike', () => {
  const samples = [5,5,5,5,5,5,5,5,5,5,5,90];
  assert.equal(minuteMedian(samples), 5);
});
test('baseline follows a slow drift but ignores a step', () => {
  const d = new Detector('Unit_P1');
  for (let t = 0; t < 3 * 3600; t += 60) d.update({ t, cin: 8, cout: 12, open: false, trusted: true });
  const before = d.baseIn;
  assert.ok(Math.abs(before - 8) < 0.6, String(before));
  d.update({ t: 3 * 3600 + 60, cin: 40, cout: 12, open: false, trusted: true });
  assert.ok(d.baseIn < 12, String(d.baseIn));
});
```
Run → pass. Commit: `detector: baselines and medians`.

#### T32 — Eight-state machine. Test first (the important one).
```js
// tests/detector.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Detector, HOLD } from '../src/sim/detector.js';

const run = (d, seconds, f) => { for (let t = d.t; t < seconds; t += 60) { const s = f(t); d.update({ t, ...s }); } };

test('NORMAL on a quiet room', () => {
  const d = new Detector('Unit_W1');
  run(d, 3600, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  assert.equal(d.state, 'NORMAL');
});
test('OUTDOOR_HIGH then INGRESS_OPEN when the window opens', () => {
  const d = new Detector('Unit_P1');
  run(d, 3600, () => ({ cin: 6, cout: 12, open: false, trusted: true }));
  run(d, 5400, (t) => ({ cin: 6 + (t - 3600) / 600, cout: 95, open: t > 4000, trusted: true }));
  assert.ok(['INGRESS_OPEN', 'INGRESS_RISK', 'OUTDOOR_HIGH'].includes(d.state), d.state);
});
test('INDOOR_SOURCE requires beating the 30 min outdoor max', () => {
  const d = new Detector('Unit_P1');
  run(d, 3600, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  // a source accumulates, it does not step: a ramp keeps `rise` true, which is what the report's
  // detector actually tests. A step would fall to RECOVERY as soon as the 5-min trend decays.
  run(d, 5400, (t) => ({ cin: Math.min(80, 8 + (t - 3600) / 60 * 1.5), cout: 14, open: false, trusted: true }));
  assert.equal(d.state, 'INDOOR_SOURCE');
});
test('DATA_FAULT wins over everything', () => {
  const d = new Detector('Unit_P1');
  run(d, 600, (t) => ({ cin: 60, cout: 95, open: true, trusted: t < 300 }));
  assert.equal(d.state, 'DATA_FAULT');
});
test('hold times gate the transition', () => {
  const d = new Detector('Unit_P1');
  run(d, 3600, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  d.update({ t: 3600 + 60, cin: 8, cout: 60, open: false, trusted: true });
  assert.equal(d.state, 'NORMAL');                            // 1 min hold not elapsed
  run(d, 3600 + 60 + HOLD.OUTDOOR_HIGH * 60 + 5, () => ({ cin: 8, cout: 60, open: false, trusted: true }));
  assert.equal(d.state, 'OUTDOOR_HIGH');
});
```
Implementation: §4.7 verbatim, with `HOLD` in seconds, `TH` object, `hist` trimmed to 30 min,
`lastOpen` updated when `open` is true, `t` initialised to 0, `missing` accumulating on
`!trusted`. Run → `ℹ pass 5`. Commit: `detector: eight states`.

#### T33 — Event log. Test first.
```js
test('every transition records evidence', () => {
  const d = new Detector('Unit_P1');
  run(d, 3600, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  run(d, 5400, (t) => ({ cin: Math.min(80, 8 + (t - 3600) / 60 * 1.5), cout: 14, open: false, trusted: true }));
  const ev = d.events.at(-1);
  assert.equal(ev.state, 'INDOOR_SOURCE');
  assert.ok(ev.cin > 20 && ev.cout === 14 && typeof ev.t === 'number');
});
```
Run → pass. Commit: `detector: event evidence`.

#### T34 — Scenarios S1–S6. Test first.
```js
// tests/scenarios.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from '../src/sim/scenarios.js';
test('all six scenarios exist with a start hour and commands', () => {
  for (const id of ['S1','S2','S3','S4','S5','S6']) {
    assert.ok(SCENARIOS[id], id);
    assert.equal(SCENARIOS[id].startHour, 9);
    assert.ok(Array.isArray(SCENARIOS[id].commands));
  }
});
test('S3 opens the window and injects an outdoor event', () => {
  const c = SCENARIOS.S3.commands.map((x) => x.cmd.type + (x.cmd.open ? ':open' : ''));
  assert.ok(c.includes('weather'));
  assert.ok(c.includes('window:open'));
});
```
`src/sim/scenarios.js`
```js
const m = (min) => min * 60;
export const SCENARIOS = {
  S1: { label:'Normal, window closed', startHour: 9, commands: [] },
  S2: { label:'Outdoor dust event, window closed', startHour: 9, commands: [
    { at: m(20), cmd: { type:'weather', pmEvent: 80, hours: 0.75 } } ] },
  S3: { label:'Outdoor event + window opened', startHour: 9, commands: [
    { at: m(20), cmd: { type:'weather', pmEvent: 80, hours: 0.75 } },
    { at: m(28), cmd: { type:'window', open: true } },
    { at: m(46), cmd: { type:'window', open: false } } ] },
  S4: { label:'Indoor dust source (P2)', startHour: 9, commands: [
    { at: m(20), cmd: { type:'machine', id:'P2', on: true } },
    { at: m(35), cmd: { type:'machine', id:'P2', on: false } } ] },
  S5: { label:'Indoor sensor dropout (P1)', startHour: 9, commands: [
    { at: m(20), cmd: { type:'inject', fault:'dropout', target:'Unit_P1', minutes: 20 } } ] },
  S6: { label:'Window open, clean outside', startHour: 9, commands: [
    { at: m(10), cmd: { type:'window', open: true } } ] },
};
```
Run → `ℹ pass 2`. Commit: `sim: scenarios`.

#### T35 — Scenario runner in the engine.
`Engine.loadScenario(id)` clears state, re-seeds, replays `SCENARIOS[id].commands` through
`plan()`. Test: S3 produces `openings.W1.open === true` at t = 28 min, false at 46 min; S1
produces zero detector transitions in 2 h. Run → pass. Commit: `sim: scenario runner`.

#### T36 — Global check (`scripts/check.mjs`).
```js
import assert from 'node:assert/strict';
import { Engine } from '../src/sim/engine.js';

const runFor = (engine, minutes, step = 5) => {
  for (let t = 0; t < minutes * 60; t += step) { engine.tick(step); engine.stepPhysics(step); }
};

// S1: no false alarms in two hours
{
  const e = new Engine({ seed: 11 }); e.loadScenario('S1');
  runFor(e, 120);
  const alarms = Object.values(e.detectors).flatMap((d) => d.events).filter((x) => x.state !== 'NORMAL');
  assert.equal(alarms.length, 0, `S1 false alarms: ${alarms.length}`);
}
// S3: INGRESS_OPEN within 5 min of the 28 min opening
{
  const e = new Engine({ seed: 11 }); e.loadScenario('S3');
  runFor(e, 120);
  const t = Object.values(e.detectors)
    .flatMap((d) => d.events).find((x) => x.state === 'INGRESS_OPEN' || x.state === 'INGRESS_RISK');
  assert.ok(t, 'no ingress event in S3');
  assert.ok(t.t / 60 - 28 < 5, `ingress at ${t.t / 60} min`);
}
// S5: DATA_FAULT within 2 min of the dropout
{
  const e = new Engine({ seed: 11 }); e.loadScenario('S5');
  runFor(e, 60);
  const d = e.detectors.Unit_P1;
  const ev = d.events.find((x) => x.state === 'DATA_FAULT');
  assert.ok(ev, 'no DATA_FAULT');
  assert.ok(ev.t / 60 - 20 < 2, `fault at ${ev.t / 60}`);
}
// S6: stays NORMAL with clean outside air
{
  const e = new Engine({ seed: 11 }); e.loadScenario('S6');
  runFor(e, 120);
  assert.equal(e.detectors.Unit_P1.events.filter((x) => x.state !== 'NORMAL').length, 0);
}
console.log('check: all 4 scenario assertions passed');
```
```bash
npm run check
# check: all 4 scenario assertions passed
```
Commit: `check: scenario assertions`.

---

### M6 — Scene interaction (T37–T42)

#### T37 — Picking + hover.
In `src/main.js`: pointer move → `raycaster.setFromCamera` against `app.picks` → cursor
`pointer` / `default`; click → `entityOf(hit.object.name)` → `select(id)`.
Verification (browser tool): `js("__app.pickAt(0.5,0.5)")` helper returns an id; clicking the
three Unit markers with `click_at_xy` moves the camera and posts `select`. Expected console
line: `select Unit_P1`.
Commit: `scene: picking`.

#### T38 — Camera presets.
```js
const PRESETS = {
  overview: { target: [0, 1.2, 0], pos: [16, 10, 15] },
  magasin:  { target: [-8, 1.2, 0], pos: [-2, 7, 9] },
  atelier:  { target: [1, 1.2, 0], pos: [8, 7, 10] },
  bureau:   { target: [9.5, 1.2, 0], pos: [14, 6, 8] },
  window:   { target: [2.4, 1.6, -6.6], pos: [2.4, 2.6, 1.5] },
  outdoor:  { target: [0.75, 1.5, -8.7], pos: [3.5, 2.8, -13] },
  dashboard:{ target: [9.0, 3.3, -5.4], pos: [9.0, 3.4, 2.5] },
};
```
`flyTo(preset)` lerps camera.position and controls.target over 0.8 s with `easeInOutCubic`,
cancelled if the user drags. Verify: `js("__app.go('window')")` then screenshot within 1 s shows
the north façade and the window; the trees are behind the camera.
Commit: `scene: camera presets`.

#### T39 — Window actuator. Test in browser.
```js
// src/actuators.js
export function makeWindow(root) {
  const sash = root.getObjectByName('W1_sash_R');
  const led  = root.getObjectByName('W1_ReedContact_LED');
  const glass = root.getObjectByName('W1_glass');
  const x0 = sash.position.x, x1 = x0 - 0.82;
  let target = 0, cur = 0;
  return {
    set(open) { target = open ? 1 : 0; if (led?.material) led.material.color.set(open ? 0xd9483c : 0x2f9e6b); },
    update(dt) {
      cur += Math.sign(target - cur) * Math.min(Math.abs(target - cur), dt / 0.6);
      sash.position.x = x0 + (x1 - x0) * cur;
      if (glass?.material) glass.material.opacity = 0.35 - 0.15 * cur;
    },
  };
}
```
Verify: `js("__app.win.set(true)")` → after 1 s, `root.getObjectByName('W1_sash_R').position.x`
= **2.45** (±0.01) and the screenshot shows the sash overlapping the left one.
Commit: `actuators: window`.

#### T40 — Door leaves + extractor fan (geometry the asset lacks).
```js
export function makeDoors(root) {
  const out = {};
  for (const [id, x, z] of [['P1', -4.0, 4.2], ['P2', 6.0, 4.2]]) {
    const leaf = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 2.3, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x9aa4b0, roughness: 0.6, metalness: 0.2 }));
    leaf.position.set(x, 1.15, z);
    leaf.name = `${id}_leaf_added`;
    root.add(leaf);
    out[id] = { leaf, y0: 1.15, set(open) { this.target = open ? 1 : 0; }, cur: 0, target: 0,
      update(dt) { this.cur += Math.sign(this.target - this.cur) * Math.min(Math.abs(this.target - this.cur), dt / 0.8);
        this.leaf.position.y = this.y0 + 2.3 * this.cur; } };
  }
  return out;
}

export function makeExtractorFan(scene, at = [1.0, 2.45, 0]) {
  const g = new THREE.Group(); g.position.set(...at); g.name = 'ExtractorFan_added';
  const grille = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.02, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0x2b3a4a, metalness: 0.7, roughness: 0.4 }));
  grille.rotation.x = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 16),
    new THREE.MeshStandardMaterial({ color: 0xcfd6e0, metalness: 0.8, roughness: 0.3 }));
  const blades = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xb9c2cf, metalness: 0.6, roughness: 0.5, side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.015, 0.18), mat);
    b.position.set(Math.cos(i * Math.PI / 2) * 0.26, 0, Math.sin(i * Math.PI / 2) * 0.26);
    b.rotation.y = -i * Math.PI / 2; b.rotation.x = 0.25;
    blades.add(b);
  }
  g.add(grille, hub, blades); scene.add(g);
  return { group: g, blades, pct: 0, update(dt) { this.blades.rotation.y += dt * 2 * Math.PI * 6 * (this.pct / 100); } };
}
```
Verify: fan visible in the atelier ceiling from the `atelier` preset; `js("__app.fan.pct=100")`
and two screenshots 200 ms apart differ (blades moved) — assert
`Math.abs(b1 - b2) > 0.1` on `blades.rotation.y`.
Commit: `actuators: doors and extractor fan`.

#### T41 — State colours, wifi pulses, OLED textures.
- `Unit_*_coverage`: `material.color.set(STATE_COLOR[state])`, `emissiveIntensity` pulse
  `0.6 + 0.4·sin(t·4)` for alert states only.
- `Wifi_pulse_in/out`: scale 0.2→1.3 and opacity 1→0 over 1 s, triggered on each 5 s publish.
- OLED: `CanvasTexture` 128×64 per unit; redraw at 0.5 Hz with `${id.slice(-2)} ${pm25.toFixed(0)} ${state.slice(0,4)}`.
Verify: screenshot at the `atelier` preset shows coloured discs; changing scenario recolours
them within 2 s.
Commit: `actuators: status feedback`.

#### T42 — Machine motion.
`CNC1_arm`, `CNC2_arm` rotate ±0.15 rad at 0.5 Hz when the machine is on; `Tour_carriage`
translates ±0.3 m in z. Verify visually + assert `rotation` changes when `machines.P2.on` flips.
Commit: `actuators: machine motion`.

---

### M7 — Dashboard (T43–T48)

#### T43 — Skeleton, CSS, layout.
`dashboard.html` + `src/dashboard/dashboard.css`: 420 px docked column, `#dash-grid`, five
`sections` with the ids `hdr`, `tiles`, `chart`, `timeline`, `trust`, `controls`. Below 900 px
the panel becomes a bottom sheet (`@media (max-width: 900px)`).
Verify: `new_tab('http://localhost:5173/dashboard.html')` renders with placeholder text, no
console errors (`js("console.error")` hook or CDP log), screenshot.
Commit: `dashboard: skeleton`.

#### T44 — Chart + state strip (canvas, no library).
`src/dashboard/chart.js`: `drawChart(ctx, { w, h, series:{t[],out[],in[]}, band:[from,to], stateStrip:[{t,state}] })`
with 20/40/60/80/100 gridlines and the report's colours. Pure function of its arguments — test
it in Node by drawing into a stub context that records calls:
```js
test('chart issues the expected number of line segments', () => {
  const calls = []; const stub = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, a]) });
  // ...set stub fields via Object.assign, run drawChart, assert calls.filter(c=>c[0]==='lineTo').length > 50
});
```
Run → pass. Commit: `dashboard: chart`.

#### T45 — Tiles + header + clock.
Six tiles (§6.1 values), state chip coloured by `STATE_COLOR`, quality chip with reasons,
`hhmm(t)` clock. Verify against a hand-built frame object with `pm25Out=95, pm25=52` → the two
tiles read `95` and `52` (DOM assertion `js("document.querySelector('#tiles').innerText")`).
Commit: `dashboard: tiles`.

#### T46 — Event timeline + trust panel.
List from `frame.events` (`hh:mm:ss · label`), newest last, auto-scroll; trust panel prints
`frame.unit.flags`. Verify with a canned S3 frame: 4 rows, first `09:19:35`.
Commit: `dashboard: timeline`.

#### T47 — Control deck (this is what makes it interactive).
Controls wired to `post('window', {open})`, `post('door', {id, open})`, `post('fan', {pct})`,
`post('machine', {id, on})`, `post('weather', {wind|rain|pmEvent})`, `post('scenario', {id})`,
`post('play'|'speed')`. Sliders show live values from the frame (fan % reading back).
Verify without 3D: open `dashboard.html` directly, click `Open W1` → `window.__sent` (a debug
array filled by `post()`) contains `{type:'window', open:true}`.
Commit: `dashboard: control deck`.

#### T48 — Standalone mock mode.
`dashboard.js`: if `window.parent === window`, drive the UI from a bundled 2-minute mock series
so the page is demoable alone. Verify: dashboard screenshot with a full chart and timeline.
Commit: `dashboard: mock mode`.

---

### M8 — Bridge integration (T49–T52)

#### T49 — Frame publisher (3D → iframe, 1 Hz).
`src/main.js`: `setInterval(publishFrame, 1000)`; only after `hello`; `postMessage(frame, location.origin)`.
Verify: `js("__app.lastFrame")` exists and `JSON.stringify(__app.lastFrame).length < 8000`.
Commit: `bridge: frame publisher`.

#### T50 — Command application (iframe → 3D).
`window.addEventListener('message', ...)`: origin check, `parseInbound`, then a single `dispatch(c)`
switch → `engine.apply(c)` + `actuators.set(...)`. Unknown types are logged once, never thrown.
Verify: `js("__app.send({v:1,type:'fan',pct:100})")` → `engine.fan.pct === 100` and blades spin.
Commit: `bridge: command dispatch`.

#### T51 — Selection both ways.
Scene click → `select(id)` → camera `flyTo` + `select` message → dashboard highlights the room.
Dashboard room list click → `focus` → same. Verify: screenshot after clicking `Unit_W2`.
Commit: `bridge: selection`.

#### T52 — Time control and restart.
`speed` 1/10/60, `play`, scenario restart re-seeds the engine and rebuilds detectors. Verify:
`js("__app.send({v:1,type:'speed',x:60})")` then 10 s later `__app.engine.t > 600`.
Commit: `bridge: time control`.

---

### M9 — Verification, performance, demo (T53–T57)

#### T53 — Browser E2E (scripted with the browser tool).
Sequence, each with an assertion:
1. load `http://localhost:5173`, poll `__app.ready` → true;
2. click `Unit_P1` marker → `__app.selected === 'Unit_P1'`, dashboard header shows `Unit_P1`;
3. dashboard `Open W1` → `engine.openings.W1.open === true`, `W1_sash_R.position.x` ≈ 2.45;
4. speed 60, wait 20 s → `engine.zones.ATELIER.T` **drops** and `rhFromW` rises;
5. `fan 100` for 30 s of sim → `zones.ATELIER.pm25` falls by >40 %;
6. screenshot for the record.
Commit: `test: e2e sequence`.

#### T54 — Performance check.
`js("__app.fps")` — count frames over 3 s. Expect **≥ 45 fps** at 1920×1080 on this machine
(1,019 draw calls). If below, do exactly one thing: `THREE.BatchedMesh`/merge by material for
the static families (`RackA_`, `RackB_`, `Pallet*`, `Floor*`, `Wall_*`) and re-measure. Do not
touch the OBJ.
Commit: `perf: merge static families` (only if needed).

#### T55 — `npm run build` and static serve.
```bash
npm run build        # vite v6… ✓ built in ~4 s
npx vite preview --port 4173   # background
curl -sI http://localhost:4173/ | head -1     # HTTP/1.1 200 OK
curl -sI http://localhost:4173/assets/EnviroSense_Dust_AOTN_Phase2.obj | head -1   # 200
```
Commit: `build: static dist`.

#### T56 — Demo script + README.
`README.md`: one-paragraph what-it-is, `npm i && npm run dev`, the 10-minute demo narrative,
the physics table (§4) summarised, and the honest limits (in-silico, single-zone mixing,
no CFD, detector thresholds untuned against field data). Branch/PR per the repo owner's workflow.
Commit: `docs: readme and demo script`.

#### T57 — Update the plan file with what actually happened.
Append a "deviations" section to this file, one line per task that differed, so the next
implementer is not misled.
Commit: `docs: plan deviations`.

---

## 7. Tests and validation summary

| Command | Expected |
|---|---|
| `npm test` | `ℹ pass 34` (or the count at that point), `ℹ fail 0` |
| `npm run check` | `check: all 4 scenario assertions passed` |
| `npm run dev` + browser | plant renders in < 3 s, ≥ 45 fps, clicking a unit logs its id |
| E2E sequence (T53) | 6 assertions pass, screenshot captured |
| `npm run build` | `dist/` built, `index.html` + `dashboard.html` + 28 MB asset copied |

Physics acceptance, restated as numbers the implementer can check by hand:

| Check | Value |
|---|---|
| `esat(20)` | 2333.44 Pa |
| `w(20 °C, 50 %)` | 0.007246 kg/kg |
| Solar elevation, 8 Nov, 12:00, 37.27 °N | 35.42° |
| Window stack flow, ΔT 5 K | 450 m³/h |
| Atelier ACH, W1 open, 2 m/s wind | ≈ 2.3 /h |
| Closed-room dust steady state (C_out 12) | 4.8 µg/m³ |
| Extractor 1200 m³/h → atelier decay τ | ≈ 17 min |
| Magasin closed-room thermal τ | 3.46 h |

---

## 8. Risks, tradeoffs, open questions

| Risk | Handling |
|---|---|
| Physics is plausible, not validated. Users will read it as truth. | Every dashboard footer says "simulated"; README repeats it; the detector thresholds are the report's untuned initials. |
| Single-zone well-mixed rooms; real rooms stratify. | Documented. A zonal/CFD model is out of scope and would not fit in a browser tick. |
| One outdoor reference, eight indoor units vs the report's two nodes. | Framed as the natural scale-up the report's R10 asks for; the detector per unit is identical. |
| 1,019 draw calls may stutter on a weak demo laptop. | Measured 45 fps floor on this machine; one merge step ready if not. |
| The Google Sites dashboard is auth-walled (`sites.google.com/d/…` → `accounts.google.com`). | Dashboard is rebuilt from report Fig. 4 + §V-C; re-skin on request when a published URL/screenshot arrives. |
| Blender's `Dash_*` geometry is a dead picture of a dashboard. | Hidden at load; the HTML panel docks in its place and there is a `dashboard` camera preset aimed at that wall spot. |
| Adding geometry (fan, door leaves) departs from "use the asset as-is". | Only where the asset has no mesh for a thing the brief asks to animate; names are suffixed `_added` so they are easy to find and delete. |
| 28 MB OBJ on a slow first load. | Measured 1.8 s local; glTF/Draco only if a real deployment shows a problem. |

**Open questions** (answer before M7 if possible, none of them block M0–M6):

1. Does the target demo machine have a discrete GPU? (Decides whether T54's merge is mandatory.)
2. Should the dashboard language be English, French, or both? (Scene labels are English; the
   report is English; default English.)
3. Are the report's detector thresholds final for the demo, or should the dashboard expose them
   as editable sliders? (Default: expose λ, P, k, and the four levels — free, and it makes the
   sensitivity story demoable.)
4. Is a real Google Sites skin required for submission, or is the rebuilt Fig. 4 version
   acceptable?

---

## 9. Explicitly not building

No MQTT broker, no SQLite, no ESP32 firmware, no real sensor drivers, no CFD/zonal airflow, no
size-resolved particle bins, no CO₂ tracer (report §V lists it as optional — the mass balance is
already there if it is ever wanted), no deposition module, no exploded-view or exhibition-hall
navigation, no multi-user session, no mobile-optimised 3D controls beyond the bottom-sheet
dashboard, no authentication, no persistence beyond a page reload.

*(Superseded for MQTT, SQLite and the trained model, which the user later asked for: see
README "Backend: MQTT pipeline and the trained model" and `py/train/model_card.md`.)*

---

## 10. Supervisor view — zoomed dashboard iframe (added 2026-11-27)

**Goal.** A supervisor works from the dashboard alone: it fills the window, its buttons act on the
plant, and the 3D sheet can be put away.

**Done**

- `body.supervisor` in `src/app.css` hides `#view`, `#hud`, `#legend`; `#dock` goes to
  `left:0; width:100vw`; `#sup-bar` carries *◧ show 3D* and a dismiss.
- The header **Dashboard** button toggles it (`setSupervisor` in `src/main.js`).
- While the sheet is hidden the renderer call is skipped. Measured cause: at 1440 px the 1,019 draw
  calls pegged the main thread and froze the page within a minute.
- `src/dashboard/dashboard.css`: `#dash-grid` becomes `repeat(auto-fill, minmax(300px,1fr))` above
  900 px (4 columns at 1440), the chart spans two.
- The control deck is pinned outside the scroll area, so fan/machines/weather never scroll away.

**Verified** — dock 420 → 1440 px; 4 columns; all 8 deck rows inside the viewport; a click inside the
iframe still moves the plant (sash 0 → −0.82 m, doors 1.15 → 3.45 m, fan blades 0 → 40 rad,
CNC1 arm −0.18 → +0.18 rad, carriage ±0.30 m).

**Moving-parts audit (same pass).** Sash, doors, fan and machines all animate. One real defect
fixed: P1/P3 share `CNC1_arm` and P2/P4 share the lathe carriage, so a *stopped* twin overwrote the
running one every frame — a single running machine looked frozen. Actuators now write only while
running and restore on the way down.

**Still open.** The chart is thin at wide sizes; give it a taller box when it spans two columns.
The 28 MB OBJ at 1,019 draw calls is the remaining performance cost — a GLB conversion with merged
materials is the candidate, measured before/after, and it must keep object names (picking and the
actuators depend on them).
