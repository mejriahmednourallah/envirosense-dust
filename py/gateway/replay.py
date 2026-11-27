import argparse, json
from .detector import Detector

def main():
    ap=argparse.ArgumentParser(); ap.add_argument('trace'); args=ap.parse_args()
    d=Detector('replay')
    with open(args.trace) as f: trace=json.load(f)
    for x in trace:
        ev=d.update(x['t'],x.get('ci'),x.get('co'),bool(x.get('open')),bool(x.get('trusted',True)))
        print(json.dumps({'t':x['t'],'state':ev['class'],'c_up':ev['c_up']}))
if __name__=='__main__': main()
