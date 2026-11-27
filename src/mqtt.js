// Browser side of the MQTT link: telemetry out, gateway events/forecast in.
// Topics and payload follow the v2 report (Table V).
import mqtt from 'mqtt';

export const SITE = 'bizerte';

const topic = (suffix) => `aotn/${SITE}/${suffix}`;

export function createLink({ url = 'ws://127.0.0.1:8883', onEvent, onForecast, onStatus } = {}) {
  const client = mqtt.connect(url, {
    clientId: `twin-${Math.random().toString(16).slice(2, 10)}`,
    clean: true,
    reconnectPeriod: 3000,
    connectTimeout: 4000,
  });

  const state = { connected: false, lastError: null, sent: 0, received: 0 };

  client.on('connect', () => {
    state.connected = true;
    state.lastError = null;
    client.subscribe([topic('events'), topic('forecast'), topic('alerts')], { qos: 1 });
    onStatus?.(state);
  });

  client.on('close', () => { state.connected = false; onStatus?.(state); });
  client.on('error', (err) => { state.lastError = err.message; onStatus?.(state); });

  client.on('message', (t, buf) => {
    state.received += 1;
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch { return; }
    if (t.endsWith('/events') || t.endsWith('/alerts')) onEvent?.(msg, t);
    else if (t.endsWith('/forecast')) onForecast?.(msg, t);
  });

  const seq = new Map();

  return {
    get connected() { return state.connected; },
    get stats() { return { ...state }; },
    publishTelemetry(node, { pm1, pm25, pm4, pm10, t, rh, open, st, q, ts }) {
      const n = (seq.get(node) ?? 0) + 1;
      seq.set(node, n);
      const payload = { v: 2, node, ts, seq: n, pm1, pm25, pm4, pm10, t, rh, open, st, q };
      client.publish(topic(`${node}/telemetry`), JSON.stringify(payload), { qos: 1 });
      state.sent += 1;
      return payload;
    },
    publishStatus(node, status) {
      client.publish(topic(`${node}/status`), JSON.stringify({ v: 2, node, ...status }), { qos: 1, retain: true });
    },
    end() { client.end(true); },
  };
}
