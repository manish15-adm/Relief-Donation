import type { Zone, ZoneLevel } from './api';
// Reading a location out of whatever a person copies from Google Maps.
export type LatLon = { lat: number; lon: number };

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';
const PATTERNS = [
  new RegExp(`!3d${NUM}!4d${NUM}`),                                   // place pin inside a long Google Maps link
  new RegExp(`[?&](?:q|query|ll|sll|destination|center)=(?:loc:)?${NUM}(?:,|%2C)\\s*\\+?${NUM}`, 'i'),
  new RegExp(`@${NUM},${NUM}`),                                       // map centre in a Google Maps link
  new RegExp(`/(?:place|search|dir)/${NUM},\\+?${NUM}`),
  new RegExp(`^\\(?\\s*${NUM}\\s*[,;\\s]\\s*${NUM}\\s*\\)?$`),          // plain "23.0225, 72.5714"
];
// 23°01'21.0"N 72°34'17.0"E
const DMS = /(\d{1,3})°\s*(\d{1,2})['′]\s*([\d.]+)["″]?\s*([NS])[\s,]+(\d{1,3})°\s*(\d{1,2})['′]\s*([\d.]+)["″]?\s*([EW])/i;

export function parseLatLon(input: string): LatLon | null {
  const s = input.trim();
  if (!s) return null;
  const d = s.match(DMS);
  if (d) {
    const lat = (Number(d[1]) + Number(d[2]) / 60 + Number(d[3]) / 3600) * (d[4].toUpperCase() === 'S' ? -1 : 1);
    const lon = (Number(d[5]) + Number(d[6]) / 60 + Number(d[7]) / 3600) * (d[8].toUpperCase() === 'W' ? -1 : 1);
    return valid(lat, lon);
  }
  for (const p of PATTERNS) {
    const m = s.match(p);
    if (m) {
      const v = valid(Number(m[1]), Number(m[2]));
      if (v) return v;
    }
  }
  return null;
}

function valid(lat: number, lon: number): LatLon | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6 };
}

export const isShortMapLink = (s: string) => /maps\.app\.goo\.gl|goo\.gl\/maps/i.test(s);
export const googleMapsUrl = (p: LatLon) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}`;

export function distanceKm(a: LatLon, b: LatLon) {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// ---------------------------------------------------------------- danger zones
export const ZONE_COLOUR: Record<ZoneLevel, string> = { SEVERE: '#B3001B', WARNING: '#E8590C', WATCH: '#B38600' };
export const LEVEL_TEXT: Record<ZoneLevel, string> = { SEVERE: 'Severe', WARNING: 'Warning', WATCH: 'Watch' };
export const LEVEL_HELP: Record<ZoneLevel, string> = {
  SEVERE: 'Do not go there unless the coordinator says so.',
  WARNING: 'Go only if you must, in daylight, and tell the coordinator.',
  WATCH: 'No restriction yet. Check again before you travel.',
};
export const HAZARDS: { id: string; label: string }[] = [
  { id: 'FLOOD', label: 'Flood' }, { id: 'CYCLONE', label: 'Cyclone' }, { id: 'EARTHQUAKE', label: 'Earthquake' },
  { id: 'FIRE', label: 'Fire' }, { id: 'LANDSLIDE', label: 'Landslide' }, { id: 'HEATWAVE', label: 'Heatwave' }, { id: 'OTHER', label: 'Other danger' },
];
export const hazardText = (id: string) => HAZARDS.find((h) => h.id === id)?.label ?? 'Danger';
const RANK: Record<ZoneLevel, number> = { WATCH: 0, WARNING: 1, SEVERE: 2 };
/** "Severe flood zone" */
export const zoneTitle = (z: Pick<Zone, 'level' | 'hazard'>) => `${LEVEL_TEXT[z.level]} ${hazardText(z.hazard).toLowerCase()} zone`;

/** Open danger zones that a place is inside, most serious first. */
export function zonesAt(p: LatLon, zones: Zone[]): Zone[] {
  return zones.filter((z) => z.active !== false && distanceKm(p, z) <= z.radiusKm)
    .sort((a, b) => RANK[b.level] - RANK[a.level] || a.radiusKm - b.radiusKm);
}
export const worstZoneAt = (p: LatLon, zones: Zone[]): Zone | null => zonesAt(p, zones)[0] ?? null;
/** The most serious open zone that a camp, given by name, is inside (the server lists the camps inside each zone). */
export function zoneOfCampName(name: string, zones: Zone[]): Zone | null {
  const hits = zones.filter((z) => z.active !== false && z.campNames.split('; ').includes(name));
  return hits.sort((a, b) => RANK[b.level] - RANK[a.level])[0] ?? null;
}
