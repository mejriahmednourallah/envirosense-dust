export const DAY = 86400;

/** sim seconds -> hour of day (0..24), wraps a 24 h loop. */
export const hourOfDay = (t) => ((((t % DAY) + DAY) % DAY) / 3600);

/** sim seconds -> 'HH:MM' local (UTC+1 in Tunisia, no DST). */
export function hhmm(t) {
  const s = Math.floor(((t % DAY) + DAY) % DAY);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

/** sim seconds -> 'HH:MM:SS', for the event timeline. */
export function hhmmss(t) {
  const s = Math.floor(((t % DAY) + DAY) % DAY);
  const p = (n) => String(n).padStart(2, '0');
  return p(Math.floor(s / 3600)) + ':' + p(Math.floor((s % 3600) / 60)) + ':' + p(s % 60);
}
