# EnviroSense-Dust · digital twin

Browser digital twin of an air-quality monitoring installation, built from the Phase-2
Blender scene and driven by a physically-plausible simulation: diurnal weather, room heat and
humidity balance, dust mass balance with a ventilation network, sensor error models, and the
eight-state dust-ingress detector from the prototype report. An HTML dashboard in an iframe
reads the state and **changes the environment** — it opens the window, rolls the doors, runs
the extractor fan and switches machines on.

Everything in the dashboard is *simulated*. It is not a measurement, not a calibration, and not
a substitute for the experimental plan in the report.

## Run

```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm test           # unit tests (node --test)
npm run check      # headless scenario acceptance (S1..S6)
npm run build      # static dist/
```

## What is modelled

| Domain | Model | Where |
|---|---|---|
| Weather | solar position for 8 Nov at 37.27 °N, diurnal T (16.5 ± 4 K, max 15:00), wind gusts, rain episodes, boundary-layer dust cycle, wet deposition | `src/sim/weather.js` |
| Airflow | stack flow `(1/3)Cd·A·√(2ghΔT/T̄)`, single-sided wind, interior doorway exchange, 0.3 ACH shell leakage, 0–1200 m³/h extractor | `src/sim/airflow.js` |
| Heat/humidity | lumped capacitance per room, UA from the geometry, internal gains, sol-air roof gain, humidity transported as mixing ratio (RH derived) | `src/sim/thermal.js`, `src/sim/psychro.js` |
| Dust | `V·dC/dt = ΣQ·P·C_in − (Q_out + kV/3600)·C + G`, P = 0.8 outside / 1.0 through doors, k = 0.3 /h | `src/sim/dust.js` |
| Sensors | SPS30 gain/offset/noise/packet loss plus hygroscopic growth (none below 60 % RH, ×1.25 at 80 %, ×1.63 at 90 %), SHT31 noise plus self-heating, reed debounce, Table-VI quality flags, injected faults | `src/sim/sensors.js` |
| Detector | 8 states, EWMA baselines (τ 60 min), 1-min medians, Table-VII thresholds and hold times, evidence per event | `src/sim/detector.js` |

## Controls that change the environment

| Control | Physics effect | Visible effect |
|---|---|---|
| Window W1 | atelier λ 0.3 → ~2.3 /h | sash slides, reed LED flips, glass clears |
| Doors P1/P2 | interior openings 4.14 m² | roller leaves slide up |
| Extractor fan | λ up to +3.3 /h | 4-blade fan spins, dust decays in ~35 min |
| Machines P1–P4 | +800 W and +60 µg/m³/h each | machine arms move |
| Weather overrides | wind, rain, injected dust events | sun dims, sky darkens |

## The operator loop

The dashboard is written for a person on shift, not for a wall display:

1. **Alert** — when the detector publishes a state that needs a decision (ingress risk/open/leak,
   indoor source, data fault) the panel opens a card naming the unit, the reason in plain words,
   the evidence (indoor, outdoor, both baselines, opening state, fan, live ACH) and the purge time
   at the current air-exchange rate.
2. **Choice** — the card offers only the actions that would actually address that state:
   *Close W1*, *Start extractor*, *Stop machines*, or *Acknowledge* for a sensor fault.
3. **Proof** — the action is posted to the 3D app, which applies it and echoes it back: the sash
   moves, the fan spins, a toast reads `Operator · W1 closed`, and the card turns green with
   `✓ confirmed — W1 closed · ventilation 0.30 ACH · ingress path shut`. Confirmation is read from
   the plant state, not assumed; if nothing changes within 5 s the card says so.
4. **Record** — every operator action is written into the event timeline in blue, next to the
   detector's own events.

## Demo script (about 60 seconds)

1. Open the page; it starts on scenario **S3** at 09:00.
2. Click **60×** in the control deck (or leave it: the header shows the speed).
3. At ~09:20 the outdoor dust event starts: `OUTDOOR HIGH` on the warehouse units.
4. At ~09:28 W1 opens by itself and the atelier starts ingesting dust — the floor discs turn red,
   the air visibly hazes, and the alert card appears at the top of the panel.
5. Press **Start extractor**: the fan blades spin up, the duct glows, ventilation jumps from ~1.5
   to ~7 ACH, and the card confirms it.
6. Watch the indoor line fall; the detector walks to `RECOVERY`, then `NORMAL`.

## Known limits

Single well-mixed zone per room (no stratification, no CFD); the cutaway's missing south façade
is treated as closed; only airborne PM2.5/PM10 is modelled (no deposited dust); detector
thresholds are the report's untuned initial values; everything is in-silico.
