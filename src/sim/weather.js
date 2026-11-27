import { Rng } from './prng.js';
import { wFromRH } from './psychro.js';

const RAD = Math.PI / 180;
export const SITE = { lat: 37.27, lon: 9.87, doy: 312 };
const decl = (doy) => -23.44 * RAD * Math.cos(2 * Math.PI * (doy + 10) / 365);

export function solarElevation(doy, hour, lat = SITE.lat) {
  const H = (hour - 12) * 15 * RAD;
  const s = Math.sin(lat * RAD) * Math.sin(decl(doy)) + Math.cos(lat * RAD) * Math.cos(decl(doy)) * Math.cos(H);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}

export function solarDirection(doy, hour, lat = SITE.lat) {
  const H = (hour - 12) * 15 * RAD, d = decl(doy);
  const sinEl = Math.sin(lat * RAD) * Math.sin(d) + Math.cos(lat * RAD) * Math.cos(d) * Math.cos(H);
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat * RAD) - Math.tan(d) * Math.cos(lat * RAD));
  return { el, az, x: Math.cos(el) * Math.sin(az), y: Math.sin(el), z: Math.cos(el) * Math.cos(az) };
}

export const outdoorTemperature = (hour, w) =>
  w.Tmean + w.Tamp * Math.cos(2 * Math.PI * (hour - 15) / 24) - 1.2 * w.rain - 0.25 * w.wind + (w.Tbias ?? 0);

export function outdoorPM(hour, w) {
  const bl = 1 + 0.45 * Math.cos(2 * Math.PI * (hour - 3) / 24);
  const resusp = 0.9 * Math.max(0, w.wind - 2) ** 2;
  return Math.max(1, w.pmBg * bl + resusp + (w.pmEvent ?? 0));
}

export class Weather {
  constructor({ seed = 1 } = {}) {
    this.rng = new Rng(seed);
    this.wind = 1.5; this.rain = 0; this.pmEvent = 0; this.eventUntil = -1;
    this.pmBg = 12; this.Tbias = 0;
    this.pm25 = 12; this.pm10 = 19; this.Tout = 16; this.wOut = 0.008;
    // when the trained model drives the environment, the outdoor level relaxes toward its forecast
    this.externalTarget = null;
    this.sunEl = solarElevation(SITE.doy, 9); this.now = 0;
  }
  inject({ pmEvent = 0, hours = 1, wind = null, rain = null, Tbias = null, rhOut = null }) {
    this.pmEvent += pmEvent;
    this.eventUntil = Math.max(this.eventUntil, (this.now ?? 0) + hours * 3600);
    if (wind != null) this.wind = wind;
    if (rain != null) this.rain = rain;
    if (Tbias != null) this.Tbias = Tbias;
    // Humidity override for the S9 artefact (an RH step that inflates optical readings).
    if (rhOut != null) this.rhOverride = rhOut > 55 ? rhOut : null;
  }
  step(dt, hour) {
    this.now = (this.now ?? 0) + dt;
    const th = this.rng.next();
    const gust = 1 + 0.35 * this.rng.gauss();
    this.wind = Math.min(8, Math.max(0.2, this.wind + (1.8 - this.wind) * dt / 10800 * 3 + 0.15 * this.rng.gauss() * Math.sqrt(dt / 60)));
    this.wind = Math.min(8, Math.max(0.2, this.wind * gust));
    if (th < dt / 21600) this.rain = this.rain > 0 ? 0 : 1 + 5 * this.rng.next();
    if (this.now > this.eventUntil) this.pmEvent = Math.max(0, this.pmEvent * Math.exp(-dt / 240));
    this.Tout = outdoorTemperature(hour, { Tmean: 16.5, Tamp: 4, rain: this.rain, wind: this.wind, Tbias: this.Tbias });
    // damp night, dry afternoon
    this.wOut = 0.0072 + 0.0006 * Math.cos(2 * Math.PI * (hour - 4) / 24);
    if (this.rhOverride) this.wOut = wFromRH(this.Tout, this.rhOverride);
    const physical = outdoorPM(hour, { pmBg: this.pmBg, pmEvent: this.pmEvent, wind: this.wind })
      * Math.exp(-0.18 * this.rain * dt / 3600);
    // Model mode: the forecast replaces the outdoor boundary condition, relaxing the carried
    // state toward it (5 % per 5 s step, tau ~100 s). Without it the physics value is used.
    this.pm25 = this.externalTarget != null
      ? this.pm25 + (this.externalTarget - this.pm25) * 0.05
      : physical;
    this.pm10 = this.pm25 * 1.6;
    this.sunEl = solarElevation(SITE.doy, hour);
    return this;
  }
}
