import * as THREE from 'three';

export const STATE_COLOR = {
  NORMAL: '#2f9e6b',
  OUTDOOR_HIGH: '#e0a63a',
  INGRESS_RISK: '#ef8a3c',
  INGRESS_OPEN: '#d9483c',
  INGRESS_LEAK: '#b03a8a',
  INDOOR_SOURCE: '#8a5cd6',
  RECOVERY: '#3f8fd0',
  DATA_FAULT: '#7a8290',
};
const ALERT = new Set(Object.keys(STATE_COLOR).filter((x) => x !== 'NORMAL'));

const lerp = (a, b, t) => a + (b - a) * t;
const approach = (cur, target, step) => cur + Math.sign(target - cur) * Math.min(Math.abs(target - cur), step);

export function makeActuators({ scene, root, sun: sceneSun, hemi: sceneHemi }) {
  // ---- window W1 ----------------------------------------------------------
  const sash = root.getObjectByName('W1_sash_R');
  const reedLed = root.getObjectByName('W1_ReedContact_LED');
  const glass = root.getObjectByName('W1_glass');
  const sashX = sash?.position.x ?? 3.27;
  let winTarget = 0;
  let winCur = 0;

  const win = {
    set(open) {
      winTarget = open ? 1 : 0;
      reedLed?.material?.color?.set(open ? '#d9483c' : '#2f9e6b');
      if (reedLed?.material?.emissive) {
        reedLed.material.emissive.set(open ? '#d9483c' : '#2f9e6b');
        reedLed.material.emissiveIntensity = 1.2;
      }
    },
    update(dt) {
      winCur = approach(winCur, winTarget, dt / 0.6);
      if (sash) sash.position.x = sashX - 0.82 * winCur;
      if (glass?.material) {
        glass.material.transparent = true;
        glass.material.opacity = 0.35 - 0.15 * winCur;
      }
    },
    get open() { return winTarget === 1; },
  };

  // ---- interior door leaves (the asset only has the reveals) --------------
  const doors = {};
  for (const [id, x] of [['P1', -4], ['P2', 6]]) {
    const leaf = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 2.3, 1.8),
      new THREE.MeshStandardMaterial({ color: 0x9aa4b0, roughness: 0.6, metalness: 0.2 }),
    );
    leaf.name = `${id}_leaf_added`;
    leaf.position.set(x, 1.15, 4.2);
    root.add(leaf);
    let cur = 0;
    let target = 0;
    doors[id] = {
      set(open) { target = open ? 1 : 0; },
      update(dt) {
        cur = approach(cur, target, dt / 0.8);
        leaf.position.y = 1.15 + 2.3 * cur;
      },
      get open() { return target === 1; },
    };
  }

  // ---- extractor fan: the asset has no fan, so build one ------------------
  const fanGroup = new THREE.Group();
  fanGroup.name = 'ExtractorFan_added';
  fanGroup.position.set(1, 2.45, 0);

  const grille = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.02, 8, 40),
    new THREE.MeshStandardMaterial({ color: 0x2b3a4a, metalness: 0.7, roughness: 0.4 }),
  );
  grille.rotation.x = Math.PI / 2;

  const blades = new THREE.Group();
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0xb9c2cf, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide });
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.015, 0.18), bladeMat);
    b.position.set(Math.cos((i * Math.PI) / 2) * 0.26, 0, Math.sin((i * Math.PI) / 2) * 0.26);
    b.rotation.y = -(i * Math.PI) / 2;
    b.rotation.x = 0.25;
    blades.add(b);
  }

  const ductGlow = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 24),
    new THREE.MeshBasicMaterial({ color: 0x3f8fd0, transparent: true, opacity: 0 }),
  );
  ductGlow.position.y = -0.02;
  ductGlow.rotation.x = -Math.PI / 2;

  fanGroup.add(grille, blades, ductGlow);
  scene.add(fanGroup);

  let fanPct = 0;
  const fan = {
    set(v) { fanPct = Math.max(0, Math.min(100, Number(v) || 0)); },
    update(dt, now = 0) {
      blades.rotation.y += dt * 2 * Math.PI * 6 * (fanPct / 100);
      ductGlow.material.opacity = (fanPct / 100) * (0.18 + 0.12 * Math.sin(now * 5));
    },
    get pct() { return fanPct; },
  };

  // ---- monitoring units: floor disc, ring, OLED, LEDs, marker -------------
  const units = new Map();
  root.traverse((o) => {
    if (!o.isMesh || !o.name.startsWith('Unit_') || !o.name.endsWith('_coverage')) return;
    const id = o.name.split('_').slice(0, 2).join('_');
    units.set(id, { id, disc: o, state: 'NORMAL', reading: { pm25: 0, quality: '—' }, canvas: null, texture: null });
  });

  for (const [id, u] of units) {
    u.edge = root.getObjectByName(`${id}_coverage_edge`);
    u.marker = root.getObjectByName(`${id}_marker`);
    u.ledR = root.getObjectByName(`${id}_LED_R`);
    u.ledG = root.getObjectByName(`${id}_LED_G`);
    u.ledA = root.getObjectByName(`${id}_LED_A`);
    const screen = root.getObjectByName(`${id}_OLED_screen`);
    if (screen) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 64;
      u.canvas = c;
      u.texture = new THREE.CanvasTexture(c);
      screen.material = new THREE.MeshBasicMaterial({ map: u.texture });
    }
  }

  function setEmissive(mesh, color, intensity) {
    if (!mesh?.material?.emissive) return;
    mesh.material.emissive.set(color);
    mesh.material.emissiveIntensity = intensity;
  }

  function drawOled(u) {
    if (!u.canvas) return;
    const c = u.canvas.getContext('2d');
    c.fillStyle = '#05080c';
    c.fillRect(0, 0, 128, 64);
    c.fillStyle = STATE_COLOR[u.state] ?? '#2f9e6b';
    c.fillRect(0, 0, 128, 3);
    c.fillStyle = '#dce7f3';
    c.font = '600 17px ui-monospace, monospace';
    c.fillText(u.id.slice(-2), 6, 28);
    c.font = '600 22px ui-monospace, monospace';
    const pm = u.reading.pm25;
    c.fillText(pm == null ? '--' : String(Math.round(pm)), 40, 30);
    c.font = '11px ui-monospace, monospace';
    c.fillStyle = '#8a99ab';
    c.fillText('µg/m³', 40, 44);
    c.fillText((u.state || 'NORMAL').slice(0, 11), 6, 58);
    u.texture.needsUpdate = true;
  }

  // ---- wifi pulses along the published links ------------------------------
  const pulses = [];
  root.traverse((o) => {
    if (o.name === 'Wifi_pulse_in' || o.name === 'Wifi_pulse_out') {
      if (o.material) o.material.transparent = true;
      pulses.push(o);
    }
  });

  // ---- machines -----------------------------------------------------------
  const machines = {};
  for (const id of ['P1', 'P2', 'P3', 'P4']) {
    const cnc = id === 'P1' || id === 'P3' ? 'CNC1' : 'CNC2';
    const arm = root.getObjectByName(`${cnc}_arm`);
    const carriage = root.getObjectByName('Tour_carriage');
    const baseRot = arm ? arm.rotation.y : 0;
    const baseZ = carriage ? carriage.position.z : 0;
    let on = false;
    // P1/P3 share CNC1_arm and P2/P4 share the lathe carriage, so a stopped twin must not
    // overwrite the moving one: only write while on, and restore once on the way down.
    let wrote = false;
    machines[id] = {
      set(v) { on = !!v; },
      update(t) {
        if (!on && !wrote) return;
        if (arm) arm.rotation.y = on ? baseRot + 0.18 * Math.sin(t * 2.2) : baseRot;
        if (carriage) carriage.position.z = on ? baseZ + 0.3 * Math.sin(t * 1.4) : baseZ;
        wrote = on;
      },
      get on() { return on; },
    };
  }

  // ---- sky ----------------------------------------------------------------
  const sun = sceneSun ?? new THREE.DirectionalLight(0xffffff, 1);
  const hemi = sceneHemi ?? new THREE.HemisphereLight(0xbfd4ff, 0x2a2f38, 1);
  if (!sceneSun) scene.add(sun);
  if (!sceneHemi) scene.add(hemi);

  function applySky({ hour = 12, rain = 0 }) {
    const elev = Math.sin(((hour - 6) * Math.PI) / 12);
    const sunAmt = Math.max(0, elev);
    sun.position.set(20 * Math.cos((hour * Math.PI) / 12), Math.max(1, 30 * sunAmt), -20);
    sun.intensity = 2.4 * sunAmt * (1 - 0.6 * Math.min(1, rain / 4));
    hemi.intensity = 0.25 + sunAmt;
    if (scene.background?.isColor) {
      scene.background.setHSL(0.58, 0.45, 0.06 + 0.34 * sunAmt);
      if (scene.fog?.color) scene.fog.color.copy(scene.background);
    }
  }

  // ---- per-frame ----------------------------------------------------------
  let oledClock = 0;
  // Motion keeps its own clock: callers pass dt, and an absolute time they may not have.
  let motionT = 0;

  // ---- the supervisor's own screen: the desk laptop shows the live dashboard ----
  const laptopMesh = root.getObjectByName('Laptop_display');
  let laptopState = { state: 'NORMAL', pmIn: 0, pmOut: 0, t: 0, rh: 0, auto: false };
  let laptopClock = 1;
  const laptop = {
    set(v) { laptopState = { ...laptopState, ...v }; },
  };
  if (laptopMesh) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 320;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    laptopMesh.material = new THREE.MeshBasicMaterial({ map: tex });
    laptop.paint = () => {
      const g = c.getContext('2d');
      const s = laptopState;
      g.fillStyle = '#0b1017'; g.fillRect(0, 0, 512, 320);
      g.fillStyle = '#1c2635'; g.fillRect(0, 0, 512, 44);
      g.fillStyle = '#dfe8f3'; g.font = '600 22px system-ui, sans-serif';
      g.fillText('EnviroSense-Dust', 18, 30);
      g.fillStyle = '#7d8b9e'; g.font = '15px system-ui, sans-serif';
      g.fillText(s.auto ? 'auto control' : 'operator', 350, 30);
      g.fillStyle = s.state === 'NORMAL' ? '#2f9e6b' : '#e0a63a';
      g.font = '600 26px system-ui, sans-serif';
      g.fillText(s.state.replace(/_/g, ' '), 18, 88);
      g.font = '34px ui-monospace, monospace'; g.fillStyle = '#e6edf6';
      g.fillText(`${Math.round(s.pmIn)}`, 18, 150);
      g.font = '15px system-ui, sans-serif'; g.fillStyle = '#8b95a5';
      g.fillText('indoor µg/m³', 18, 176);
      g.font = '34px ui-monospace, monospace'; g.fillStyle = '#e6edf6';
      g.fillText(`${Math.round(s.pmOut)}`, 200, 150);
      g.font = '15px system-ui, sans-serif'; g.fillStyle = '#8b95a5';
      g.fillText('outdoor µg/m³', 200, 176);
      g.font = '34px ui-monospace, monospace'; g.fillStyle = '#e6edf6';
      g.fillText(`${s.t.toFixed(1)}°`, 18, 250);
      g.fillText(`${Math.round(s.rh)}%`, 200, 250);
      g.font = '15px system-ui, sans-serif'; g.fillStyle = '#8b95a5';
      g.fillText('indoor T', 18, 276);
      g.fillText('RH', 200, 276);
      tex.needsUpdate = true;
    };
    laptop.paint();
  }

  function update(dt, now = 0) {
    motionT += dt;
    laptopClock += dt;
    if (laptop.paint && laptopClock > 0.4) { laptopClock = 0; laptop.paint(); }
    win.update(dt);
    for (const d of Object.values(doors)) d.update(dt);
    fan.update(dt, motionT);
    for (const m of Object.values(machines)) m.update(motionT);

    const blink = 0.5 + 0.5 * Math.sin(motionT * 6);
    for (const u of units.values()) {
      const alert = ALERT.has(u.state);
      const color = STATE_COLOR[u.state] ?? STATE_COLOR.NORMAL;

      if (u.disc.material) {
        u.disc.material.color.set(color);
        u.disc.material.transparent = true;
        u.disc.material.opacity = alert ? 0.5 : 0.28;
        if (u.disc.material.emissive) {
          u.disc.material.emissive.set(alert ? color : '#000000');
          u.disc.material.emissiveIntensity = alert ? 0.7 + 0.5 * blink : 0;
        }
      }
      if (u.edge?.material?.color) u.edge.material.color.set(color);
      if (u.marker) u.marker.scale.setScalar(alert ? 1 + 0.22 * blink : 1);

      // indicator LEDs: green when normal, red blinking on any alert
      setEmissive(u.ledR, alert ? '#ff4433' : '#000000', alert ? 0.4 + 2.2 * blink : 0);
      setEmissive(u.ledG, alert ? '#000000' : '#33ff88', alert ? 0 : 1.1);
      setEmissive(u.ledA, u.state === 'OUTDOOR_HIGH' || u.state === 'INGRESS_RISK' ? '#ffaa22' : '#000000',
        u.state === 'OUTDOOR_HIGH' || u.state === 'INGRESS_RISK' ? 0.5 + 1.2 * blink : 0);

      oledClock += dt;
      if (u.canvas && oledClock > 0.5) drawOled(u);
    }
    if (oledClock > 0.5) oledClock = 0;

    for (const p of pulses) {
      const phase = (motionT % 4) / 4;
      p.scale.setScalar(0.25 + 1.15 * phase);
      if (p.material) p.material.opacity = 1 - phase;
    }
  }

  return {
    win,
    doors,
    fan,
    machines,
    laptop,
    applySky,
    update,
    units: {
      setState(id, state) {
        const u = units.get(id);
        if (!u) return;
        u.state = state;
        drawOled(u);
      },
      setReading(id, r) {
        const u = units.get(id);
        if (u) u.reading = r;
      },
    },
    pulses: {
      trigger() {
        for (const p of pulses) p.scale.setScalar(0.2);
      },
    },
  };
}
