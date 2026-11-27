import * as THREE from 'three';

// Indoor dust visible in the air, one particle field per room, driven by the
// simulated PM2.5 so the room literally gets hazier as the model says it should.
const ZONE_BOX = {
  ATELIER: { min: [-3.9, 0.06, -6.9], max: [5.9, 2.5, 6.9], n: 850 },
  MAGASIN: { min: [-11.9, 0.06, -6.9], max: [-4.1, 2.5, 6.9], n: 850 },
};

const rnd = (a, b) => a + Math.random() * (b - a);

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, 'rgba(255,255,255,0.95)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createDustFX(scene) {
  const tex = dotTexture();
  const groups = [];

  for (const [id, box] of Object.entries(ZONE_BOX)) {
    const n = box.n;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = rnd(box.min[0], box.max[0]);
      pos[i * 3 + 1] = rnd(box.min[1], box.max[1]);
      pos[i * 3 + 2] = rnd(box.min[2], box.max[2]);
      vel[i * 3] = rnd(-0.12, 0.12);
      vel[i * 3 + 1] = rnd(-0.03, 0.05);
      vel[i * 3 + 2] = rnd(-0.12, 0.12);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.22,
      map: tex,
      color: 0x6b5c43,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      sizeAttenuation: true,
      blending: THREE.NormalBlending,
    });
    const points = new THREE.Points(geo, mat);
    points.name = `DustFX_${id}`;
    points.frustumCulled = false;
    points.visible = false;
    scene.add(points);
    groups.push({ id, box, points, geo, mat, pos, vel });
  }

  function update(dt, pmByZone, achByZone = {}) {
    const step = Math.min(dt, 0.1);
    for (const g of groups) {
      const pm = pmByZone[g.id] ?? 0;
      const haze = Math.min(1, pm / 45);
      g.points.visible = pm > 2;
      if (!g.points.visible) continue;
      g.mat.opacity = 0.08 + 0.55 * haze;
      // purging air moves the motes faster and pulls them toward the ceiling extractor
      const draft = 1 + 2.2 * Math.min(1, (achByZone[g.id] ?? 0.3) / 4);
      const p = g.pos;
      const { min, max } = g.box;
      for (let i = 0; i < p.length; i += 3) {
        p[i] += g.vel[i] * step * draft;
        p[i + 1] += (g.vel[i + 1] * step + 0.02 * step) * draft;
        p[i + 2] += g.vel[i + 2] * step * draft;
        if (p[i] < min[0]) p[i] = max[0]; else if (p[i] > max[0]) p[i] = min[0];
        if (p[i + 1] < min[1]) p[i + 1] = max[1]; else if (p[i + 1] > max[1]) p[i + 1] = min[1];
        if (p[i + 2] < min[2]) p[i + 2] = max[2]; else if (p[i + 2] > max[2]) p[i + 2] = min[2];
      }
      g.geo.attributes.position.needsUpdate = true;
    }
  }

  return { update, groups };
}
