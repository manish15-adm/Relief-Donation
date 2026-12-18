import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getConfig, PREVIEW, type Route, type Zone, type ZoneLevel } from './api';
import { LEVEL_TEXT, ZONE_COLOUR, zoneTitle, type LatLon } from './geo';
import { IconMinus, IconPlus } from './Icons';
import { loadPlaces, type Place } from './places';

export type MapPoint = {
  id: number; lat: number; lon: number; label: string; sub?: string;
  state: 'red' | 'amber' | 'green' | 'idle' | 'pending';
};
type Props = {
  points: MapPoint[];
  routes?: Route[];
  focusId?: number | null;
  onSelect?: (id: number | null) => void;
  pick?: LatLon | null;
  onPick?: (p: LatLon) => void;
  donor?: LatLon | null;
  height?: number;
  /** Danger zones drawn as shaded circles. */
  zones?: Zone[];
  focusZoneId?: number | null;
  onSelectZone?: (id: number | null) => void;
  /** While a new zone is being set up: draw its circle around the picked point. */
  pickRadiusKm?: number;
  pickLevel?: ZoneLevel;
};

const COLOUR = { red: '#E8503D', amber: '#F5A800', green: '#22A565', idle: '#8794AB', pending: '#6B4FD8' };
const ROUTE = '#D9480F';
const round = (n: number) => Math.round(n * 1e5) / 1e5;
const KM_DEG = 111.19; // kilometres in one degree of latitude
const COS = Math.cos((22.5 * Math.PI) / 180); // a degree of longitude is this much shorter, at the middle latitude of India

/**
 * The map used everywhere in the app. Three ways of drawing it, chosen automatically:
 *  1. Google Maps, when a Google Maps key has been saved in System, Settings.
 *  2. A zoomable map from OpenStreetMap tiles (or the tile service in MAP_TILE_URL): the default on the server.
 *  3. An offline map of Gujarat drawn by the app itself, which can also be zoomed and dragged: used in the Claude
 *     preview and whenever map pictures cannot be loaded, for example on a very weak connection in an emergency.
 * Danger zones are drawn the same way in all three.
 */
export default function MapView(props: Props) {
  const [mode, setMode] = useState<'wait' | 'google' | 'tiles' | 'sketch'>(PREVIEW ? 'sketch' : 'wait');
  const [key, setKey] = useState('');
  const [full, setFull] = useState(false);
  const [fit, setFit] = useState(0);
  useEffect(() => {
    if (PREVIEW) return;
    let alive = true;
    getConfig().then((cfg) => {
      if (!alive) return;
      setKey(cfg.googleMapsKey || '');
      setMode(cfg.googleMapsKey && cfg.googleMapsKey!==failedGoogleKey ? 'google' : 'tiles');
    });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    if (!full) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', esc);
    document.body.classList.add('map-open');
    return () => { window.removeEventListener('keydown', esc); document.body.classList.remove('map-open'); };
  }, [full]);

  const height = props.height ?? 420;
  if (mode === 'wait') return <div className="mapbox" style={{ height }} />;
  const shared = { ...props, fit };
  const frame = (
      <div className={`mapwrap${full ? ' full' : ''}`} style={full ? undefined : { height }}>
        {mode === 'google' && <GoogleMap {...shared} apiKey={key} onFail={() => {failedGoogleKey=key;setMode('tiles')}} />}
        {mode === 'tiles' && <TileMap {...shared} onFail={() => setMode('sketch')} />}
        {mode === 'sketch' && <SketchMap {...shared} />}
        <div className="map-tools">
          {mode!=='sketch'&&<button type="button" className="map-offline" title="Switch to offline map" aria-label="Switch to offline map" onClick={()=>setMode('sketch')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/></svg></button>}
          {mode==='sketch'&&!PREVIEW&&<button type="button" title="Try online map" aria-label="Try online map" onClick={()=>setMode(key&&key!==failedGoogleKey?'google':'tiles')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/></svg></button>}
          <button type="button" title="Show everything on the map" aria-label="Show everything on the map" onClick={() => setFit((n) => n + 1)}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg>
          </button>
          <button type="button" title={full ? 'Close the large map' : 'Open a large map'} aria-label={full ? 'Close the large map' : 'Open a large map'} aria-pressed={full} onClick={() => setFull((f) => !f)}>
            {full
              ? <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /></svg>
              : <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>}
          </button>
        </div>
        {props.zones && props.zones.length > 0 && <ZoneKey zones={props.zones} />}
        {full && <button type="button" className="map-close" onClick={() => setFull(false)}>Close map</button>}
      </div>
  );
  return (
    <>
      {/* The large map is drawn directly in the page body, so no card or menu can sit on top of it. */}
      {full ? <><div style={{ height }} />{createPortal(frame, document.body)}</> : frame}
      {mode === 'sketch' && !full && (
        <p className="map-note">
          {PREVIEW
            ? 'Preview: a simple offline map, still zoomable. On the live site this becomes a full street map.'
            : 'Offline map · Camp markers remain available; boundaries and roads are approximate.'}
        </p>
      )}
    </>
  );
}

function ZoneKey({ zones }: { zones: Zone[] }) {
  const levels = (['SEVERE', 'WARNING', 'WATCH'] as ZoneLevel[]).filter((l) => zones.some((z) => z.level === l));
  return (
    <div className="zone-key" aria-label="Danger zone colours">
      <b>Danger zones</b>
      {levels.map((l) => <span key={l}><i style={{ background: ZONE_COLOUR[l] }} />{LEVEL_TEXT[l]}</span>)}
    </div>
  );
}

// ---------------------------------------------------------------- Google Maps (needs a key)
/* eslint-disable @typescript-eslint/no-explicit-any */
let googleLoader: Promise<void> | null = null;
let failedGoogleKey = '';
function loadGoogle(key: string): Promise<void> {
  if (googleLoader) return googleLoader;
  googleLoader = new Promise<void>((resolve, reject) => {
    const w = window as any;
    if (w.google?.maps?.Map) { resolve(); return; }
    const timer=window.setTimeout(()=>{failedGoogleKey=key;reject(new Error("Google map timed out"));window.dispatchEvent(new Event("uc61-google-failed"))},8000);
    w.__uc61MapsReady = () => {window.clearTimeout(timer);resolve()};
    // Google calls this when it does not accept the key: every map then switches to the free map.
    w.gm_authFailure = () => {window.clearTimeout(timer);failedGoogleKey=key;reject(new Error('Google map unavailable'));window.dispatchEvent(new Event('uc61-google-failed'))};
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&region=IN&language=en&callback=__uc61MapsReady`; // region IN: borders and names as shown in India
    script.async = true;
    script.onerror = () => { window.clearTimeout(timer);failedGoogleKey=key;googleLoader = null; reject(new Error('Google Maps could not be loaded')); };
    document.head.appendChild(script);
  });
  return googleLoader;
}

function GoogleMap({ points, routes = [], focusId, onSelect, pick, onPick, donor, apiKey, onFail, zones = [], onSelectZone, pickRadiusKm, pickLevel = 'WARNING', fit }: Props & { apiKey: string; onFail: () => void; fit: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const drawn = useRef<any[]>([]);
  const fitted = useRef('');
  const [ready, setReady] = useState(false);
  const cb = useRef({ onSelect, onPick, onFail, onSelectZone });
  cb.current = { onSelect, onPick, onFail, onSelectZone };

  useEffect(() => {
    let dead = false;
    const fail = () => { if (!dead) cb.current.onFail(); };
    window.addEventListener('uc61-google-failed', fail);
    loadGoogle(apiKey).then(() => {
      if (dead || !el.current) return;
      const g = (window as any).google.maps;
      map.current = new g.Map(el.current, {
        center: { lat: 22.4, lng: 71.6 }, zoom: 7, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, gestureHandling: 'cooperative',
      });
      map.current.addListener('click', (e: any) => cb.current.onPick?.({ lat: round(e.latLng.lat()), lon: round(e.latLng.lng()) }));
      setReady(true);
    }).catch(fail);
    return () => { dead = true; window.removeEventListener('uc61-google-failed', fail); };
  }, [apiKey]);

  useEffect(() => {
    if (!ready || !map.current) return;
    const g = (window as any).google.maps;
    drawn.current.forEach((d) => d.setMap(null));
    drawn.current = [];
    const bounds = new g.LatLngBounds();
    points.forEach((p) => {
      const on = focusId === p.id;
      const marker = new g.Marker({
        map: map.current, position: { lat: p.lat, lng: p.lon }, title: p.sub ? `${p.label}, ${p.sub}` : p.label,
        label: { text: p.label, color: '#2A1B0E', fontWeight: '700', fontSize: '12px' },
        icon: { path: g.SymbolPath.CIRCLE, scale: on ? 11 : 8, fillColor: COLOUR[p.state], fillOpacity: 1, strokeColor: '#2A1B0E', strokeWeight: 2.5, labelOrigin: new g.Point(0, -2.4) },
      });
      marker.addListener('click', () => cb.current.onSelect?.(on ? null : p.id));
      drawn.current.push(marker);
      bounds.extend({ lat: p.lat, lng: p.lon });
    });
    if (donor) {
      drawn.current.push(new g.Marker({
        map: map.current, position: { lat: donor.lat, lng: donor.lon }, title: 'You', clickable: false,
        icon: { path: g.SymbolPath.CIRCLE, scale: 7, fillColor: '#0B7A85', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 },
      }));
      bounds.extend({ lat: donor.lat, lng: donor.lon });
    }
    zones.forEach((z) => {
      const col = ZONE_COLOUR[z.level];
      const circle = new g.Circle({
        map: map.current, center: { lat: z.lat, lng: z.lon }, radius: z.radiusKm * 1000, strokeColor: col, strokeOpacity: 0.95,
        strokeWeight: 2.5, fillColor: col, fillOpacity: 0.16, clickable: !onPick, zIndex: 1,
      });
      circle.addListener('click', () => cb.current.onSelectZone?.(z.id));
      drawn.current.push(circle);
      drawn.current.push(new g.Marker({
        map: map.current, position: { lat: z.lat, lng: z.lon }, clickable: false, title: `${z.name}: ${zoneTitle(z)}`,
        label: { text: '!', color: '#fff', fontWeight: '800', fontSize: '13px' },
        icon: { path: g.SymbolPath.CIRCLE, scale: 11, fillColor: col, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 },
      }));
      bounds.union(circle.getBounds());
    });
    routes.forEach((r) => {
      drawn.current.push(new g.Polyline({
        map: map.current, path: [{ lat: r.fromLat, lng: r.fromLon }, { lat: r.toLat, lng: r.toLon }], geodesic: true, strokeOpacity: 0, clickable: false,
        icons: [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: 1, strokeColor: ROUTE, scale: 3 }, offset: '0', repeat: '12px' }],
      }));
    });
    if (pick) {
      const pin = new g.Marker({ map: map.current, position: { lat: pick.lat, lng: pick.lon }, draggable: !!onPick, title: 'New location' });
      pin.addListener('dragend', (e: any) => cb.current.onPick?.({ lat: round(e.latLng.lat()), lon: round(e.latLng.lng()) }));
      drawn.current.push(pin);
      if (pickRadiusKm) {
        const col = ZONE_COLOUR[pickLevel];
        drawn.current.push(new g.Circle({
          map: map.current, center: { lat: pick.lat, lng: pick.lon }, radius: pickRadiusKm * 1000, strokeColor: col, strokeWeight: 2,
          fillColor: col, fillOpacity: 0.12, clickable: false,
        }));
      }
      bounds.extend({ lat: pick.lat, lng: pick.lon });
    }
    const key = `${points.map((p) => p.id).join(',')}|${zones.map((z) => z.id).join(',')}|${donor ? `${donor.lat},${donor.lon}` : ''}|${fit}`;
    if (key !== fitted.current && !bounds.isEmpty()) {
      fitted.current = key;
      map.current.fitBounds(bounds, 48);
      g.event.addListenerOnce(map.current, 'idle', () => { if (map.current.getZoom() > 13) map.current.setZoom(13); });
    }
  }, [ready, JSON.stringify(points), JSON.stringify(routes), JSON.stringify(zones), focusId, donor?.lat, donor?.lon, pick?.lat, pick?.lon, pickRadiusKm, pickLevel, fit, !!onPick]); // eslint-disable-line

  return <div className={onPick ? 'mapbox picking' : 'mapbox'} style={{ height: '100%' }} ref={el} />;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------- zoomable map from map tiles
/** Points along a gentle arc between two places, so routes look like flight paths rather than straight lines. */
function arc(a: [number, number], b: [number, number]): [number, number][] {
  const mid: [number, number] = [(a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.15, (a[1] + b[1]) / 2 - (b[0] - a[0]) * 0.15];
  const out: [number, number][] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * mid[0] + t * t * b[0], u * u * a[1] + 2 * u * t * mid[1] + t * t * b[1]]);
  }
  return out;
}

/** The box around a circle on the map. */
function circleBox(lat: number, lon: number, km: number): L.LatLngBounds {
  const dLat = km / KM_DEG, dLon = dLat / Math.cos((lat * Math.PI) / 180);
  return L.latLngBounds([lat - dLat, lon - dLon], [lat + dLat, lon + dLon]);
}

function TileMap({ points, routes = [], focusId, onSelect, pick, onPick, donor, onFail, zones = [], focusZoneId, onSelectZone,
  pickRadiusKm, pickLevel = 'WARNING', fit }: Props & { onFail: () => void; fit: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const groups = useRef<{ zones: L.LayerGroup; routes: L.LayerGroup; points: L.LayerGroup; pick: L.LayerGroup } | null>(null);
  const fitted = useRef('');
  const cb = useRef({ onSelect, onPick, onFail, onSelectZone });
  cb.current = { onSelect, onPick, onFail, onSelectZone };
  const pointsKey = JSON.stringify(points);
  const routesKey = JSON.stringify(routes);
  const zonesKey = JSON.stringify(zones);
  const donorKey = donor ? `${donor.lat},${donor.lon}` : '';
  const pickKey = pick ? `${pick.lat},${pick.lon},${pickRadiusKm ?? ''},${pickLevel}` : '';
  const fitKey = `${points.map((p) => p.id).join(',')}|${zones.map((z) => z.id).join(',')}|${donorKey}`;

  const everything = useCallback(() => {
    const b = L.latLngBounds([]);
    points.forEach((p) => b.extend([p.lat, p.lon]));
    zones.forEach((z) => b.extend(circleBox(z.lat, z.lon, z.radiusKm)));
    if (donor) b.extend([donor.lat, donor.lon]);
    return b;
  }, [pointsKey, zonesKey, donorKey]); // eslint-disable-line

  useEffect(() => {
    if (!el.current) return;
    let cancelled = false;
    let timer = 0;
    const m = L.map(el.current, { scrollWheelZoom: false, zoomControl: true, zoomSnap: 0.5, wheelPxPerZoomLevel: 80 }).setView([22.4, 71.6], 7);
    map.current = m;
    groups.current = { zones: L.layerGroup().addTo(m), routes: L.layerGroup().addTo(m), points: L.layerGroup().addTo(m), pick: L.layerGroup().addTo(m) };
    m.on('click', (e: L.LeafletMouseEvent) => cb.current.onPick?.({ lat: round(e.latlng.lat), lon: round(e.latlng.lng) }));
    // The mouse wheel zooms the map only after the map has been clicked, so scrolling the page never gets stuck on it.
    const c = m.getContainer();
    const on = () => m.scrollWheelZoom.enable();
    const off = () => m.scrollWheelZoom.disable();
    c.addEventListener('mousedown', on);
    c.addEventListener('touchstart', on, { passive: true });
    c.addEventListener('mouseleave', off);
    // Zone names are shown once the map is zoomed in far enough for them not to crowd the camp names.
    const labels = () => c.classList.toggle('zone-labels-on', m.getZoom() >= 9);
    m.on('zoomend', labels);
    labels();
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);
    getConfig().then((cfg) => {
      if (cancelled) return;
      let loaded = 0;let failed=0;
      const tiles = L.tileLayer(cfg.mapTileUrl, { attribution: cfg.mapAttribution, maxZoom: 18 });
      tiles.on('tileload', () => { loaded++; });
      tiles.on('tileerror',()=>{failed++;if(failed>=4&&loaded===0&&!cancelled)cb.current.onFail()});
      tiles.addTo(m);
      timer = window.setTimeout(() => { if (loaded === 0) cb.current.onFail(); }, 7000);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      ro.disconnect();
      c.removeEventListener('mousedown', on);
      c.removeEventListener('touchstart', on);
      c.removeEventListener('mouseleave', off);
      // A zoom that is still running would touch the map after it is gone (Leaflet finishes it on a timer),
      // so it is marked as finished first.
      (m as unknown as { _animatingZoom: boolean })._animatingZoom = false;
      try { m.stop(); m.off(); m.remove(); } catch { /* the map was already gone */ }
      map.current = null;
      groups.current = null;
    };
  }, []);

  // Fit the map to what is on it: when the set of places changes, and when the "show everything" button is pressed.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (fitKey !== fitted.current || fit > 0) {
      const b = everything();
      if (pick) b.extend([pick.lat, pick.lon]);
      if (b.isValid() && (points.length > 0 || zones.length > 0 || donor)) {
        fitted.current = fitKey;
        m.fitBounds(b.pad(0.25), { maxZoom: 12 });
      }
    }
  }, [fitKey, fit]); // eslint-disable-line

  // Move to a camp or a zone chosen in a list
  useEffect(() => {
    const m = map.current;
    if (!m || focusId == null) return;
    const p = points.find((x) => x.id === focusId);
    if (p) m.panTo([p.lat, p.lon]);
  }, [focusId]); // eslint-disable-line
  useEffect(() => {
    const m = map.current;
    if (!m || focusZoneId == null) return;
    const z = zones.find((x) => x.id === focusZoneId);
    if (z) m.fitBounds(circleBox(z.lat, z.lon, z.radiusKm).pad(0.3), { maxZoom: 12 });
  }, [focusZoneId]); // eslint-disable-line

  // Danger zones: shaded circles that pulse, with a warning sign in the middle
  useEffect(() => {
    const g = groups.current;
    if (!g) return;
    g.zones.clearLayers();
    zones.forEach((z) => {
      const col = ZONE_COLOUR[z.level];
      const on = focusZoneId === z.id;
      const circle = L.circle([z.lat, z.lon], {
        radius: z.radiusKm * 1000, color: col, weight: on ? 4 : 2.5, dashArray: '10 7', fillColor: col, fillOpacity: 0.16,
        className: `zone-ring ${z.level.toLowerCase()}`, bubblingMouseEvents: false, interactive: !onPick,
      });
      const tip = document.createElement('div');
      const name = document.createElement('b');
      name.textContent = z.name;
      const what = document.createElement('span');
      what.textContent = `${zoneTitle(z)} · ${z.radiusKm} km${z.campsInside > 0 ? ` · ${z.campsInside} ${z.campsInside === 1 ? 'camp' : 'camps'} inside` : ''}`;
      tip.append(name, what);
      circle.bindTooltip(tip, { sticky: true, direction: 'top', className: 'map-label' });
      circle.on('click', () => cb.current.onSelectZone?.(on ? null : z.id));
      circle.addTo(g.zones);
      const glyph = L.marker([z.lat, z.lon], {
        interactive: false, keyboard: false,
        icon: L.divIcon({ className: `zone-glyph ${z.level.toLowerCase()}`, html: '<b>!</b>', iconSize: [26, 26], iconAnchor: [13, 13] }),
      });
      glyph.bindTooltip(z.name, { permanent: true, direction: 'top', offset: [0, -12], className: `zone-label ${z.level.toLowerCase()}` });
      glyph.addTo(g.zones);
    });
  }, [zonesKey, focusZoneId, !!onPick]); // eslint-disable-line

  // Camp markers and the donor's position
  useEffect(() => {
    const m = map.current, g = groups.current;
    if (!m || !g) return;
    g.points.clearLayers();
    points.forEach((p) => {
      const on = focusId === p.id;
      if (p.state === 'red') {
        L.circleMarker([p.lat, p.lon], { radius: 9, stroke: false, fillColor: COLOUR.red, fillOpacity: 0.6, className: 'halo', interactive: false }).addTo(g.points);
      }
      const marker = L.circleMarker([p.lat, p.lon], {
        radius: on ? 12 : 9, color: '#2A1B0E', weight: 2.5, fillColor: COLOUR[p.state], fillOpacity: 1, bubblingMouseEvents: !!cb.current.onPick,
      });
      const tip = document.createElement('div');
      const name = document.createElement('b');
      name.textContent = p.label;
      tip.appendChild(name);
      if (p.sub) {
        const sub = document.createElement('span');
        sub.textContent = p.sub;
        tip.appendChild(sub);
      }
      marker.bindTooltip(tip, { permanent: true, direction: 'right', offset: [10, 0], className: 'map-label' });
      marker.on('click', () => cb.current.onSelect?.(on ? null : p.id));
      marker.addTo(g.points);
    });
    if (donor) {
      L.circleMarker([donor.lat, donor.lon], { radius: 7, color: '#fff', weight: 3, fillColor: '#0B7A85', fillOpacity: 1, interactive: false })
        .bindTooltip('You', { permanent: true, direction: 'left', offset: [-8, 0], className: 'map-label you' }).addTo(g.points);
    }
  }, [pointsKey, focusId, donorKey, !!onPick]); // eslint-disable-line

  // Animated routes: donations on the way
  useEffect(() => {
    const g = groups.current;
    if (!g) return;
    g.routes.clearLayers();
    const vans: { m: L.Marker; pts: [number, number][]; off: number }[] = [];
    routes.forEach((r, i) => {
      const pts = arc([r.fromLat, r.fromLon], [r.toLat, r.toLon]);
      L.polyline(pts, { color: ROUTE, weight: 3, opacity: 0.95, className: 'route-flow', interactive: false }).addTo(g.routes);
      L.circleMarker([r.fromLat, r.fromLon], { radius: 4, stroke: false, fillColor: ROUTE, fillOpacity: 0.9, interactive: false }).addTo(g.routes);
      const m = L.marker(pts[0], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'van', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] }) }).addTo(g.routes);
      vans.push({ m, pts, off: (i * 0.37) % 1 });
    });
    // The vans drive along their routes; a new trip starts every 9 seconds. Stops when the map is closed.
    if (!vans.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const tick = (now: number) => {
      vans.forEach((v) => {
        const f = ((now / 9000) + v.off) % 1, x = f * (v.pts.length - 1), i = Math.min(Math.floor(x), v.pts.length - 2), k = x - i;
        v.m.setLatLng([v.pts[i][0] + (v.pts[i + 1][0] - v.pts[i][0]) * k, v.pts[i][1] + (v.pts[i + 1][1] - v.pts[i][1]) * k]);
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [routesKey]); // eslint-disable-line

  // The pin for picking a new location (and the circle of a new danger zone around it)
  useEffect(() => {
    const m = map.current, g = groups.current;
    if (!m || !g) return;
    g.pick.clearLayers();
    if (!pick) return;
    if (pickRadiusKm) {
      const col = ZONE_COLOUR[pickLevel];
      L.circle([pick.lat, pick.lon], { radius: pickRadiusKm * 1000, color: col, weight: 2.5, dashArray: '10 7', fillColor: col, fillOpacity: 0.14, interactive: false }).addTo(g.pick);
    }
    const mk = L.marker([pick.lat, pick.lon], {
      draggable: !!onPick, icon: L.divIcon({ className: 'pin', html: '', iconSize: [30, 40], iconAnchor: [15, 38] }),
    });
    mk.on('dragend', () => {
      const ll = mk.getLatLng();
      cb.current.onPick?.({ lat: round(ll.lat), lon: round(ll.lng) });
    });
    mk.addTo(g.pick);
    if (!m.getBounds().pad(-0.15).contains([pick.lat, pick.lon])) m.setView([pick.lat, pick.lon], Math.max(m.getZoom(), 12));
  }, [pickKey]); // eslint-disable-line

  return <div className={onPick ? 'mapbox picking' : 'mapbox'} style={{ height: '100%' }} ref={el} />;
}

// ---------------------------------------------------------------- offline map you can zoom and drag
// The shapes (India's states and union territories, and the land around) come from data/india-map.json, which
// ci/make_map.py builds. It is a sketch for orientation: boundaries are approximate and no international line is drawn.
type MapShapes = {
  states: { code: string; name: string; d: string; labels: [string, number, number][]; size: number }[];
  others: string; otherLabels: [string, number, number][]; seaLabels: [string, number, number][];
};
let shapesCache: Promise<MapShapes> | null = null;
function loadShapes(): Promise<MapShapes> {
  if (!shapesCache) {
    shapesCache = import('./data/india-map.json').then((m) => (m.default ?? m) as unknown as MapShapes);
    shapesCache.catch(() => { shapesCache = null; });
  }
  return shapesCache;
}
// Cities whose names are written first when there is not room for every name.
const FIRST = ['Delhi', 'New Delhi', 'Mumbai', 'Kolkata', 'Chennai', 'Bengaluru', 'Hyderabad', 'Ahmedabad', 'Pune', 'Jaipur', 'Lucknow', 'Surat', 'Nagpur',
  'Patna', 'Bhopal', 'Guwahati', 'Bhubaneswar', 'Thiruvananthapuram', 'Srinagar', 'Kochi', 'Visakhapatnam', 'Indore', 'Kanpur', 'Raipur', 'Ranchi',
  'Chandigarh', 'Dehradun', 'Vadodara', 'Rajkot', 'Varanasi', 'Coimbatore', 'Amritsar', 'Leh', 'Port Blair', 'Imphal', 'Shillong', 'Panaji'];
const rank = (t: Place) => { const i = FIRST.findIndex((n) => t.name === n || t.name.startsWith(`${n} (`)); return t.tier * 100 + (i < 0 ? 99 : i); };

type View = { lon: number; lat: number; s: number }; // s: pixels per degree of latitude
type Size = { w: number; h: number };
const REGION = { lon0: 67.0, lon1: 98.0, lat0: 6.0, lat1: 37.5 }; // all of India
const MAX_SCALE = 5200;  // closest zoom: about 47 pixels to a kilometre
const FIT_MAX = 300;     // the map does not zoom in closer than this by itself
const TOWN_ZOOM = [-9, -1.3, -0.3, 0.8, 1.8]; // a town of each size class shows from this zoom on (class 0 = the largest cities)
const baseScale = ({ w, h }: Size) => Math.min(w / ((REGION.lon1 - REGION.lon0) * COS), h / (REGION.lat1 - REGION.lat0));
/** Zoom on one fixed scale for every map size: 0 is roughly "one state fills the map". */
const zoomOf = (s: number) => Math.log2(s / 80);
const clampView = (v: View, size: Size): View => {
  const b = baseScale(size);
  return {
    s: Math.min(Math.max(v.s, b * 0.8), MAX_SCALE),
    lon: Math.min(Math.max(v.lon, 62), 100), lat: Math.min(Math.max(v.lat, 4), 39),
  };
};
/** The view that shows all the given places and zones. */
function fitView(size: Size, pts: LatLon[], zones: Zone[]): View {
  const b = baseScale(size);
  const lons: number[] = [], lats: number[] = [];
  pts.forEach((p) => { lons.push(p.lon); lats.push(p.lat); });
  zones.forEach((z) => {
    const dLat = z.radiusKm / KM_DEG, dLon = dLat / COS;
    lons.push(z.lon - dLon, z.lon + dLon);
    lats.push(z.lat - dLat, z.lat + dLat);
  });
  if (lons.length === 0) return { lon: (REGION.lon0 + REGION.lon1) / 2, lat: (REGION.lat0 + REGION.lat1) / 2, s: b };
  const lo0 = Math.min(...lons), lo1 = Math.max(...lons), la0 = Math.min(...lats), la1 = Math.max(...lats);
  const s = Math.min((size.w * 0.8) / (Math.max(lo1 - lo0, 0.05) * COS), (size.h * 0.8) / Math.max(la1 - la0, 0.05), FIT_MAX);
  const sFit = Math.max(s, b);
  // Names sit to the right of the camps, so the centre moves a little to the right to leave them room.
  return clampView({ lon: (lo0 + lo1) / 2 + 45 / (sFit * COS), lat: (la0 + la1) / 2, s: sFit }, size);
}

/**
 * A map drawn by the app itself, with no map pictures to download. Drag to move, pinch or use + and − to zoom, and the
 * mouse wheel zooms after the map has been clicked. Place names appear as you zoom in.
 */
function SketchMap({ points, routes = [], focusId, onSelect, pick, onPick, donor, zones = [], focusZoneId, onSelectZone, pickRadiusKm,
  pickLevel = 'WARNING', fit }: Props & { fit: number }) {
  const uid = useId().replace(/:/g, '');
  const wrap = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const [view, setViewState] = useState<View | null>(null);
  const viewRef = useRef<View | null>(null);
  const touched = useRef(false); // the person has moved the map: do not move it back by itself
  const active = useRef(false); // the wheel only zooms after a click on the map
  const anim = useRef(0);
  const [grabbing, setGrabbing] = useState(false);
  const [shapes, setShapes] = useState<MapShapes | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  useEffect(() => {
    let alive = true;
    loadShapes().then((m) => { if (alive) setShapes(m); }).catch(() => undefined);
    loadPlaces().then((p) => { if (alive) setPlaces(p.all); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const itemsKey = `${points.map((p) => p.id).join(',')}|${zones.map((z) => z.id).join(',')}|${donor ? `${donor.lat},${donor.lon}` : ''}`;

  const setView = useCallback((v: View) => {
    const c = clampView(v, sizeRef.current);
    viewRef.current = c;
    setViewState(c);
  }, []);
  const flyTo = useCallback((target: View, ms = 380) => {
    cancelAnimationFrame(anim.current);
    const from = viewRef.current;
    const to = clampView(target, sizeRef.current);
    if (!from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setView(to); return; }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      setView({ lon: from.lon + (to.lon - from.lon) * e, lat: from.lat + (to.lat - from.lat) * e, s: from.s * Math.pow(to.s / from.s, e) });
      if (k < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
  }, [setView]);
  /** Zoom by a factor while keeping the place under (x, y) where it is. */
  const zoomAt = useCallback((x: number, y: number, factor: number, animate = false) => {
    const v = viewRef.current, sz = sizeRef.current;
    if (!v) return;
    const s2 = clampView({ ...v, s: v.s * factor }, sz).s;
    const lonAt = v.lon + (x - sz.w / 2) / (v.s * COS), latAt = v.lat - (y - sz.h / 2) / v.s;
    const next = { s: s2, lon: lonAt - (x - sz.w / 2) / (s2 * COS), lat: latAt + (y - sz.h / 2) / s2 };
    touched.current = true;
    if (animate) flyTo(next, 260); else { cancelAnimationFrame(anim.current); setView(next); }
  }, [flyTo, setView]);

  // The size of the map follows its box on the page.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fit to what is on the map, unless the person has already moved it.
  useEffect(() => {
    if (size.w === 0 || (viewRef.current && touched.current)) return;
    const chosen = focusZoneId == null ? null : zones.find((x) => x.id === focusZoneId);
    setView(chosen ? fitView(size, [], [chosen]) : fitView(size, [...points, ...(donor ? [donor] : [])], zones));
  }, [size.w, size.h, itemsKey]); // eslint-disable-line
  useEffect(() => {
    if (fit === 0 || size.w === 0) return;
    touched.current = false;
    flyTo(fitView(size, [...points, ...(donor ? [donor] : [])], zones));
  }, [fit]); // eslint-disable-line
  // Move to a camp or a zone chosen in a list
  useEffect(() => {
    const v = viewRef.current;
    const p = focusId == null ? null : points.find((x) => x.id === focusId);
    if (v && p) { touched.current = true; flyTo({ ...v, lon: p.lon, lat: p.lat, s: Math.max(v.s, 160) }); }
  }, [focusId]); // eslint-disable-line
  useEffect(() => {
    const z = focusZoneId == null ? null : zones.find((x) => x.id === focusZoneId);
    if (z && viewRef.current && sizeRef.current.w > 0) { touched.current = true; flyTo(fitView(sizeRef.current, [], [z])); }
  }, [focusZoneId]); // eslint-disable-line
  // A pin placed outside the visible part of the map brings the map to it.
  useEffect(() => {
    const v = viewRef.current, sz = sizeRef.current;
    if (!v || !pick || sz.w === 0) return;
    const x = sz.w / 2 + (pick.lon - v.lon) * v.s * COS, y = sz.h / 2 - (pick.lat - v.lat) * v.s;
    if (x < 30 || x > sz.w - 30 || y < 30 || y > sz.h - 30) { touched.current = true; flyTo({ ...v, lon: pick.lon, lat: pick.lat, s: Math.max(v.s, 220) }); }
  }, [pick?.lat, pick?.lon]); // eslint-disable-line

  // The mouse wheel (needs a handler that is allowed to stop the page from scrolling)
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (!active.current) return;
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-dy * 0.0018));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  // Dragging with a mouse or a finger, and pinching with two fingers
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; lon: number; lat: number; moved: boolean } | null>(null);
  const pinch = useRef<{ d: number; s: number } | null>(null);
  const justDragged = useRef(false);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelAnimationFrame(anim.current);
    active.current = true;
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    const v = viewRef.current;
    if (!v) return;
    if (ptrs.current.size === 1) drag.current = { x: p.x, y: p.y, lon: v.lon, lat: v.lat, moved: false };
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: v.s };
      drag.current = null;
    }
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!ptrs.current.has(e.pointerId)) return;
    const p = local(e);
    ptrs.current.set(e.pointerId, p);
    const v = viewRef.current;
    if (!v) return;
    if (pinch.current && ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const factor = (pinch.current.s * (d / pinch.current.d)) / v.s;
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, factor);
      justDragged.current = true;
    } else if (drag.current) {
      const dx = p.x - drag.current.x, dy = p.y - drag.current.y;
      if (!drag.current.moved && Math.hypot(dx, dy) < 4) return;
      if (!drag.current.moved) {
        drag.current.moved = true;
        try { svgRef.current!.setPointerCapture(e.pointerId); } catch { /* the pointer may already be gone */ }
        setGrabbing(true);
      }
      touched.current = true;
      justDragged.current = true;
      setView({ ...v, lon: drag.current.lon - dx / (v.s * COS), lat: drag.current.lat + dy / v.s });
    }
  };
  const onPointerEnd = (e: React.PointerEvent<SVGSVGElement>) => {
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size < 2) pinch.current = null;
    if (ptrs.current.size === 0) { drag.current = null; setGrabbing(false); window.setTimeout(() => { justDragged.current = false; }, 0); }
    if (e.pointerType === 'mouse' && e.type === 'pointerleave') active.current = false;
  };
  const onKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    const v = viewRef.current;
    if (!v) return;
    const step = 90;
    const move = (dx: number, dy: number) => { e.preventDefault(); touched.current = true; setView({ ...v, lon: v.lon + dx / (v.s * COS), lat: v.lat - dy / v.s }); };
    if (e.key === 'ArrowLeft') move(-step, 0);
    else if (e.key === 'ArrowRight') move(step, 0);
    else if (e.key === 'ArrowUp') move(0, -step);
    else if (e.key === 'ArrowDown') move(0, step);
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomAt(size.w / 2, size.h / 2, 1.7, true); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomAt(size.w / 2, size.h / 2, 1 / 1.7, true); }
    else if (e.key === '0') { e.preventDefault(); touched.current = false; flyTo(fitView(size, [...points, ...(donor ? [donor] : [])], zones)); }
  };
  const onClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (justDragged.current) { justDragged.current = false; return; }
    const v = viewRef.current;
    if (!onPick || !v) return;
    const { x, y } = local(e);
    onPick({ lat: round(v.lat - (y - size.h / 2) / v.s), lon: round(v.lon + (x - size.w / 2) / (v.s * COS)) });
  };
  const onDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (onPick) return;
    const { x, y } = local(e);
    zoomAt(x, y, 2, true);
  };

  const { w, h } = size;
  const v = view;
  let body: React.ReactNode = null;
  if (v && w > 0) {
    const px = (lon: number) => w / 2 + (lon - v.lon) * v.s * COS;
    const py = (lat: number) => h / 2 - (lat - v.lat) * v.s;
    const pxPerKm = v.s / KM_DEG;
    const zoom = zoomOf(v.s);
    const onScreen = (x: number, y: number, pad = 40) => x > -pad && x < w + pad && y > -pad && y < h + pad;

    // Place names: the most important first; a name is skipped when it would sit on top of one already placed.
    const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const free = (x0: number, y0: number, x1: number, y1: number) => !taken.some((t) => x0 < t.x1 && x1 > t.x0 && y0 < t.y1 && y1 > t.y0);
    points.forEach((p) => {
      const x = px(p.lon), y = py(p.lat), len = Math.max(p.label.length, (p.sub ?? '').length) * 7.6 + 30;
      taken.push({ x0: x - len, y0: y - 16, x1: x + len, y1: y + 18 });
    });
    // State names: the largest first, and fewer of them once the map is zoomed in to towns.
    const stateNames = (shapes?.states ?? []).slice().sort((p, q) => q.size - p.size).flatMap((st) => st.labels.map((l) => ({ l, size: st.size })))
      .filter(({ l, size }) => onScreen(px(l[1]), py(l[2]), 60) && (zoom < 1.2 || size > 3) && zoom < 2.6).filter(({ l }) => {
        const x = px(l[1]), y = py(l[2]), half = l[0].length * 3.6 + 6;
        if (zoom < -1.6 && !free(x - half, y - 8, x + half, y + 6)) return false;
        taken.push({ x0: x - half, y0: y - 8, x1: x + half, y1: y + 6 });
        return true;
      }).map(({ l }) => l);
    const towns = places.filter((t) => zoom >= TOWN_ZOOM[t.tier] && onScreen(px(t.lon), py(t.lat)))
      .sort((p, q) => rank(p) - rank(q)).slice(0, 400).filter((t) => {
        const x = px(t.lon), y = py(t.lat), len = t.name.length * 5.9 + 10;
        if (!free(x - 3, y - 9, x + len, y + 6)) return false;
        taken.push({ x0: x - 3, y0: y - 9, x1: x + len, y1: y + 6 });
        return true;
      }).slice(0, 70);
    const km = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].filter((k) => k * pxPerKm <= 130).pop() ?? 1;
    const barLen = km * pxPerKm;

    body = (
      <>
        <defs>
          {(['SEVERE', 'WARNING', 'WATCH'] as ZoneLevel[]).map((l) => (
            <pattern key={l} id={`${uid}-hatch-${l}`} width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="9" height="9" fill={ZONE_COLOUR[l]} opacity="0.1" />
              <line x1="0" y1="0" x2="0" y2="9" stroke={ZONE_COLOUR[l]} strokeWidth="2.4" opacity="0.4" />
            </pattern>
          ))}
        </defs>
        <rect className="sea-area" x="0" y="0" width={w} height={h} />
        {shapes && (
          <g transform={`matrix(${(v.s * COS) / 100} 0 0 ${-v.s / 100} ${w / 2 - v.lon * v.s * COS} ${h / 2 + v.lat * v.s})`}>
            <path className="other" d={shapes.others} />
            {shapes.states.map((st) => <path key={st.code} className="land state" d={st.d} />)}
          </g>
        )}
        {(shapes?.otherLabels ?? []).filter(([, lo, la]) => onScreen(px(lo), py(la), 120)).map(([name, lo, la]) => (
          <text key={name} className="area" x={px(lo)} y={py(la)} fontSize="11" textAnchor="middle">{name}</text>
        ))}
        {(shapes?.seaLabels ?? []).filter(([name, lo, la]) => onScreen(px(lo), py(la), 120) && (zoom >= -0.6 || !name.startsWith('Gulf'))).map(([name, lo, la]) => (
          <text key={name} className="sea" x={px(lo)} y={py(la)} fontSize="11" fontStyle="italic" textAnchor="middle">{name}</text>
        ))}
        {stateNames.map(([name, lo, la]) => (
          <text key={name} className="state-name" x={px(lo)} y={py(la)} fontSize={zoom < -1.6 ? 9.5 : 11.5} textAnchor="middle">{name}</text>
        ))}
        {zones.map((z) => {
          const cx = px(z.lon), cy = py(z.lat), r = Math.max(z.radiusKm * pxPerKm, 7);
          if (cx + r < -20 || cx - r > w + 20 || cy + r < -20 || cy - r > h + 20) return null;
          const col = ZONE_COLOUR[z.level], on = focusZoneId === z.id;
          const clickable = !!onSelectZone && !onPick;
          const camps = z.campsInside > 0 ? ` ${z.campsInside} ${z.campsInside === 1 ? 'camp is' : 'camps are'} inside.` : '';
          return (
            <g key={z.id} className={`zone ${z.level.toLowerCase()}${on ? ' on' : ''}`} style={{ pointerEvents: clickable ? 'auto' : 'none', cursor: clickable ? 'pointer' : undefined }}
              role={clickable ? 'button' : undefined} tabIndex={clickable ? 0 : undefined} aria-label={`${z.name}, ${zoneTitle(z)}`}
              onKeyDown={(e) => { if (clickable && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelectZone!(on ? null : z.id); } }}
              onClick={(e) => { if (clickable) { e.stopPropagation(); if (!justDragged.current) onSelectZone!(on ? null : z.id); } }}>
              <title>{`${z.name}: ${zoneTitle(z)}, ${z.radiusKm} km.${camps}`}</title>
              <circle cx={cx} cy={cy} r={r} fill={`url(#${uid}-hatch-${z.level})`} stroke={col} strokeWidth={on ? 3.6 : 2.2} strokeDasharray="10 7" className="zone-ring" />
              <g transform={`translate(${cx} ${cy})`}>
                <path d="M0 -12 L11.5 8 H-11.5 Z" fill={col} stroke="#fff" strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M0 -4.5 V1.5 M0 4.5 V4.7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
              </g>
              {(r > 26 || on) && <text className="zone-name" x={cx} y={cy - Math.max(r, 20) - 7} fontSize="11.5" fontWeight="700" textAnchor="middle" fill={col}>{z.name}</text>}
            </g>
          );
        })}

        {towns.map((t) => (
          <g key={`${t.name}-${t.lat}`} className="town"><circle cx={px(t.lon)} cy={py(t.lat)} r={t.tier === 0 ? 2.6 : 2} /><text x={px(t.lon) + 5} y={py(t.lat) + 3.5} fontSize={t.tier === 0 ? 11 : 10.5} fontWeight={t.tier === 0 ? 700 : 400}>{t.name}</text></g>
        ))}
        <g className="scale" transform={`translate(${w - 18 - barLen} ${h - 16})`}>
          <path d={`M0 0h${barLen.toFixed(1)}M0 -4v8M${barLen.toFixed(1)} -4v8`} />
          <text x={barLen / 2} y="-7" textAnchor="middle" fontSize="10.5">{km} km</text>
        </g>

        {routes.map((r, i) => {
          const x1 = px(r.fromLon), y1 = py(r.fromLat), x2 = px(r.toLon), y2 = py(r.toLat);
          const cx = (x1 + x2) / 2 - (y2 - y1) * 0.18, cy = (y1 + y2) / 2 + (x2 - x1) * 0.18;
          return (
            <g key={i}>
              <path d={`M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}`} fill="none" stroke={ROUTE} strokeWidth="2.5" className="route-flow" />
              <circle cx={x1} cy={y1} r="3.5" fill={ROUTE} />
              <g className="van-svg"><circle r="8" fill="#fff" stroke={ROUTE} strokeWidth="2.5" /><circle r="3" fill={ROUTE} />
                <animateMotion dur={`${8 + (i % 4)}s`} begin={`-${(i * 1.7).toFixed(1)}s`} repeatCount="indefinite" path={`M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}`} /></g>
            </g>
          );
        })}
        {points.map((p, i) => {
          const on = focusId === p.id, x = px(p.lon), y = py(p.lat);
          if (!onScreen(x, y, 60)) return null;
          // Put the label on the left when another camp sits close to the right, so names do not overlap.
          const left = points.some((q, j) => j !== i && px(q.lon) - x > -4 && px(q.lon) - x < 120
            && Math.abs(py(q.lat) - y) < 30 && (px(q.lon) - x > 4 || j < i));
          return (
            <g key={p.id} transform={`translate(${x} ${y})`} className={onSelect ? 'camp-dot' : ''}
              role={onSelect ? 'button' : undefined} tabIndex={onSelect ? 0 : undefined} aria-label={onSelect ? `${p.label}${p.sub ? `, ${p.sub}` : ''}` : undefined}
              onKeyDown={(e) => { if (onSelect && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(on ? null : p.id); } }}
              onClick={(e) => { if (onSelect) { e.stopPropagation(); if (!justDragged.current) onSelect(on ? null : p.id); } }}>
              {p.state === 'red' && <circle r="9" fill={COLOUR.red} className="halo" />}
              <circle r={on ? 11 : 8} fill={COLOUR[p.state]} stroke="#2A1B0E" strokeWidth="2.5" />
              <text className="lbl" x={left ? -14 : 14} y="-1" fontSize="12.5" fontWeight="700" textAnchor={left ? 'end' : 'start'}>{p.label}</text>
              {p.sub && <text className="lbl sub" x={left ? -14 : 14} y="12" fontSize="10.5" textAnchor={left ? 'end' : 'start'}>{p.sub}</text>}
            </g>
          );
        })}
        {donor && (
          <g transform={`translate(${px(donor.lon)} ${py(donor.lat)})`}>
            <circle r="7" fill="#0B7A85" stroke="#fff" strokeWidth="3" />
            <text className="lbl" x="-12" y="4" fontSize="11" fontWeight="700" textAnchor="end">You</text>
          </g>
        )}
        {pick && (
          <g transform={`translate(${px(pick.lon)} ${py(pick.lat)})`}>
            {pickRadiusKm ? <circle r={pickRadiusKm * pxPerKm} fill={`url(#${uid}-hatch-${pickLevel})`} stroke={ZONE_COLOUR[pickLevel]} strokeWidth="2.2" strokeDasharray="10 7" /> : null}
            <path d="M0 0 C-10 -14 -12 -20 -12 -25 A12 12 0 1 1 12 -25 C12 -20 10 -14 0 0z" fill={COLOUR.red} stroke="#fff" strokeWidth="2.5" />
            <circle cy="-25" r="4.5" fill="#fff" />
          </g>
        )}
      </>
    );
  }

  return (
    <div className="sketch" ref={wrap} style={{ height: '100%' }}>
      <svg ref={svgRef} viewBox={`0 0 ${Math.max(w, 1)} ${Math.max(h, 1)}`} width="100%" height="100%" role="application" tabIndex={0}
        aria-label="Map of India with the relief camps and danger zones. Use the arrow keys to move, plus and minus to zoom, zero to show everything."
        className={`${onPick ? 'picking' : ''}${grabbing ? ' grabbing' : ''}`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onPointerLeave={onPointerEnd}
        onKeyDown={onKey} onClick={onClick} onDoubleClick={onDoubleClick} onBlur={() => { active.current = false; }}>
        {body}
      </svg>
      <span className="sk-note">Sketch map. Boundaries are approximate.</span>
      <div className="sk-zoom">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => zoomAt(w / 2, h / 2, 1.7, true)}><IconPlus size={18} /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => zoomAt(w / 2, h / 2, 1 / 1.7, true)}><IconMinus size={18} /></button>
      </div>
    </div>
  );
}
