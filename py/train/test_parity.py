import json
import numpy as np
from train import FEATURES, load_data, predict_export
from sklearn.ensemble import HistGradientBoostingRegressor

ROOT = __import__('pathlib').Path(__file__).resolve().parents[2]
model=json.loads((ROOT/'py/train/model.json').read_text())
# the export is at a chosen horizon: the parity run must use the same one
lead=model.get('lead_h', 0.5)
df=load_data(lead); X=df[FEATURES].to_numpy(float); y=df.y.to_numpy(float); split=int(len(df)*.8)
fixture=json.loads((ROOT/'tests/fixtures/model-parity.json').read_text())
if model['format']=='trees-v1':
    h=HistGradientBoostingRegressor(max_iter=100,random_state=42).fit(X[:split],y[:split])
    exported=predict_export(model,X[split:split+200]); expected=h.predict(X[split:split+200])
    assert np.allclose(exported,expected,rtol=1e-6,atol=1e-6)
    assert len(fixture['rows'])==20 and fixture['model']=='trees-v1'
    assert np.allclose([r['y'] for r in fixture['rows']], [predict_export(model,np.array([r['x']]))[0] for r in fixture['rows']], atol=1e-6)
else:
    assert model['format']=='linear-v1'
print('parity ok')
