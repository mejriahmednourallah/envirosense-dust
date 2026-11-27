// Smoke test for the broker: one client over TCP, one over WebSocket, both must receive.
import mqtt from 'mqtt';

const c = mqtt.connect('mqtt://127.0.0.1:1883', { clientId: 'probe-tcp' });
const w = mqtt.connect('ws://127.0.0.1:8883', { clientId: 'probe-ws' });
let n = 0;
const done = (who, topic, msg) => {
  console.log(`${who} got ${topic} ${msg}`);
  if (++n >= 2) { console.log('OK both transports received'); c.end(true); w.end(true); process.exit(0); }
};
c.on('connect', () => c.subscribe('test/#'));
c.on('message', (t, m) => done('tcp', t, m.toString()));
w.on('connect', () => w.subscribe('test/#'));
w.on('message', (t, m) => done('ws ', t, m.toString()));
c.on('error', (e) => console.log('tcp err', e.message));
w.on('error', (e) => console.log('ws err', e.message));
setTimeout(() => { console.log('TIMEOUT', n); process.exit(1); }, 12000);
