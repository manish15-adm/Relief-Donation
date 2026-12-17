import { useEffect, useMemo, useState } from 'react';
import { api, type Camp, type User, type Zone, type ZoneLevel } from './api';
import { CountUp } from './anim';
import { DangerTag } from './Danger';
import { distanceKm, HAZARDS, hazardText, LEVEL_HELP, LEVEL_TEXT, parseLatLon, zoneTitle, type LatLon } from './geo';
import { IconAlert, IconCheck, IconPin, IconPlus } from './Icons';
import MapView, { type MapPoint } from './MapView';
import { Page } from './Page';

type Form = { id: number | null; name: string; hazard: string; level: ZoneLevel; radiusKm: number; advice: string };
const BLANK: Form = { id: null, name: '', hazard: 'FLOOD', level: 'WARNING', radiusKm: 10, advice: '' };

/** Coordinator and administrator: mark the places that are not safe right now, raise them, and close them again. */
export default function Zones({ user }: { user: User }) {
  const [zones, setZones] = useState<Zone[]>([]);
  const [camps, setCamps] = useState<Camp[]>([]);
  const [focus, setFocus] = useState<number | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [pick, setPick] = useState<LatLon | null>(null);
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState<number | null>(null);

  const load = () => api<Zone[]>('/zones?all=true').then(setZones).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    api<Camp[]>('/camps').then(setCamps).catch(() => undefined);
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, []);

  const open = zones.filter((z) => z.active);
  const closed = zones.filter((z) => !z.active);
  const campPoints: MapPoint[] = camps.filter((c) => c.status === 'VERIFIED')
    .map((c) => ({ id: c.id, lat: c.lat, lon: c.lon, label: c.name.split(' - ')[0], sub: c.district, state: 'idle' }));
  const inside = useMemo(() => (form && pick
    ? camps.filter((c) => c.status === 'VERIFIED' && distanceKm(c, pick) <= form.radiusKm).map((c) => c.name)
    : []), [form, pick, camps]);
  const severe = open.filter((z) => z.level === 'SEVERE').length;
  const campsAtRisk = open.reduce((s, z) => s + z.campsInside, 0);

  const start = (z?: Zone) => {
    setError(''); setNote(''); setLink('');
    if (z) {
      setForm({ id: z.id, name: z.name, hazard: z.hazard, level: z.level, radiusKm: z.radiusKm, advice: z.advice ?? '' });
      setPick({ lat: z.lat, lon: z.lon });
      setFocus(z.id);
    } else {
      setForm({ ...BLANK });
      setPick(null);
    }
  };
  const stop = () => { setForm(null); setPick(null); setLink(''); };
  const fromLink = (text: string) => {
    setLink(text);
    const p = parseLatLon(text);
    if (p) setPick(p);
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError(''); setNote('');
    if (!pick) { setError('Click the map to place the centre of the danger zone first.'); return; }
    setBusy(true);
    try {
      const body = { name: form.name, hazard: form.hazard, level: form.level, lat: pick.lat, lon: pick.lon, radiusKm: form.radiusKm, advice: form.advice };
      const saved = form.id
        ? await api<Zone>(`/zones/${form.id}`, { method: 'PUT', body })
        : await api<Zone>('/zones', { method: 'POST', body });
      setNote(form.id
        ? `${saved.name} is updated.`
        : `${saved.name} is now on every map.${form.level !== 'WATCH' ? ' Volunteers, transport partners and coordinators have been told.' : ''}`);
      stop();
      setFocus(saved.id);
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const closeZone = async (z: Zone) => {
    setError(''); setNote('');
    try {
      await api(`/zones/${z.id}/close`, { method: 'POST', body: {} });
      setNote(`${z.name} is closed and removed from the maps.`);
      setSure(null);
      if (focus === z.id) setFocus(null);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Page kicker={<><span className="pulse red" /> Safety</>} title="Danger zones"
      sub="Mark places that are not safe right now. They appear as shaded circles on every map, camps inside them are flagged, and volunteers and drivers are told."
      aside={(
        <div className="band-stats">
          <div className="band-stat"><b><CountUp value={open.length} /></b><span>open zones</span></div>
          <div className="band-stat"><b><CountUp value={severe} /></b><span>severe</span></div>
          <div className="band-stat"><b><CountUp value={campsAtRisk} /></b><span>camps inside</span></div>
        </div>
      )}>
      {error && <div className="error" role="alert"><IconAlert size={18} /> {error}</div>}
      {note && <div className="success" role="status"><IconCheck size={18} /> {note}</div>}
      <div className="ops">
        <div className="ops-map">
          <div className="map-card">
            <div className="map-head">
              <h3>{form ? (form.id ? 'Move the centre if needed' : 'Click the map to place the centre') : 'Where the danger is'}</h3>
              {!form && <button className="primary" onClick={() => start()}><IconPlus size={16} /> Add a danger zone</button>}
            </div>
            <MapView points={campPoints} zones={open} height={520} focusZoneId={form ? null : focus} onSelectZone={(id) => setFocus(id)}
              pick={form ? pick : null} onPick={form ? setPick : undefined} pickRadiusKm={form && pick ? form.radiusKm : undefined} pickLevel={form?.level} />
            <div className="map-legend">
              <span><i className="dot grey" /> Relief camp</span>
              <span><i className="dot hatch severe" /> Severe</span><span><i className="dot hatch warning" /> Warning</span><span><i className="dot hatch watch" /> Watch</span>
            </div>
          </div>
        </div>

        <div className="ops-list">
          {form && (
            <form className="card zone-form" onSubmit={save}>
              <h2>{form.id ? 'Change this danger zone' : 'New danger zone'}</h2>
              <label>Name
                <input value={form.name} maxLength={80} required placeholder="For example: Tapi river flood belt, Surat" onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <div className="grid-2">
                <label>What is the danger?
                  <select value={form.hazard} onChange={(e) => setForm({ ...form, hazard: e.target.value })}>
                    {HAZARDS.map((h) => <option key={h.id} value={h.id}>{h.label}</option>)}
                  </select>
                </label>
                <label>Size of the area (radius, km)
                  <input type="number" min={1} max={300} step={0.5} value={form.radiusKm} onChange={(e) => setForm({ ...form, radiusKm: Math.max(1, Math.min(300, Number(e.target.value) || 1)) })} />
                </label>
              </div>
              <input type="range" aria-label="Radius in kilometres" min={1} max={150} value={Math.min(form.radiusKm, 150)} style={{ padding: 0, border: 'none' }}
                onChange={(e) => setForm({ ...form, radiusKm: Number(e.target.value) })} />
              <fieldset className="levels">
                <legend>How serious is it?</legend>
                {(['WATCH', 'WARNING', 'SEVERE'] as ZoneLevel[]).map((l) => (
                  <label key={l} className={`level ${l.toLowerCase()}${form.level === l ? ' on' : ''}`}>
                    <input type="radio" name="level" checked={form.level === l} onChange={() => setForm({ ...form, level: l })} />
                    <b>{LEVEL_TEXT[l]}</b><span>{LEVEL_HELP[l]}</span>
                  </label>
                ))}
              </fieldset>
              <label>What should people do? <span className="hint">Shown to everyone who looks at this zone. Keep it short and clear.</span>
                <textarea rows={3} maxLength={300} value={form.advice} onChange={(e) => setForm({ ...form, advice: e.target.value })}
                  placeholder="For example: Keep vehicles off the river road. Hand over supplies at the school gate." />
              </label>
              <label>Or paste a place from Google Maps <span className="hint">A link, or latitude and longitude. The centre moves there.</span>
                <input value={link} placeholder="23.0225, 72.5714" onChange={(e) => fromLink(e.target.value)} />
              </label>
              <p className="muted small"><IconPin size={14} /> {pick ? <>Centre at <b>{pick.lat.toFixed(4)}, {pick.lon.toFixed(4)}</b>.</> : 'No centre yet. Click the map.'}
                {pick && <> {inside.length > 0 ? <>Camps inside: <b>{inside.join('; ')}</b>.</> : 'No camp is inside this circle.'}</>}</p>
              <div className="row gap">
                <button className="primary" type="submit" disabled={busy}>{form.id ? 'Save changes' : 'Add the danger zone'}</button>
                <button type="button" onClick={stop}>Cancel</button>
              </div>
            </form>
          )}

          {!form && open.length === 0 && (
            <div className="empty"><IconCheck size={30} /><h3>No danger zones</h3><p>Everything is open. Add a zone when an area becomes unsafe.</p></div>
          )}
          {!form && open.map((z) => (
            <section key={z.id} className={`zone-row ${z.level.toLowerCase()}${focus === z.id ? ' on' : ''}`}>
              <header>
                <button className="zone-pick" onClick={() => setFocus(focus === z.id ? null : z.id)} aria-pressed={focus === z.id}>
                  <b>{z.name}</b>
                  <span className="muted small">{hazardText(z.hazard)} · {z.radiusKm} km · since {z.since}</span>
                </button>
                <DangerTag zone={z} />
              </header>
              <p className="small">{z.campsInside > 0 ? <><b>{z.campsInside} {z.campsInside === 1 ? 'camp' : 'camps'} inside:</b> {z.campNames}</> : <span className="muted">No camp is inside this zone.</span>}</p>
              {z.advice && <p className="small muted">{z.advice}</p>}
              <div className="row gap">
                <button onClick={() => start(z)}>Change</button>
                {sure === z.id
                  ? <><button className="danger" onClick={() => closeZone(z)}>Yes, close it</button><button onClick={() => setSure(null)}>Keep it</button></>
                  : <button onClick={() => setSure(z.id)}>All clear, close zone</button>}
              </div>
            </section>
          ))}
          {!form && closed.length > 0 && (
            <details className="closed-zones">
              <summary>Closed zones ({closed.length})</summary>
              {closed.map((z) => <p key={z.id} className="small muted"><b>{z.name}</b>: {zoneTitle(z)} · {z.radiusKm} km</p>)}
            </details>
          )}
          <p className="muted small">{user.role === 'ADMIN' ? 'You can add, change and close zones.' : 'Coordinators and administrators can add, change and close zones.'} Every change is written to the audit trail.</p>
        </div>
      </div>
    </Page>
  );
}
