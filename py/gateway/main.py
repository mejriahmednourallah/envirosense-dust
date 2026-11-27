"""Gateway runtime: telemetry -> SQLite -> v2 detector -> events/alerts/forecast.

Clock note: the twin publishes *simulated* timestamps and runs faster than real time, so the
gateway advances on its own step counter (one detector step per cycle) instead of wall minutes.
That keeps the hold times meaningful at any simulation speed.
"""
import json
import signal
import statistics
import time
from datetime import datetime, timezone

import paho.mqtt.client as mqtt

from .detector import Detector
from .ingest import connect_db, Ingest
from .model import forecast

UNITS = [f'Unit_{z}{i}' for z in 'PW' for i in range(1, 5)]
CYCLE_S = 2.0          # wall seconds per detector step
WINDOW = 60            # rows per node used for the 1-minute median
ALERT_CLASSES = ('INGRESS_OPEN', 'INGRESS_LEAK', 'INDOOR_SOURCE', 'DATA_FAULT')


def window(db, node, n=WINDOW):
    rows = db.execute(
        'select pm25, pm10, t, rh, open, st, q from telemetry where node = ? order by rowid desc limit ?',
        (node, n),
    ).fetchall()
    rows.reverse()
    return rows


def med(values):
    vals = [v for v in values if v is not None]
    return statistics.median(vals) if vals else None


def main():
    db = connect_db()
    ing = Ingest(db)
    # The ingest thread owns `db`; a shared connection interleaves transactions and commit()
    # then fails with "no transaction is active". The loop gets its own handle.
    wdb = connect_db()
    pub = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    pub.connect('127.0.0.1', 1883, 60)
    pub.loop_start()

    detectors = {n: Detector(n) for n in UNITS}
    alive = True

    def stop(*_):
        nonlocal alive
        alive = False

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    step = 0
    print('gateway: listening on aotn/bizerte/+/telemetry', flush=True)
    try:
        while alive:
            time.sleep(CYCLE_S)
            step += 1
            t = step * 60
            out = window(wdb, 'Node_OUT')
            co = med([r[0] for r in out])
            rh_out = out[-1][3] if out and out[-1][3] is not None else 50.0
            for node, det in detectors.items():
                ind = window(wdb, node)
                cin = med([r[0] for r in ind])
                trusted = bool(ind) and ind[-1][6] != 'UNTRUSTED'
                st = (ind[-1][5] or 0) if ind else 0
                opened = any(r[4] for r in ind)
                rh_in = ind[-1][3] if ind and ind[-1][3] is not None else 50.0
                ev = det.update(t, cin, co, opened, trusted, st, rh_in, rh_out)
                ev = {**ev, 'node': node, 't': t}
                wdb.execute(
                    'insert into events(ts, node, class, payload) values(?,?,?,?)',
                    (datetime.now(timezone.utc).isoformat(), node, ev.get('class'), json.dumps(ev)),
                )
                pub.publish('aotn/bizerte/events', json.dumps(ev), qos=1)
                if ev.get('class') in ALERT_CLASSES:
                    pub.publish('aotn/bizerte/alerts', json.dumps(ev), qos=1)
            f = forecast(wdb)
            if f:
                wdb.execute('insert into forecast(ts, payload) values(?,?)',
                           (datetime.now(timezone.utc).isoformat(), json.dumps(f)))
                pub.publish('aotn/bizerte/forecast', json.dumps(f), qos=1)
            wdb.commit()
    finally:
        try:
            ing.client.loop_stop()
            ing.client.disconnect()
        except Exception:
            pass
        pub.loop_stop()
        pub.disconnect()
        wdb.close()
        db.close()
        print(f'gateway: stopped after {step} steps', flush=True)


if __name__ == '__main__':
    main()
