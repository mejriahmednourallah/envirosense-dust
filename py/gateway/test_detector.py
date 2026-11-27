import unittest
from .detector import Detector, ensemble_bound

class DetectorTests(unittest.TestCase):
    def run_seq(self, d, seq):
        return [d.update(i*60,**x) for i,x in enumerate(seq)]
    def test_quiet(self):
        d=Detector('x'); self.run_seq(d,[dict(ci=8,co=12,opened=False,trusted=True) for _ in range(120)])
        self.assertEqual(d.state,'NORMAL')
    def test_open_ingress(self):
        d=Detector('x'); seq=[dict(ci=8,co=12,opened=False,trusted=True) for _ in range(60)]
        seq += [dict(ci=8+(i-60)*.25,co=50,opened=i>=65,trusted=True) for i in range(60,120)]
        self.run_seq(d,seq); self.assertEqual(d.state,'INGRESS_OPEN')
    def test_source_ramp(self):
        d=Detector('x'); seq=[dict(ci=8,co=12,opened=False,trusted=True) for _ in range(60)]
        seq += [dict(ci=8+(i-60)*1.5,co=12,opened=False,trusted=True) for i in range(60,100)]
        self.run_seq(d,seq); self.assertEqual(d.state,'INDOOR_SOURCE')
    def test_rh_fault(self):
        d=Detector('x'); [d.update(i*60,8,12,rh_in=95) for i in range(3)]
        self.assertEqual(d.state,'DATA_FAULT')
    def test_bound_converges(self):
        b=ensemble_bound([50.0]*300,[False]*300,[0.0]*300)[-1]
        self.assertLess(abs(b-1.2*.8/(.8+.05)*50)/(1.2*.8/(.8+.05)*50),.05)
if __name__=='__main__': unittest.main()
