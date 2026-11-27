// postMessage contract shared by src/main.js (3D) and src/dashboard/dashboard.js (iframe).
export const VERSION = 1;

export const ALLOWED = new Set([
  'hello',
  'focus',
  'window',
  'door',
  'fan',
  'machine',
  'weather',
  'scenario',
  'play',
  'speed',
  'camera',
  'inject',
  'model',
  'auto',
]);

export function cmd(type, payload = {}) {
  return { v: VERSION, type, ...payload };
}

/** Returns the message if it is a well-formed command, otherwise null. */
export function parseInbound(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.v !== VERSION) return null;
  if (typeof data.type !== 'string' || !ALLOWED.has(data.type)) return null;
  return data;
}

/** Same-origin postMessage helper, safe when used from either side. */
export function send(target, message, origin = location.origin) {
  target?.postMessage(message, origin);
}
