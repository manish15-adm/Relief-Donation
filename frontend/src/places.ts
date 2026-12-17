// Towns and cities of India with their state and position, for "where are you?" and for naming a live position.
// Source: GeoNames (CC BY 4.0). The list (about 3,400 places in all 36 states and union territories) is loaded
// only when a screen needs it.
export type Place = { name: string; state: string; lat: number; lon: number; tier: number };
export type Places = { states: string[]; all: Place[]; inState: (state: string) => Place[] };

/** India's rough bounding box: the same limits the server uses. */
export const insideIndia = (lat: number, lon: number) => lat >= 6 && lat <= 38 && lon >= 68 && lon <= 98;

let cache: Promise<Places> | null = null;
export function loadPlaces(): Promise<Places> {
  if (!cache) {
    cache = import('./data/places-in.json').then((m) => {
      const raw = (m.default ?? m) as unknown as { states: string[]; places: [string, number, number, number, number][] };
      const all = raw.places.map(([name, s, lat, lon, tier]) => ({ name, state: raw.states[s], lat, lon, tier }));
      const byState = new Map<string, Place[]>();
      all.forEach((p) => { const list = byState.get(p.state); if (list) list.push(p); else byState.set(p.state, [p]); });
      return { states: raw.states, all, inState: (state: string) => byState.get(state) ?? [] };
    });
    cache.catch(() => { cache = null; });
  }
  return cache;
}

export const placeLabel = (p: Place) => `${p.name}, ${p.state}`;

/** The listed place closest to a position (straight-line distance; good enough to name where someone is). */
export function nearestPlace(places: Places, lat: number, lon: number): Place {
  const k = Math.cos((lat * Math.PI) / 180);
  let best = places.all[0];
  let bestD = Infinity;
  for (const p of places.all) {
    const dy = p.lat - lat;
    const dx = (p.lon - lon) * k;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

/** Kilometres between two positions. */
export function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
