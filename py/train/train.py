import json
from pathlib import Path
import zipfile
import urllib.request
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'data'
# pm25_now is essential: without it the model cannot even reproduce persistence, let alone beat it.
# The live gateway builds the same vector from the node's last hour of 1-min medians.
FEATURES = ['hour_sin', 'hour_cos', 'month_sin', 'month_cos', 'TEMP', 'RH', 'DEWP', 'pm25_now', 'pm25_lag1h', 'pm25_lag3h']
URL = 'https://archive.ics.uci.edu/static/public/501/beijing+multi+site+air+quality+data.zip'

# A 30-minute lead on hourly data is half an interpolation step, so persistence is unbeatable there.
# The study below measures each horizon against persistence and only exports one that wins.
LEADS = (0.5, 1, 2, 3, 6)


def load_data(lead_h=0.5):
    archive = DATA / 'beijing.zip'
    if not archive.exists():
        DATA.mkdir(exist_ok=True)
        urllib.request.urlretrieve(URL, archive)
    with zipfile.ZipFile(archive) as z:
        inner = next((n for n in z.namelist() if n.endswith('.zip')), None)
        if inner:
            z.extract(inner, DATA)
    nested = DATA / 'PRSA2017_Data_20130301-20170228.zip'
    folder = DATA / 'stations'
    if nested.exists() and not folder.exists():
        with zipfile.ZipFile(nested) as z:
            z.extractall(folder)
    files = sorted(folder.rglob('*.csv'))
    frames = []
    for f in files:
        d = pd.read_csv(f).replace('NA', np.nan)
        d['ts'] = pd.to_datetime(d[['year', 'month', 'day', 'hour']])
        d = d.sort_values('ts').set_index('ts')
        pm = pd.to_numeric(d['PM2.5'], errors='coerce')
        temp = pd.to_numeric(d['TEMP'], errors='coerce')
        dew = pd.to_numeric(d['DEWP'], errors='coerce')
        x = pd.DataFrame(index=d.index)
        x['hour_sin'] = np.sin(2 * np.pi * d.index.hour / 24)
        x['hour_cos'] = np.cos(2 * np.pi * d.index.hour / 24)
        x['month_sin'] = np.sin(2 * np.pi * (d.index.month - 1) / 12)
        x['month_cos'] = np.cos(2 * np.pi * (d.index.month - 1) / 12)
        x['TEMP'] = temp
        x['DEWP'] = dew
        es = lambda t: 610.94 * np.exp(17.625 * t / (t + 243.04))
        x['RH'] = 100 * es(dew) / es(temp)
        x['pm25_lag1h'] = pm.shift(1).rolling(1, min_periods=1).mean()
        x['pm25_lag3h'] = pm.shift(1).rolling(3, min_periods=3).mean()
        x['pm25_now'] = pm
        x['y'] = 0.5 * (pm + pm.shift(-1)) if lead_h == 0.5 else pm.shift(-int(lead_h))
        x['current'] = pm
        frames.append(x)
    return pd.concat(frames).dropna(subset=FEATURES + ['y', 'current']).sort_index()


def predict_export(m, x):
    out = np.full(len(x), m['base'], dtype=float)
    for tr in m['trees']:
        for i, row in enumerate(x):
            n = 0
            while tr['nodes'][n]['f'] != -1:
                q = tr['nodes'][n]
                n = q['l'] if row[q['f']] <= q['t'] else q['r']
            out[i] += tr['nodes'][n]['v']
    return out


def fit_one(lead_h):
    """Train one horizon and score it against persistence (predict the current value)."""
    df = load_data(lead_h)
    X = df[FEATURES].to_numpy(float)
    y = df.y.to_numpy(float)
    split = int(len(df) * .8)
    Xt, Xv = X[:split], X[split:]
    yt, yv = y[:split], y[split:]
    h = HistGradientBoostingRegressor(max_iter=100, random_state=42).fit(Xt, yt)
    pred = h.predict(Xv)
    base = df.current.to_numpy()[split:]
    metrics = {'mae': float(mean_absolute_error(yv, pred)), 'rmse': float(np.sqrt(mean_squared_error(yv, pred))),
               'r2': float(r2_score(yv, pred)), 'n_train': int(split), 'n_test': int(len(yv))}
    persistence = {'mae': float(mean_absolute_error(yv, base)), 'rmse': float(np.sqrt(mean_squared_error(yv, base))),
                   'r2': float(r2_score(yv, base))}
    return {'lead_h': lead_h, 'model': metrics, 'persistence': persistence,
            'gain_mae': persistence['mae'] - metrics['mae'], 'h': h, 'Xv': Xv}


def export(r):
    h = r['h']
    model = {'format': 'trees-v1', 'version': 1, 'features': FEATURES, 'lead_h': r['lead_h'],
             'base': float(h._baseline_prediction[0, 0]), 'trees': [],
             'metrics': r['model'], 'persistence': r['persistence']}
    try:
        for predictor in h._predictors:
            tree = predictor[0]
            nodes = []
            for node in tree.nodes:
                leaf = bool(node['is_leaf'])
                nodes.append({'f': -1 if leaf else int(node['feature_idx']), 't': float(node['num_threshold']),
                              'l': int(node['left']), 'r': int(node['right']), 'v': float(node['value'])})
            model['trees'].append({'nodes': nodes})
        rng = np.random.default_rng(42)
        pick = rng.choice(len(r['Xv']), 200, replace=False)
        check = predict_export(model, r['Xv'][pick])
        sk = h.predict(r['Xv'][pick])
        if not np.allclose(check, sk, rtol=1e-6, atol=1e-6):
            raise ValueError('export does not reproduce sklearn')
    except Exception as exc:
        print(f'export fallback: {exc}')
        model = {'format': 'linear-v1', 'version': 1, 'features': FEATURES, 'lead_h': r['lead_h'],
                 'metrics': r['model'], 'persistence': r['persistence']}
    return model


def main():
    results = []
    for lead in LEADS:
        r = fit_one(lead)
        results.append(r)
        print(f"lead {lead:>4} h  model MAE {r['model']['mae']:7.3f}  persistence {r['persistence']['mae']:7.3f}"
              f"  gain {r['gain_mae']:+7.3f}  R2 {r['model']['r2']:.4f}")

    table = {str(r['lead_h']): {'model': r['model'], 'persistence': r['persistence'], 'gain_mae': r['gain_mae']} for r in results}
    winners = [r for r in results if r['gain_mae'] > 0]
    chosen = min(winners, key=lambda r: r['lead_h']) if winners else None
    (ROOT / 'py/train/metrics.json').write_text(json.dumps({'leads': table, 'chosen_lead_h': chosen['lead_h'] if chosen else None}, indent=2))

    if chosen is None:
        print('no horizon beats persistence: the model is not deployed')
        return

    model = export(chosen)
    rows = []
    if model.get('trees') or model['format'] == 'linear-v1':
        idx = np.linspace(0, len(chosen['Xv']) - 1, 20, dtype=int)
        for i in idx:
            feature_row = [round(float(a), 6) for a in chosen['Xv'][i]]
            yhat = (float(np.dot(feature_row, model['weights']) + model['bias'])
                    if model['format'] == 'linear-v1' else float(predict_export(model, np.array([feature_row]))[0]))
            rows.append({'x': feature_row, 'y': round(yhat, 6)})
    (ROOT / 'py/train/model.json').write_text(json.dumps(model, indent=2))
    (ROOT / 'tests/fixtures/model-parity.json').write_text(json.dumps({'model': model['format'], 'rows': rows}, indent=2))
    print(json.dumps({'chosen_lead_h': chosen['lead_h'], 'holdout': chosen['model'],
                      'persistence': chosen['persistence'], 'format': model['format']}, indent=2))


if __name__ == '__main__':
    main()
