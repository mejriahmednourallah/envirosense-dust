export const HOLD = { NORMAL: 180, OUTDOOR_HIGH: 60, INGRESS_RISK: 30, INGRESS_OPEN: 60, INGRESS_LEAK: 180, INDOOR_SOURCE: 60, RECOVERY: 120, DATA_FAULT: 60 };
export const TH = { outElev: 15, outAboveIn: 10, inElev: 4, trend: 0.5, srcMargin: 5, openMemory: 900, baselineTau: 3600 };
export function minuteMedian(samples) {
  const xs = samples.filter(Number.isFinite).sort((a,b)=>a-b);
  if (!xs.length) return null;
  const m = xs.length >> 1;
  return xs.length % 2 ? xs[m] : (xs[m-1] + xs[m]) / 2;
}
export class Detector {
  constructor(id) {
    this.id=id; this.t=0; this.state='NORMAL'; this.cand=null; this.candSince=null;
    this.baseIn=null; this.baseOut=null; this.hist=[]; this.events=[]; this.lastOpen=-Infinity; this.missingSince=null;
  }
  update({ t, cin, cout, open=false, trusted=true }) {
    this.t=t;
    if (open) this.lastOpen=t;
    if (!trusted) { if (this.missingSince===null) this.missingSince=t; } else this.missingSince=null;
    this.hist.push({t,cin,cout}); this.hist=this.hist.filter(x=>t-x.t<=1800);
    if (this.baseIn===null) { this.baseIn=cin; this.baseOut=cout; }
    const old=this.hist.find(x=>t-x.t>=300) ?? this.hist[0];
    const rise=cin-this.baseIn>TH.inElev && cin-old.cin>TH.trend;
    const high=cout-this.baseOut>TH.outElev && cout>cin+TH.outAboveIn;
    const opened=open || t-this.lastOpen<TH.openMemory;
    const outdoorMax=Math.max(...this.hist.map(x=>x.cout));
    let next='NORMAL';
    if (this.missingSince!==null && t-this.missingSince>=60) next='DATA_FAULT';
    else if (rise && cin>outdoorMax+TH.srcMargin) next='INDOOR_SOURCE';
    else if (rise && high && opened) next='INGRESS_OPEN';
    else if (high && open) next='INGRESS_RISK';
    else if (rise && !opened) next='INGRESS_LEAK';
    else if (high) next='OUTDOOR_HIGH';
    else if (cin-this.baseIn>1.5) next='RECOVERY';
    if (next===this.state) { this.cand=null; this.candSince=null; }
    else {
      if (this.cand!==next) { this.cand=next; this.candSince=t; }
      if (t-this.candSince>=HOLD[next]) {
        this.state=next; this.cand=null; this.candSince=null;
        this.events.push({ id:this.id, t, state:next, cin, cout, open, trusted });
      }
    }
    if (this.state==='NORMAL' && trusted && !rise && !high) {
      const a=1-Math.exp(-(this.hist.at(-1)?.t-(this.hist.at(-2)?.t ?? t))/TH.baselineTau);
      this.baseIn += a*(cin-this.baseIn); this.baseOut += a*(cout-this.baseOut);
    }
    return this.state;
  }
}
