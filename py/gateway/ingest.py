import json, math, os, sqlite3, threading
from datetime import datetime
import paho.mqtt.client as mqtt

ROOT=os.path.abspath(os.path.join(os.path.dirname(__file__),'../..'))
DB=os.path.join(ROOT,'data','gateway.db')
NODES={'Node_OUT'}|{f'Unit_{z}{i}' for z in 'PW' for i in range(1,5)}
SCHEMA='create table if not exists telemetry(ts text,node text,pm25 real,pm10 real,t real,rh real,open integer,st integer,q text,seq integer, primary key(node,seq)); create index if not exists telemetry_node_ts on telemetry(node,ts); create table if not exists node_status(node text primary key,payload text,updated text); create table if not exists events(id integer primary key,ts text,node text,class text,payload text); create table if not exists forecast(id integer primary key,ts text,payload text);'

def connect_db(path=DB):
    os.makedirs(os.path.dirname(path),exist_ok=True); db=sqlite3.connect(path,check_same_thread=False)
    db.execute('pragma journal_mode=WAL'); db.executescript(SCHEMA); db.commit(); return db

def valid(p):
    try:
        if not isinstance(p,dict) or p.get('v')!=2 or p.get('node') not in NODES or not isinstance(p.get('seq'),int) or p['seq']<0: return False
        datetime.fromisoformat(p['ts'].replace('Z','+00:00'))
        for k,lo,hi in [('pm25',0,2000),('pm10',0,2000),('t',-50,100),('rh',0,100),('open',0,1),('st',0,65535)]:
            if isinstance(p.get(k),bool) or not isinstance(p.get(k),(int,float)) or not lo<=p[k]<=hi: return False
        return p.get('q') in ('TRUSTED','CAUTION','UNTRUSTED')
    except (ValueError,TypeError,KeyError): return False

class Ingest:
    def __init__(self,db,host='127.0.0.1',port=1883):
        self.db=db; self.lock=threading.Lock(); self.seq={r[0]:r[1] for r in db.execute('select node,max(seq) from telemetry group by node')}
        self.client=mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        self.client.on_connect=self.on_connect; self.client.on_message=self.on_message
        self.client.connect(host,port,60); self.client.loop_start()
    def on_connect(self,c,u,f,rc,props): c.subscribe([('aotn/bizerte/+/telemetry',1),('aotn/bizerte/+/status',1)])
    def on_message(self,c,u,m):
        try: p=json.loads(m.payload)
        except (ValueError,UnicodeDecodeError): return
        node=m.topic.split('/')[-2]
        with self.lock:
            if m.topic.endswith('/status'):
                self.db.execute('insert or replace into node_status values(?,?,?)',(node,json.dumps(p),datetime.utcnow().isoformat())); self.db.commit(); return
            if not valid(p) or p['node']!=node or p['seq']<=self.seq.get(node,-1): return
            self.db.execute('insert into telemetry values(?,?,?,?,?,?,?,?,?,?)',(p['ts'],node,p['pm25'],p['pm10'],p['t'],p['rh'],p['open'],p['st'],p['q'],p['seq']))
            self.db.commit(); self.seq[node]=p['seq']
