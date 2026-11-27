// Watch the broker: prints a summary of what the twin publishes and what the gateway answers.
// Usage: node scripts/mqtt-watch.mjs [seconds]
import mqtt from 'mqtt';

const secs = Number(process.argv[2] ?? 6);
const c = mqtt.connect('mqtt://127.0.0.1:1883', { clientId: `watch-${Date.now()}` });
const nodes = new Map();
const events = [];
let forecast = 0;

c.on('connect', () => c.subscribe(['aotn/bizerte/+/telemetry', 'aotn/bizerte/events', 'aotn/bizerte/forecast'], { qos: 1 }));
c.on('message', (t, buf) => {
  if (t.endsWith('/telemetry')) {
    try {
      const p = JSON.parse(buf.toString());
      nodes.set(p.node, (nodes.get(p.node) ?? 0) + 1);
    } catch { /* ignore */ }
  } else if (t.endsWith('/events')) {
    events.push(buf.toString().slice(0, 120));
  } else if (t.endsWith('/forecast')) {
    forecast += 1;
  }
});

setTimeout(() => {
  const total = [...nodes.values()].reduce((a, b) => a + b, 0);
  console.log(JSON.stringify({ seconds: secs, telemetryTotal: total, perNode: Object.fromEntries(nodes), events: events.length, forecast }, null, 1));
  if (events.length) console.log('last event:', events.at(-1));
  c.end(true);
}, secs * 1000);
