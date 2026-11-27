# MQTT gateway

Start the existing broker, then run from the repository root:

```sh
py/.venv/bin/python -m py.gateway.main
```

The gateway stores validated telemetry in `data/gateway.db` (WAL), with `telemetry`, `node_status`, `events`, and `forecast` tables. One-minute medians feed each indoor detector; events and action alerts publish to `aotn/bizerte/events` and `aotn/bizerte/alerts`. A trained `py/train/model.json` enables the 30-minute outdoor forecast; absent model files are reported and forecasts are omitted.

Replay one-minute detector traces without MQTT:

```sh
py/.venv/bin/python -m py.gateway.replay trace.json
```

Trace entries use `t` seconds and `co`, `ci`, `open`, `trusted` values.
