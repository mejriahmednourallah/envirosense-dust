// Room constants derived from the Blender scene's floor extents x 2.6 m ceiling.
// See plan §4.1 for the derivation of V, Aext and UA.
const AIR_RHO = 1.2;
const CP = 1005;
const cap = (V) => 5 * AIR_RHO * CP * V; // fabric + contents

export const ZONES = {
  MAGASIN: { id: 'MAGASIN', V: 291.2, Afloor: 112, Aext: 57.2, UA: 140.8, C: cap(291.2) },
  ATELIER: { id: 'ATELIER', V: 364.0, Afloor: 140, Aext: 24.0, UA: 142.8, C: cap(364.0) },
  BUREAU: { id: 'BUREAU', V: 218.4, Afloor: 84, Aext: 52.0, UA: 112.0, C: cap(218.4) },
};
export const ZONE_IDS = Object.keys(ZONES);

// artificial lighting only during working hours
export const lightW = (zone, hour) => (hour > 6 && hour < 20 ? 5 * zone.Afloor : 0);

export const ENTITIES = {
  Unit_P1: { kind: 'unit', zone: 'ATELIER' },
  Unit_P2: { kind: 'unit', zone: 'ATELIER' },
  Unit_P3: { kind: 'unit', zone: 'ATELIER' },
  Unit_P4: { kind: 'unit', zone: 'ATELIER' },
  Unit_W1: { kind: 'unit', zone: 'MAGASIN' },
  Unit_W2: { kind: 'unit', zone: 'MAGASIN' },
  Unit_W3: { kind: 'unit', zone: 'MAGASIN' },
  Unit_W4: { kind: 'unit', zone: 'MAGASIN' },
  Node_OUT: { kind: 'node', zone: 'EXT' },
  Node_IN: { kind: 'node', zone: 'ATELIER' },
  W1: { kind: 'opening', zone: 'ATELIER' },
  Laptop: { kind: 'gateway', zone: 'BUREAU' },
};

const PREFIXES = Object.keys(ENTITIES).sort((a, b) => b.length - a.length);

/** Object name -> entity id ('Unit_P1_SPS30' -> 'Unit_P1'). null for scenery. */
export function entityOf(name) {
  if (typeof name !== 'string') return null;
  const hit = PREFIXES.find((p) => name === p || name.startsWith(p + '_'));
  return hit ?? null;
}

export const zoneOf = (id) => ENTITIES[id]?.zone ?? null;

export const UNIT_IDS = Object.keys(ENTITIES).filter((id) => ENTITIES[id].kind === 'unit');
