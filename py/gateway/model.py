"""Evaluate the exported forecast model (trees-v1 / linear-v1) on live telemetry.

The JSON schema is the one py/train/train.py writes: node keys f/t/l/r/v, ordered by the
`features` list stored in the file itself, so the feature order cannot drift between languages.
"""
import json
import math
import os
import statistics
from datetime import datetime

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PATH = os.path.join(ROOT, 'py', 'train', 'model.json')


def _raw(model, x):
    if model['format'] == 'linear-v1':
        return model.get('bias', 0.0) + sum(w * v for w, v in zip(model['weights'], x))
    total = model.get('base', 0.0)
    for tree in model['trees']:
        nodes = tree['nodes']
        i = 0
        while nodes[i]['f'] >= 0:
            n = nodes[i]
            i = n['l'] if x[n['f']] <= n['t'] else n['r']
        total += nodes[i]['v']
    return total


def predict(model, features):
    """features: dict keyed by name, consumed in model['features'] order."""
    return _raw(model, [float(features[k]) for k in model['features']])


def load(path=PATH):
    if not os.path.exists(path):
        return None
    with open(path) as f:
        return json.load(f)


def es(t):
    return 610.94 * math.exp(17.625 * t / (t + 243.04))


def _minute_medians(rows):
    buckets = {}
    for ts, pm, _t, _rh in rows:
        if pm is None:
            continue
        buckets.setdefault(ts[:16], []).append(pm)
    return [(m, statistics.median(v)) for m, v in sorted(buckets.items())]


def features_from(rows):
    """Build the model vector from at least 3 h of telemetry rows [(ts, pm25, t, rh)] ascending."""
    mins = _minute_medians(rows)
    if len(mins) < 60:
        return None
    now = [v for _, v in mins[-60:]]
    lag1 = [v for _, v in mins[-120:-60]] or now
    lag3 = [v for _, v in mins[-180:-60]] or lag1
    ts, _pm, temp, rh = rows[-1]
    dt = datetime.fromisoformat(str(ts).replace('Z', '+00:00'))
    hour = dt.hour + dt.minute / 60
    rh = max(1.0, min(100.0, float(rh)))
    dewp = float(temp) - (100 - rh) / 5.0
    return {
        'hour_sin': math.sin(2 * math.pi * hour / 24),
        'hour_cos': math.cos(2 * math.pi * hour / 24),
        'month_sin': math.sin(2 * math.pi * (dt.month - 1) / 12),
        'month_cos': math.cos(2 * math.pi * (dt.month - 1) / 12),
        'TEMP': float(temp),
        'RH': rh,
        'DEWP': dewp,
        'pm25_now': statistics.mean(now),
        'pm25_lag1h': statistics.mean(lag1),
        'pm25_lag3h': statistics.mean(lag3),
    }


def forecast(db, node='Node_OUT'):
    """One forecast for the outdoor reference node, or None when history is too short."""
    model = load()
    if model is None:
        return None
    rows = db.execute(
        'select ts, pm25, t, rh from telemetry where node = ? order by ts desc limit 400', (node,)
    ).fetchall()
    rows.reverse()
    rows = [r for r in rows if r[1] is not None]
    if len(rows) < 60:
        return None
    feats = features_from(rows)
    if feats is None:
        return None
    try:
        y = predict(model, feats)
    except KeyError:
        return None
    rmse = (model.get('metrics') or {}).get('rmse')
    return {
        'node': node,
        'pm25_lead': round(y, 1),
        'lead_h': model.get('lead_h', 1),
        'lo': round(y - rmse, 1) if rmse else None,
        'hi': round(y + rmse, 1) if rmse else None,
        'rmse': round(rmse, 1) if rmse else None,
        'model': model.get('format'),
        'model_mae': (model.get('metrics') or {}).get('mae'),
        'persistence_mae': (model.get('persistence') or {}).get('mae'),
    }
