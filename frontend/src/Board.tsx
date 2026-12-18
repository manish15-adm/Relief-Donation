import { useEffect, useRef, useState } from 'react';
import { api, type BoardData, type Camp, type FeedItem, type Need, type User } from './api';
import { DangerNote, DangerTag } from './Danger';
import { worstZoneAt } from './geo';
import { CountUp } from './anim';
import { IconBox, IconCheck, IconList, IconTruck, IconUsers, ItemBadge } from './Icons';
import MapView, { type MapPoint } from './MapView';
import { Page } from './Page';
import { OperationsPanel } from './Tracking';
import { Link } from './router';

const fmt = (n: number) => n.toLocaleString('en-IN');
const METHOD_TEXT: Record<string, string> = {
  PHONE_CALL: 'phone call', SITE_VISIT: 'site visit', PHOTO_EVIDENCE: 'photo evidence', CAMP_RECORDS: 'camp records',
};

/** FR-005: live met / unmet board, refreshed every 5 seconds. */
export default function Board({user}:{user:User}) {
  const [data, setData] = useState<BoardData | null>(null);
  const [camps, setCamps] = useState<Camp[]>([]);
  const [error, setError] = useState('');
  const [focus, setFocus] = useState<number | null>(null);
  // The map stays in view while scrolling, so it must fit the window or its bottom (legend) is cut off.
  const fit = () => Math.max(260, Math.min(470, window.innerHeight - 250));
  const [mapHeight, setMapHeight] = useState(fit);
  useEffect(() => {
    const f = () => setMapHeight(fit());
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);
  const [zoneFocus, setZoneFocus] = useState<number | null>(null);
  const [deltas, setDeltas] = useState<Record<number, number>>({});
  const prev = useRef<Map<number, number> | null>(null);

  useEffect(() => {
    let alive = true;
    let clear = 0;
    const loadCamps = () => api<Camp[]>('/camps').then((c) => alive && setCamps(c)).catch(() => undefined);
    const load = () => api<BoardData>('/board')
      .then((d) => {
        if (!alive) return;
        // Work out what changed since the last refresh, to animate it.
        const changed: Record<number, number> = {};
        if (prev.current) {
          d.needs.forEach((n) => {
            const before = prev.current!.get(n.id);
            if (before !== undefined && n.allocated > before) changed[n.id] = n.allocated - before;
          });
          if (d.needs.some((n) => !prev.current!.has(n.id))) loadCamps();
        }
        prev.current = new Map(d.needs.map((n) => [n.id, n.allocated]));
        if (Object.keys(changed).length > 0) {
          setDeltas(changed);
          window.clearTimeout(clear);
          clear = window.setTimeout(() => alive && setDeltas({}), 2800);
        }
        setData(d);
        setError('');
      })
      .catch((e) => alive && setError(e.message));
    loadCamps();
    load();
    const timer = setInterval(load, 5000);
    return () => { alive = false; clearInterval(timer); window.clearTimeout(clear); };
  }, []);

  if (!data) return <Page title="Live need board"><div className="empty"><p>{error || 'Loading the board…'}</p></div></Page>;

  const byCamp = new Map<number, Need[]>();
  data.needs.forEach((n) => byCamp.set(n.campId, [...(byCamp.get(n.campId) ?? []), n]));
  const totalQty = data.needs.reduce((s, n) => s + n.quantity, 0);
  const coveredQty = data.needs.reduce((s, n) => s + Math.min(n.allocated, n.quantity), 0);
  const deliveredQty = data.needs.reduce((s, n) => s + n.delivered, 0);
  const pct = totalQty ? Math.round((coveredQty / totalQty) * 100) : 0;
  const urgent = data.needs.filter((n) => n.priority === 'HIGH' && n.allocated < n.quantity)
    .sort((a, b) => (b.quantity - b.allocated) / b.quantity - (a.quantity - a.allocated) / a.quantity).slice(0, 3);

  const stateOf = (needs: Need[] | undefined): MapPoint['state'] => {
    if (!needs || needs.length === 0) return 'idle';
    if (needs.every((n) => n.allocated >= n.quantity)) return 'green';
    return needs.some((n) => n.allocated > 0) ? 'amber' : 'red';
  };
  const points: MapPoint[] = camps.filter((c) => c.status === 'VERIFIED').map((c) => ({
    id: c.id, lat: c.lat, lon: c.lon, label: c.name.split(' - ')[0], sub: c.district, state: stateOf(byCamp.get(c.id)),
  }));
  const streams = [...byCamp.entries()].filter(([id]) => focus === null || id === focus);
  const zones = data.zones ?? [];
  const campById = new Map(camps.map((c) => [c.id, c]));
  const zoneOfCamp = (id: number) => { const c = campById.get(id); return c ? worstZoneAt(c, zones) : null; };
  const chosenZone = zones.find((z) => z.id === zoneFocus) ?? null;

  return (
    <Page
      kicker={<><span className="pulse" /> Live · updated {data.updatedAt}{zones.length > 0 && <> · <b>{zones.length} danger {zones.length === 1 ? 'zone' : 'zones'}</b></>}</>}
      title={<><CountUp value={data.met} /> of {data.total} needs covered</>}
      sub="Every verified need across the relief camps. Needs turn green the moment a donor's offer covers them."
      aside={<Gauge pct={pct} />}
      extra={(
        <>
          <div className="stats">
            <div><i className="chip c1"><IconList size={20} /></i><b className="c-red"><CountUp value={data.unmet} /></b><span>needs still open</span></div>
            <div><i className="chip c2"><IconCheck size={20} /></i><b className="c-green"><CountUp value={data.met} /></b><span>fully covered</span></div>
            <div><i className="chip c3"><IconTruck size={20} /></i><b><CountUp value={coveredQty - deliveredQty} /></b><span>units on the way</span></div>
            <div><i className="chip c4"><IconBox size={20} /></i><b><CountUp value={deliveredQty} /></b><span>units delivered</span></div>
          </div>
          <Ticker feed={data.feed} />
        </>
      )}
    >
      {error && <div className="error">{error}</div>}
      {["COORDINATOR","ADMIN"].includes(user.role)&&<div className="feature-callout"><div><b>Relief command centre</b><p>Monitor active pickups, transport capacity and verified handovers.</p></div><Link to="command-centre" className="primary">Open command centre →</Link></div>}
      <OperationsPanel user={user} />
      <div className="ops">
        <div className="ops-map">
          <div className="map-card">
            <div className="map-head">
              <h3>Camps and deliveries on the way</h3>
              {focus !== null && <button className="link" onClick={() => setFocus(null)}>Show all camps</button>}
            </div>
            <MapView points={points} routes={data.routes} focusId={focus} onSelect={setFocus} height={mapHeight} zones={zones} focusZoneId={zoneFocus} onSelectZone={setZoneFocus} />
            <div className="map-legend">
              <span><i className="dot red" /> Open</span><span><i className="dot amber" /> Partly matched</span>
              <span><i className="dot green" /> Covered</span><span><i className="dash" /> Donation on the way</span>
              {zones.length > 0 && <span><i className="dot hatch severe" /> Danger zone</span>}
            </div>
          </div>
        </div>

        <div className="ops-list">
          {zones.length > 0 && (
            <div className="zones-panel">
              <div className="zones-title"><span className="pulse red" /> Danger zones now</div>
              {zones.map((z) => (
                <button key={z.id} className={`zone-item ${z.level.toLowerCase()}${zoneFocus === z.id ? ' on' : ''}`} aria-pressed={zoneFocus === z.id}
                  onClick={() => setZoneFocus(zoneFocus === z.id ? null : z.id)}>
                  <span><b>{z.name}</b><em>{z.campsInside > 0 ? `${z.campsInside} ${z.campsInside === 1 ? 'camp' : 'camps'} inside: ${z.campNames}` : `${z.radiusKm} km around · no camp inside`}</em></span>
                  <DangerTag zone={z} />
                </button>
              ))}
              {chosenZone && <DangerNote zone={chosenZone} />}
            </div>
          )}
          {urgent.length > 0 && focus === null && (
            <div className="urgent">
              <div className="urgent-title"><span className="pulse red" /> Most urgent now</div>
              {urgent.map((n) => (
                <button className="urgent-item" key={n.id} onClick={() => setFocus(n.campId)}>
                  <ItemBadge code={n.itemCode} size={36} />
                  <span><b>{fmt(n.quantity - n.allocated)} {n.unit} of {n.itemName}</b><em>{n.campName}</em></span>
                </button>
              ))}
            </div>
          )}
          {data.needs.length === 0 && <div className="empty"><p>No verified needs yet. Needs appear here after a coordinator verifies them.</p></div>}
          {streams.map(([campId, needs], i) => {
            const open = needs.filter((n) => n.allocated < n.quantity).length;
            return (
              <section className="stream" key={campId} style={{ animationDelay: `${i * 70}ms` }}>
                <header>
                  <span className={open ? 'pulse red' : 'pulse'} />
                  <div>
                    <h3>{needs[0].campName}{(() => { const z = zoneOfCamp(campId); return z ? <> <DangerTag zone={z} /></> : null; })()}</h3>
                    <span className="muted small">{needs[0].district}{needs[0].campPeople > 0 && <> · <IconUsers size={13} /> {fmt(needs[0].campPeople)} people</>}</span>
                  </div>
                  <span className={open ? 'pill red' : 'pill green'}>{open ? `${open} open` : 'All covered'}</span>
                </header>
                {needs.map((n) => <NeedRow key={n.id} n={n} delta={deltas[n.id]} />)}
              </section>
            );
          })}
        </div>
      </div>
      {data.districts?.length > 0 && (
            <div className="table-wrap" style={{ marginTop: '1.4rem' }}>
              <table>
                <caption className="sr">Open needs by district</caption>
                <thead><tr><th>District</th><th>Open needs</th><th>Urgent</th><th>Units still missing</th></tr></thead>
                <tbody>
                  {data.districts.map((d) => (
                    <tr key={d.district}><td><b>{d.district}</b></td><td>{d.openNeeds} of {d.needs}</td>
                      <td>{d.urgent > 0 ? <span className="pill red">{d.urgent} urgent</span> : <span className="muted">none</span>}</td>
                      <td className="figure" style={{ fontSize: '1.2rem' }}>{fmt(d.unitsMissing)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
    </Page>
  );
}

function Ticker({ feed }: { feed: FeedItem[] }) {
  if (feed.length === 0) return null;
  const items = [...feed, ...feed];
  return (
    <div className="ticker" aria-label="Latest activity">
      <span className="ticker-label">Latest</span>
      <div className="ticker-window">
        <div className="ticker-track" style={{ animationDuration: `${Math.max(28, feed.length * 7)}s` }}>
          {items.map((f, i) => <span key={i} className={`tick ${f.kind.toLowerCase()}`}><i />{f.text}<em>{f.at}</em></span>)}
        </div>
      </div>
    </div>
  );
}

function Gauge({ pct }: { pct: number }) {
  const r = 54, c = 2 * Math.PI * r;
  return (
    <div className="gauge">
      <svg viewBox="0 0 140 140" role="img" aria-label={`${pct}% of requested supplies matched`}>
        <circle cx="70" cy="70" r={r} fill="none" className="gauge-track" strokeWidth="14" />
        {pct > 0 && (
          <circle cx="70" cy="70" r={r} fill="none" strokeWidth="14" strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 70 70)" className="gauge-arc" />
        )}
        <text x="70" y="70" textAnchor="middle" className="gauge-num">{pct}%</text>
        <text x="70" y="90" textAnchor="middle" className="gauge-cap">matched</text>
      </svg>
    </div>
  );
}

function NeedRow({ n, delta }: { n: Need; delta?: number }) {
  const covered = n.allocated >= n.quantity;
  const state = covered ? 'green' : n.allocated > 0 ? 'amber' : 'red';
  const pct = (v: number) => `${Math.min(100, Math.round((v / n.quantity) * 100))}%`;
  return (
    <div className={`need ${state}${delta ? ' flash' : ''}`}>
      <ItemBadge code={n.itemCode} />
      <div className="need-main">
        <div className="need-top">
          <span className="need-name">{n.itemName}{n.priority === 'HIGH' && !covered && <span className="tag">Urgent</span>}</span>
          <span className="need-qty">
            {delta ? <span className="delta">+{fmt(delta)}</span> : null}
            <b><CountUp value={n.allocated} /></b> / {fmt(n.quantity)} {n.unit}
          </span>
        </div>
        <div className="meter"><div className="meter-way" style={{ width: pct(n.allocated) }} /><div className="meter-done" style={{ width: pct(n.delivered) }} /></div>
        <div className="need-sub">
          {covered ? <><IconCheck size={14} /> Covered</> : `${fmt(n.quantity - n.allocated)} ${n.unit} still needed`}
          {n.delivered > 0 && ` · ${fmt(n.delivered)} delivered`}
          {n.verifyMethod && <span className="ver"> · verified by {METHOD_TEXT[n.verifyMethod] ?? 'coordinator'}</span>}
        </div>
      </div>
    </div>
  );
}
