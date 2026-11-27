import itertools
import math

DT = 60
R2 = math.sqrt(2)
PARAMS = list(itertools.product((0.5, 1.2), (0.05, 0.6), (0.1, 0.8), (1.0, 6.0)))
HOLD = {'NORMAL': 3, 'OUTDOOR_HIGH': 1, 'INGRESS_RISK': .5, 'INGRESS_OPEN': 1,
        'INGRESS_LEAK': 3, 'INDOOR_SOURCE': 2, 'RECOVERY': 2, 'DATA_FAULT': 1}


def ensemble_bound(co, win, ci):
    models = [0.0] * 16
    out = []
    last = None
    for outdoor, opened, indoor in zip(co, win, ci):
        if outdoor is not None and math.isfinite(outdoor):
            last = outdoor
        if last is None:
            out.append(float('nan')); continue
        for j, (p, k, lc, lo) in enumerate(PARAMS):
            lam = lo if opened else lc
            models[j] = max(0, models[j] + (lam*p*last-(lam+k)*models[j]) / 60)
        out.append(max(models))
    return out


class Detector:
    def __init__(self, node=''):
        self.node, self.state = node, 'NORMAL'
        self.base_in = self.base_out = None
        self.hist, self.last_open = [], None
        self.missing, self.pending, self.pending_min = 0, None, 0
        self.model_c = [None] * 16

    def update(self, t, ci, co, opened=False, trusted=True, st=0, rh_in=50, rh_out=50):
        vals = (ci, co)
        if not all(x is not None and math.isfinite(x) for x in vals):
            self.missing += 1
        else:
            self.missing = 0
        ci = ci if ci is not None and math.isfinite(ci) else (self.hist[-1][1] if self.hist else 0)
        co = co if co is not None and math.isfinite(co) else (self.hist[-1][2] if self.hist else ci)
        if opened: self.last_open = t
        self.hist.append((t, ci, co, bool(opened)))
        self.hist = [x for x in self.hist if t-x[0] <= 1800]
        def ago(sec):
            return next((x for x in reversed(self.hist) if x[0] <= t-sec), self.hist[0])
        prev = ago(300)
        if self.base_in is None: self.base_in, self.base_out = ci, co
        if not hasattr(self, 'models'): self.models = [ci] * 16
        for j, (p, k, lc, lo) in enumerate(PARAMS):
            lam = lo if opened else lc
            self.models[j] = max(0, self.models[j] + (lam*p*co-(lam+k)*self.models[j])/60)
        c_up = max(self.models)
        tr = ci-prev[1]
        opened_recent = bool(opened or self.last_open is not None and t-self.last_open < 900)
        hi = co-self.base_out > 15 and co > ci+10
        rise = ci-self.base_in > 4 and tr > .5
        elev = ci-self.base_in > 4
        ms = 2*R2*(2+.07*c_up)
        src_level = ci-c_up > ms and tr > -.5
        lam_hi = 6 if opened_recent else .8
        dmax = max(lam*(p*co-ci) - k*ci for p,k,lc,lo in PARAMS for lam in [lo if opened_recent else lc])
        mr = 2.4+(5/60)*lam_hi*(2+.07*co)
        src = src_level or (tr-dmax*(5/60) > mr and tr > 0.5)
        # one lost packet is not a fault: the report asks for 12 missing minutes, or a physical
        # cause (status register, condensation). `trusted` only feeds the evidence checklist.
        fault = self.missing >= 12 or st != 0 or rh_in > 90 or rh_out > 90
        candidate = ('DATA_FAULT' if fault else 'INDOOR_SOURCE' if src else
                     'INGRESS_OPEN' if hi and rise and opened_recent else
                     'INGRESS_LEAK' if hi and rise else
                     'INGRESS_RISK' if hi and opened_recent and co > ci+1.5*R2*(2+.07*co) else
                     'OUTDOOR_HIGH' if hi else 'RECOVERY' if elev else 'NORMAL')
        if candidate == self.state:
            self.pending, self.pending_min = None, 0
        else:
            if candidate != self.pending: self.pending, self.pending_min = candidate, 0
            self.pending_min += 1
            if self.pending_min >= HOLD[candidate]: self.state, self.pending, self.pending_min = candidate, None, 0
        if self.state == 'NORMAL':
            a=1-math.exp(-1/60)
            self.base_in += a*(ci-self.base_in); self.base_out += a*(co-self.base_out)
        evidence=[hi, bool(opened), rise, ci <= c_up, bool(trusted and st == 0)]
        return {'node':self.node,'class':self.state,'evidence':evidence,'c_up':c_up,'co':co,'ci':ci,'t':t}
