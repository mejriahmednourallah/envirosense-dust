# Beijing PM2.5 forecast training

Provenance: UCI dataset 501, Beijing Multi-Site Air Quality Data, downloaded from the UCI static ZIP. This run uses all 12 station CSVs (2013-03-01 through 2017-02-28). CSV hours with missing PM2.5/weather and rows without complete 3-hour lag history are dropped. Target is midpoint interpolation between hourly PM2.5 observations (30 minutes ahead); the source itself is hourly, so this is an approximation rather than a measured half-hour target.

Features, in model order: `hour_sin`, `hour_cos`, `month_sin`, `month_cos`, `TEMP`, `RH`, `DEWP`, `pm25_lag1h`, `pm25_lag3h`. Holdout is the chronologically last 20%; no shuffle. HistGradientBoosting is exported when its tree representation passes parity, Ridge is fallback.

Intended use: forecast outdoor PM2.5 30 minutes ahead. This is not indoor dust calibration and not a detector. Beijing outdoor station data may not transfer to the deployment site; missing hourly records and interpolation constrain validation.

## Reproduce

From repository root, with the provided environment (no installation required):

```sh
py/.venv/bin/python -c "import urllib.request; urllib.request.urlretrieve('https://archive.ics.uci.edu/static/public/501/beijing+multi+site+air+quality+data.zip','data/beijing.zip')"
py/.venv/bin/python -c "import zipfile; z=zipfile.ZipFile('data/beijing.zip'); z.extractall('data'); zipfile.ZipFile('data/PRSA2017_Data_20130301-20170228.zip').extractall('data/stations')"
py/.venv/bin/python py/train/train.py
py/.venv/bin/python py/train/test_parity.py
```

`train.py` also downloads/extracts if needed. Outputs: `py/train/model.json`, `py/train/metrics.json`, `tests/fixtures/model-parity.json`.
