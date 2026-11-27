# Model card — outdoor PM2.5 forecast

## What it is
A `HistGradientBoostingRegressor` (100 iterations, `random_state=42`) trained on the UCI *Beijing
Multi-Site Air Quality* dataset — 12 stations, 401,307 usable hourly rows (2013-03-01–2017-02-28),
chronological 80/20 split (321,045 train / 80,262 test). It predicts outdoor PM2.5 **`lead_h` hours
ahead** from time-of-day, month, temperature, relative humidity, dew point, and three PM2.5 history
terms (`pm25_now`, `pm25_lag1h`, `pm25_lag3h`).

`pm25_now` is essential: an earlier version used only lags and lost to persistence at *every*
horizon, because it could not even reconstruct the current value.

## Horizon study
Persistence = "the next value equals the current hourly mean".

| lead | model MAE | persistence MAE | gain | model R² |
|-----:|----------:|----------------:|-----:|---------:|
| 0.5 h | 5.07 | 5.03 | **−0.04** | 0.9846 |
| 1 h | 9.80 | 10.07 | **+0.27** | 0.9489 |
| 2 h | 15.91 | 16.30 | **+0.40** | 0.8744 |
| 3 h | 20.52 | 21.13 | **+0.61** | 0.8035 |
| 6 h | 30.23 | 31.94 | **+1.70** | 0.6257 |

The 30-minute target is an interpolation of two adjacent hourly readings, so persistence is
near-oracle there and no model can win. `py/train/train.py` therefore deploys the **shortest
horizon that actually beats persistence: 1 h**. If no horizon wins, it deploys nothing and says so.

## Export and parity
`py/train/model.json` is `trees-v1`: `{features[], base, lead_h, trees[{nodes[{f,t,l,r,v}]}]}`,
`f = -1` marking a leaf. The same file is evaluated by `py/gateway/model.py` and `src/model.js`;
both are checked against `tests/fixtures/model-parity.json` (20 held-out rows) and agree to
**< 1e-6**.

## Intended use
Outdoor PM2.5 forecast only — not an indoor calibration, not a detector, not a measurement.

## Honest limits
- The gain is **small**: 2.7 % MAE at 1 h, 5.3 % at 6 h. PM2.5 is dominated by its own recent
  history; weather adds a modest correction.
- Trained on **Beijing**, applied to a **Bizerte** twin. It supplies a plausible outdoor boundary
  condition, not a local forecast. Do not present it as validated for this site.
- Hourly resolution; sub-hourly dynamics are not represented.
- In model mode the twin relaxes its outdoor level toward the forecast (τ ≈ 100 s) instead of
  recomputing it from the physical model, so the displayed environment *is* model-driven — visible
  in the panel as `environment: model`.

## Reproduction
`py/.venv/bin/python py/train/train.py` retrains the study and rewrites `model.json`,
`metrics.json` and the parity fixture. `py/.venv/bin/python py/train/test_parity.py` refits
deterministically and checks the JSON export against sklearn; `node --test tests/model.test.mjs`
checks the JS evaluator against the same fixture.
