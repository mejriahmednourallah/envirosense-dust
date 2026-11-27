// MQTT broker for the twin: TCP 1883 (Python gateway / paho) + WebSocket 8883 (browser).
// aedes is a spec-compliant MQTT 3.1.1/5 broker; Mosquitto is not installable here without root.
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { WebSocketServer, createWebSocketStream } from 'ws';
import Aedes from 'aedes';

const TCP_PORT = Number(process.env.MQTT_TCP_PORT ?? 1883);
const WS_PORT = Number(process.env.MQTT_WS_PORT ?? 8883);

const aedes = new Aedes({ id: 'envirosense-broker' });

aedes.on('client', (c) => console.log(`[broker] + ${c.id}`));
aedes.on('clientDisconnect', (c) => console.log(`[broker] - ${c.id}`));
aedes.on('clientError', (c, err) => console.log(`[broker] ! ${c?.id} ${err.message}`));

// Retention is in-memory; the broker is a demo-grade instance, not a production one.
const tcp = createServer(aedes.handle);
tcp.listen(TCP_PORT, '127.0.0.1', () => console.log(`[broker] mqtt://127.0.0.1:${TCP_PORT}`));

const http = createHttpServer();
const wss = new WebSocketServer({ server: http });
wss.on('connection', (socket) => {
  const stream = createWebSocketStream(socket);
  aedes.handle(stream);
});
http.listen(WS_PORT, '127.0.0.1', () => console.log(`[broker] ws://127.0.0.1:${WS_PORT}`));

const shutdown = () => {
  console.log('[broker] closing');
  aedes.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
