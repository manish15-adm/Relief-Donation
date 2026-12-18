import { useEffect, useRef, useState } from 'react';
import { api, type Camp, type Item, type Need, type Proposal, type Review, type User } from './api';
import { reducedMotion } from './anim';
import { DangerNote } from './Danger';
import { googleMapsUrl, isShortMapLink, parseLatLon, worstZoneAt, type LatLon } from './geo';
import { useZones } from './zones';
import {
  CATEGORIES, CategoryTabs, categoryOf, IconAlert, IconArrow, IconBook, IconBox, IconCamera, IconCheck, IconClock, IconEye, IconImage, IconInfo,
  IconMinus, IconPhone, IconPin, IconPlus, IconTruck, IconUsers, IconX, ItemBadge,
} from './Icons';
import { canLocate, useLivePosition } from './location';
import MapView from './MapView';
import { photoToBase64 } from './Offers';
import { Empty, Modal, Page, PhotoPick, Progress } from './Page';
import { loadPlaces, nearestPlace } from './places';

const PRIORITIES = [['HIGH', 'Urgent', 'Needed within a day'], ['MEDIUM', 'Soon', 'Needed this week'], ['LOW', 'Can wait', 'Stock is running low']];
const fmt = (n: number) => n.toLocaleString('en-IN');
const numOrNull = (s: string) => (s.trim() === '' ? null : Math.max(0, Number(s) || 0));

/**
 * A made-up proof photo for the demonstration: a drawn request slip. Each one is different, because the system
 * notices when the same photo is used for two requests.
 */
function sampleProof(lines: string[]): string {
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 480;
  const g = c.getContext('2d');
  if (!g) return '';
  g.fillStyle = '#F3EEDF'; g.fillRect(0, 0, 720, 480);
  g.fillStyle = '#1B2B4B'; g.fillRect(0, 0, 720, 78);
  g.fillStyle = '#FFFFFF'; g.font = 'bold 30px sans-serif'; g.fillText('RELIEF CAMP REQUEST SLIP', 28, 50);
  g.fillStyle = '#1B2B4B'; g.font = '26px sans-serif';
  lines.forEach((line, i) => g.fillText(line, 36, 136 + i * 46));
  g.strokeStyle = '#9AA4B8'; g.lineWidth = 2;
  for (let y = 150; y < 420; y += 46) { g.beginPath(); g.moveTo(30, y); g.lineTo(690, y); g.stroke(); }
  g.strokeStyle = '#B3261E'; g.lineWidth = 5; g.beginPath(); g.arc(590, 380, 58, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#B3261E'; g.font = 'bold 18px sans-serif'; g.fillText('SAMPLE', 554, 376); g.fillText('not real', 556, 398);
  g.fillStyle = '#55637D'; g.font = '16px sans-serif'; g.fillText(`Demonstration slip ${new Date().toISOString()}`, 36, 456);
  return c.toDataURL('image/jpeg', 0.86).split(',')[1];
}

/** One item of a request that is being put together. */
type NeedRow = { code: string; quantity: number; priority: string; stock: string };

/**
 * FR-001: an NGO volunteer posts what a camp needs. Several items can be posted in one go, each with its own
 * quantity and urgency, with one proof photo. Each item shows on the board only after a coordinator verified it.
 */
export function PostNeed({ user, demo }: { user: User; demo: boolean }) {
  const [camps, setCamps] = useState<Camp[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [campId, setCampId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [rows, setRows] = useState<NeedRow[]>([]);
  const [active, setActive] = useState('');
  const [category, setCategory] = useState('Ready to eat');
  const [peopleAffected, setPeopleAffected] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [mine, setMine] = useState<Need[]>([]);
  const [proof, setProof] = useState('');
  const [proofName, setProofName] = useState('');
  const [busy, setBusy] = useState(false);
  const mustProve = user.role === 'VOLUNTEER';

  const loadLists = () => { api<Need[]>('/needs/mine').then(setMine).catch(() => undefined); };
  const pending = mine.filter((n) => n.status === 'PENDING');
  const rejected = mine.filter((n) => n.status === 'REJECTED').slice(0, 4);
  const published = mine.filter((n) => n.status === 'VERIFIED').slice(0, 5);
  const loadCamps = () => api<Camp[]>('/camps').then(setCamps).catch((e) => setError(e.message));
  useEffect(() => {
    loadCamps();
    api<Item[]>('/items').then((all) => setItems(all.filter((i) => i.accepted))).catch((e) => setError(e.message));
    loadLists();
  }, []);

  const itemOf = (code: string) => items.find((i) => i.code === code);
  const camp = camps.find((c) => c.id === campId);
  const ready = !!camp && rows.length > 0 && rows.every((r) => r.quantity > 0) && (!mustProve || !!proof) && !busy;
  // Tapping an item adds it to the request. Tapping it again only brings its quantity back into view.
  const pickItem = (code: string) => {
    setRows((now) => (now.some((r) => r.code === code) ? now
      : [...now, { code, quantity: 0, priority: now.length ? now[now.length - 1].priority : 'HIGH', stock: '' }]));
    setActive(code);
  };
  const setRow = (code: string, patch: Partial<NeedRow>) => { setRows((now) => now.map((r) => (r.code === code ? { ...r, ...patch } : r))); setActive(code); };
  const dropRow = (code: string) => setRows((now) => now.filter((r) => r.code !== code));
  const current = rows.some((r) => r.code === active) ? active : rows[rows.length - 1]?.code;

  const pickProof = async (file: File | null) => {
    setError('');
    if (!file) { setProof(''); setProofName(''); return; }
    try {
      setProof(await photoToBase64(file));
      setProofName(file.name);
    } catch (err) {
      setProof('');
      setProofName('');
      setError((err as Error).message);
    }
  };
  const useSample = () => {
    setProof(sampleProof([
      `Camp: ${camp?.name ?? 'to be chosen'}`,
      ...rows.slice(0, 3).map((r) => `${itemOf(r.code)?.name ?? r.code}: ${r.quantity || '-'} ${itemOf(r.code)?.unit ?? ''}`),
      ...(rows.length > 3 ? [`and ${rows.length - 3} more`] : rows.length === 0 ? ['Item: to be chosen'] : []),
      `People: ${peopleAffected || camp?.people || '-'}`, 'Signed: camp in-charge',
    ].slice(0, 6)));
    setProofName('Sample request slip (demonstration)');
    setError('');
  };

  const submit = async () => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const made = await api<Need[]>('/needs/batch', {
        method: 'POST',
        body: {
          campId, proofBase64: proof || null, peopleAffected: numOrNull(peopleAffected), note,
          items: rows.map((r) => ({ itemCode: r.code, quantity: r.quantity, priority: r.priority, stockOnHand: numOrNull(r.stock) })),
        },
      });
      const list = made.map((n) => `${fmt(n.quantity)} ${n.unit} of ${n.itemName}`).join(', ');
      setMessage(made.length === 1
        ? `Request #${made[0].id} sent for verification: ${list} for ${made[0].campName}.`
        : `${made.length} requests sent for verification for ${made[0].campName}: ${list}.`);
      setRows([]);
      setNote('');
      setPeopleAffected('');
      setProof('');
      setProofName('');
      loadLists();
    } catch (err) {
      // A proof photo that was sent back stays here with the reason, so it can be replaced.
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const top = rows.some((r) => r.priority === 'HIGH') ? 'URGENT' : rows.some((r) => r.priority === 'MEDIUM') ? 'SOON' : rows.length ? 'CAN WAIT' : '';

  return (
    <Page title="What does your camp need?"
      sub="Choose every item the camp needs, give each a quantity and attach one proof photo. A relief coordinator checks it with the camp before donors see it.">
      <div className="builder">
        <div className="builder-steps">
          <Progress steps={[['Camp', !!camp], ['Items', rows.length > 0], ['Quantities', rows.length > 0 && rows.every((r) => r.quantity > 0)], ['Proof photo', !mustProve || !!proof]]} doneText="Ready to post" />
          <section className="step">
            <h2><span className="num">1</span> Which camp?</h2>
            {!adding && (
              <div className="tiles camps-tiles">
                {camps.map((c) => (
                  <button key={c.id} data-camp={c.id} className={campId === c.id ? 'tile on' : 'tile'} onClick={() => setCampId(c.id)}>
                    <b>{c.name.split(' - ')[0]}</b><span>{c.name.split(' - ')[1] ?? c.district}</span>
                    <span className="muted">{c.district}{c.state && c.state !== c.district ? `, ${c.state}` : ''}{c.people > 0 ? ` · ${fmt(c.people)} people` : ''}</span>
                    {c.status === 'PENDING' && <em className="tag soft">New · waiting for approval</em>}
                  </button>
                ))}
                <button className="tile add" data-camp="new" onClick={() => setAdding(true)}>
                  <IconPin size={22} /><b>Add a new location</b><span className="muted">Anywhere in India, picked on the map</span>
                </button>
              </div>
            )}
            {adding && (
              <NewCampForm camps={camps} onCancel={() => setAdding(false)}
                onCreated={(c) => { setAdding(false); loadCamps().then(() => setCampId(c.id)); }} />
            )}
          </section>

          <section className="step">
            <h2><span className="num">2</span> Which items? <span className="muted small">Tap every item the camp needs</span></h2>
            <CategoryTabs value={category} onChange={setCategory}
              counts={Object.fromEntries(CATEGORIES.map((c) => [c, rows.filter((r) => categoryOf(r.code) === c).length]))} />
            <div className="tiles item-tiles">
              {items.filter((i) => categoryOf(i.code) === category).map((i) => {
                const on = rows.some((r) => r.code === i.code);
                return (
                  <button key={i.code} data-item={i.code} aria-pressed={on} className={on ? 'tile item on' : 'tile item'} onClick={() => pickItem(i.code)}>
                    <ItemBadge code={i.code} size={34} /><span><b>{i.name}</b><span className="muted">in {i.unit}</span></span>
                    <span className="tile-tick" aria-hidden="true"><IconCheck size={14} /></span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="step">
            <h2><span className="num">3</span> How many, and how urgent?</h2>
            {rows.length === 0 && <p className="muted">Choose at least one item above. You can add as many as the camp needs.</p>}
            <div className="need-rows">
              {rows.map((r) => {
                const it = itemOf(r.code);
                return (
                  <div key={r.code} className={current === r.code ? 'need-row on' : 'need-row'} data-row={r.code}>
                    <div className="need-row-head">
                      <ItemBadge code={r.code} size={34} /><b>{it?.name ?? r.code}</b>
                      <button className="icon-btn" aria-label={`Remove ${it?.name ?? r.code}`} data-row-remove={r.code} onClick={() => dropRow(r.code)}><IconX /></button>
                    </div>
                    <div className="need-row-body">
                      <div>
                        <div className="stepper">
                          <button aria-label="Less" onClick={() => setRow(r.code, { quantity: Math.max(0, r.quantity - 10) })}><IconMinus /></button>
                          <input type="number" min={0} max={100000} value={r.quantity || ''} placeholder="0" aria-label={`Quantity of ${it?.name ?? r.code} in ${it?.unit ?? 'units'}`}
                            id={current === r.code ? 'need-qty' : undefined} data-qty={r.code} onFocus={() => setActive(r.code)}
                            onChange={(e) => setRow(r.code, { quantity: Math.max(0, Math.min(100000, Number(e.target.value) || 0)) })} />
                          <button aria-label="More" onClick={() => setRow(r.code, { quantity: r.quantity + 10 })}><IconPlus /></button>
                        </div>
                        <div className="quick">{[50, 100, 200, 500].map((n) => <button key={n} onClick={() => setRow(r.code, { quantity: n })}>{n}</button>)}<span className="muted small">{it?.unit}</span></div>
                      </div>
                      <div>
                        <div className="seg" role="group" aria-label={`Urgency of ${it?.name ?? r.code}`}>
                          {PRIORITIES.map(([v, label]) => <button key={v} data-prio={v} aria-pressed={r.priority === v} className={r.priority === v ? `on ${v.toLowerCase()}` : ''} onClick={() => setRow(r.code, { priority: v })}>{label}</button>)}
                        </div>
                        <label className="stock">Already in stock ({it?.unit}) <span className="muted small">optional</span>
                          <input type="number" min={0} value={r.stock} onChange={(e) => setRow(r.code, { stock: e.target.value })} placeholder="e.g. 0" />
                        </label>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="step">
            <h2><span className="num">4</span> Proof photo {!mustProve && <span className="muted small">(optional for coordinators)</span>}</h2>
            <p className="muted small">One clear photo for the whole request: the camp, the empty store, or the written request from the camp in-charge. A file that is not a real photo, or a blank one, is sent back.</p>
            <PhotoPick id="need-proof" preview={proof ? `data:image/jpeg;base64,${proof}` : ''} name={proofName} hint="Take the proof photo now, or choose one you already have"
              takeLabel="Take a photo" galleryLabel={proof ? 'Choose another photo' : 'Choose from gallery'} onFile={pickProof} />
            {demo && <button className="link" id="sample-proof" onClick={useSample}><IconImage size={16} /> Use a sample proof photo (demonstration)</button>}
          </section>

          <section className="step">
            <h2><span className="num">5</span> Help the coordinator verify it faster <span className="muted small">(optional)</span></h2>
            <div className="form-row">
              <label>People this is for<input type="number" min={0} value={peopleAffected} onChange={(e) => setPeopleAffected(e.target.value)} placeholder="e.g. 80" /></label>
              <label>Note for the coordinator<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. 40 infants arrived last night" /></label>
            </div>
          </section>
        </div>

        <aside className="builder-side">
          <div className="label-card" key={`${rows.length}-${campId}`}>
            <div className="label-top"><span>Relief request</span><span>{top}</span></div>
            <div className="label-body">
              {rows.length === 0 && <div className="label-item">Choose the items</div>}
              {rows.length === 1 && (
                <>
                  <div className="label-qty">{rows[0].quantity > 0 ? fmt(rows[0].quantity) : '–'}<small>{itemOf(rows[0].code)?.unit ?? 'units'}</small></div>
                  <div className="label-item"><ItemBadge code={rows[0].code} size={30} /> {itemOf(rows[0].code)?.name}</div>
                </>
              )}
              {rows.length > 1 && (
                <ul className="label-list">
                  {rows.map((r) => <li key={r.code}><b>{r.quantity > 0 ? fmt(r.quantity) : '–'}</b> {itemOf(r.code)?.unit} · {itemOf(r.code)?.name}{r.priority === 'HIGH' && <span className="tag">Urgent</span>}</li>)}
                </ul>
              )}
              <div className="label-to"><span>Deliver to</span><b>{camp?.name ?? 'Choose a camp'}</b>{camp && <span>{camp.address || camp.district}</span>}</div>
              <div className="label-proof" style={{ color: proof ? 'var(--ok-ink)' : 'var(--warn-ink)' }}>
                {proof ? <><IconCheck size={16} /> Proof photo attached</> : <><IconCamera size={16} /> {mustProve ? 'Proof photo still needed' : 'No proof photo'}</>}
              </div>
            </div>
          </div>
          {error && <div className="error">{error}</div>}
          {message && <div className="success">{message}</div>}
          <div className="go-bar"><button className="primary big" id="post-need" disabled={!ready} onClick={submit}>{busy ? 'Sending…' : rows.length > 1 ? `Post ${rows.length} needs` : 'Post need'}</button></div>

          <h3 className="side-title">Waiting for verification</h3>
          {pending.length === 0 && <Empty icon={<IconBox size={30} />} title="Nothing waiting" text="Requests you post appear here until a coordinator reviews them." />}
          {pending.map((n) => (
            <div key={n.id} className="mini">
              <ItemBadge code={n.itemCode} size={32} />
              <div><b>{fmt(n.quantity)} {n.unit} of {n.itemName}</b><span>{n.campName} · {n.createdAt}</span></div>
            </div>
          ))}
          {rejected.length > 0 && <h3 className="side-title">Sent back by the coordinator</h3>}
          {rejected.map((n) => (
            <div key={n.id} className="mini back">
              <ItemBadge code={n.itemCode} size={32} />
              <div><b>{fmt(n.quantity)} {n.unit} of {n.itemName}</b><span>{n.campName}</span><span className="why">Reason: {n.rejectReason}</span></div>
            </div>
          ))}
          {published.length > 0 && <h3 className="side-title">Published on the board</h3>}
          {published.map((n) => (
            <div key={n.id} className="mini done">
              <ItemBadge code={n.itemCode} size={32} />
              <div><b>{fmt(n.quantity)} {n.unit} of {n.itemName}</b><span>{n.campName} · {fmt(n.allocated)} matched, {fmt(n.delivered)} delivered</span></div>
            </div>
          ))}
        </aside>
      </div>
    </Page>
  );
}

/** Add a new camp location: click the map, paste a Google Maps link or coordinates, or use the current position. */
function NewCampForm({ camps, onCreated, onCancel }: { camps: Camp[]; onCreated: (c: Camp) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [district, setDistrict] = useState('');
  const [state, setState] = useState('');
  const [states, setStates] = useState<string[]>([]);
  const touched = useRef(false);
  const live = useLivePosition();
  const [address, setAddress] = useState('');
  const [people, setPeople] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [pick, setPick] = useState<LatLon | null>(null);
  const zones = useZones();
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const useLink = () => {
    const p = parseLatLon(link);
    if (p) { place(p); return; }
    setError(isShortMapLink(link)
      ? 'Short links cannot be read. In Google Maps, right-click the place, click the coordinates at the top of the menu to copy them, and paste them here.'
      : 'No location found in that text. Paste a Google Maps link, or coordinates like 23.0225, 72.5714.');
  };
  // The device's live position is used as the first pin, so a volunteer standing at the camp has nothing to pick.
  useEffect(() => {
    if (live.pos && !pick && !touched.current) setPick(live.pos);
  }, [live.pos?.lat, live.pos?.lon]); // eslint-disable-line
  const useGps = () => { touched.current = false; if (live.pos) setPick(live.pos); else live.retry(); };
  // The nearest town names the district and the state. Both can still be corrected.
  useEffect(() => {
    let alive = true;
    loadPlaces().then((places) => {
      if (!alive) return;
      setStates(places.states);
      if (!pick) return;
      const near = nearestPlace(places, pick.lat, pick.lon);
      setState(near.state);
      setDistrict((now) => now || near.name);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [pick?.lat, pick?.lon]); // eslint-disable-line
  const place = (p: LatLon) => { touched.current = true; setPick(p); setDistrict(''); setError(''); };
  const save = async () => {
    if (!pick) return;
    setBusy(true);
    setError('');
    try {
      onCreated(await api<Camp>('/camps', {
        method: 'POST',
        body: { name, district, state, address, lat: pick.lat, lon: pick.lon, people: Number(people) || 0, contactName, contactPhone },
      }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="newcamp">
      <div className="newcamp-map">
        <MapView points={camps.map((c) => ({ id: c.id, lat: c.lat, lon: c.lon, label: c.name.split(' - ')[0], state: c.status === 'PENDING' ? 'pending' : 'idle' }))}
          pick={pick} onPick={place} height={320} zones={zones} />
        <div className="pick-row">
          {pick
            ? <><IconPin size={16} /> Pinned at <b>{pick.lat.toFixed(5)}, {pick.lon.toFixed(5)}</b> · <a href={googleMapsUrl(pick)} target="_blank" rel="noreferrer">Check in Google Maps</a></>
            : <><IconPin size={16} /> Click the map to drop the pin. You can drag it to adjust.</>}
        </div>
        {(() => { const z = pick ? worstZoneAt(pick, zones) : null; return z ? <DangerNote zone={z} where="This location" /> : null; })()}
        <div className="link-row">
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Or paste a Google Maps link or coordinates" aria-label="Google Maps link or coordinates" id="camp-link" />
          <button onClick={useLink} disabled={!link.trim()}>Use</button>
        </div>
        {canLocate()
          ? <button className="link" onClick={useGps}><IconPin size={16} /> {live.status === 'asking' ? 'Finding your live location…' : 'Put the pin at my live location'}</button>
          : <p className="muted small"><IconInfo size={14} /> Your device's live position is used automatically on the secure (https) site. Here, click the map or paste a link.</p>}
      </div>
      <div className="newcamp-form">
        <label>Camp name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Camp F - Dholka Primary School" id="camp-name" /></label>
        <div className="form-row">
          <label>District or town<input value={district} onChange={(e) => setDistrict(e.target.value)} maxLength={60} id="camp-district" /></label>
          <label>State
            <select value={state} onChange={(e) => setState(e.target.value)} id="camp-state">
              <option value="">Choose</option>
              {states.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
        </div>
        <label>People staying<input type="number" min={0} value={people} onChange={(e) => setPeople(e.target.value)} id="camp-people" /></label>
        <label>Address or landmark<input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} id="camp-address" /></label>
        <div className="form-row">
          <label>Camp in-charge<input value={contactName} onChange={(e) => setContactName(e.target.value)} maxLength={80} id="camp-contact" /></label>
          <label>Phone<input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} maxLength={20} id="camp-phone" /></label>
        </div>
        <p className="muted small"><IconInfo size={14} /> The new location waits for a coordinator or an administrator to approve it. You can post its needs straight away.</p>
        {error && <div className="error">{error}</div>}
        <div className="row gap">
          <button className="primary" disabled={busy || !pick || name.trim().length < 3} onClick={save}>{busy ? 'Saving…' : 'Save location'}</button>
          <button onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

const METHODS: [string, string, React.ReactNode][] = [
  ['PHONE_CALL', 'Phone call', <IconPhone key="p" size={20} />], ['SITE_VISIT', 'Site visit', <IconEye key="e" size={20} />],
  ['PHOTO_EVIDENCE', 'Photo evidence', <IconImage key="i" size={20} />], ['CAMP_RECORDS', 'Camp records', <IconBook key="b" size={20} />],
];

/** Relief Coordinator's desk: needs to verify (urgent first) and near-match offers to approve. */
export function VerifyNeeds() {
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [places, setPlaces] = useState<Camp[] | null>(null);
  const [tab, setTab] = useState<'needs' | 'near' | 'places'>('needs');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = () => {
    api<Review[]>('/needs/reviews').then(setReviews).catch((e) => setError(e.message));
    api<Proposal[]>('/offers/proposals').then(setProposals).catch((e) => setError(e.message));
    api<Camp[]>('/camps/pending').then(setPlaces).catch((e) => setError(e.message));
  };
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, []);
  const urgent = (reviews ?? []).filter((r) => r.need.priority === 'HIGH').length;

  return (
    <Page visualTab={tab} title="Verify"
      sub="Check each request with the camp, correct it if needed, then publish it to donors. Near matches and new camp locations wait for your decision too."
      aside={(
        <div className="band-stats">
          <div className="band-stat"><b>{reviews?.length ?? 0}</b><span>needs waiting{urgent > 0 ? `, ${urgent} urgent` : ''}</span></div>
          <div className="band-stat"><b>{proposals?.length ?? 0}</b><span>near matches waiting</span></div>
          <div className="band-stat"><b>{places?.length ?? 0}</b><span>new locations waiting</span></div>
        </div>
      )}>
      <div className="tabs-inline" role="tablist">
        <button role="tab" aria-selected={tab === 'needs'} data-tab="needs" onClick={() => setTab('needs')}>Needs ({reviews?.length ?? 0})</button>
        <button role="tab" aria-selected={tab === 'near'} data-tab="near" onClick={() => setTab('near')}>Near matches ({proposals?.length ?? 0})</button>
        <button role="tab" aria-selected={tab === 'places'} data-tab="places" onClick={() => setTab('places')}>New locations ({places?.length ?? 0})</button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="success" role="status">{message}</div>}
      {tab === 'needs' && (
        <>
          {reviews && reviews.length === 0 && <Empty icon={<IconCheck size={34} />} title="All caught up" text="No requests are waiting for verification." />}
          <div className="reviews">
            {(reviews ?? []).map((r) => <ReviewCard key={r.need.id} review={r} onDone={(m) => { setMessage(m); load(); }} />)}
          </div>
        </>
      )}
      {tab === 'near' && (
        <>
          {proposals && proposals.length === 0 && <Empty icon={<IconCheck size={34} />} title="No near matches waiting" text="When a donor offers something close to what a camp asked for, it appears here for your decision." />}
          <div className="reviews">
            {(proposals ?? []).map((p) => <ProposalCard key={p.id} p={p} onDone={(m) => { setMessage(m); load(); }} />)}
          </div>
        </>
      )}
      {tab === 'places' && (
        <>
          {places && places.length === 0 && <Empty icon={<IconCheck size={34} />} title="No new locations waiting" text="When a volunteer adds a camp location, it appears here for your approval." />}
          <div className="reviews">
            {(places ?? []).map((c) => <LocationCard key={c.id} camp={c} onDone={(m) => { setMessage(m); load(); }} />)}
          </div>
        </>
      )}
    </Page>
  );
}

/** A camp location added by a volunteer. A coordinator or an administrator approves it or rejects it with a reason. */
function LocationCard({ camp, onDone }: { camp: Camp; onDone: (message: string) => void }) {
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const zones = useZones();
  const zone = worstZoneAt(camp, zones);
  const decide = async (approve: boolean) => {
    setBusy(true);
    setError('');
    try {
      await api(`/camps/${camp.id}/decision`, { method: 'POST', body: { approve, reason } });
      onDone(approve ? `${camp.name} is approved. Donors can now be sent there.` : `${camp.name} was rejected and the volunteer was told why.`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <article className="review open" data-location={camp.id}>
      <div className="review-head">
        <span className="badge cat-shelter" style={{ width: 46, height: 46 }}><IconPin size={22} /></span>
        <div className="review-what">
          <div className="review-qty"><span>{camp.name}</span></div>
          <div className="muted small">{[camp.district, camp.state].filter(Boolean).join(', ')} · added by {camp.addedByName ?? 'a volunteer'}{camp.addedAt ? `, ${camp.addedAt}` : ''}</div>
        </div>
        <div className="review-flags"><span className="tag purple">New location</span></div>
      </div>
      <div className="review-body">
        <div className="review-col">
          <h4>What the volunteer entered</h4>
          <dl className="facts">
            <div><dt>Address</dt><dd>{camp.address || 'Not given'}</dd></div>
            <div><dt>People staying</dt><dd>{camp.people > 0 ? fmt(camp.people) : 'Not recorded'}</dd></div>
            <div><dt>Camp in-charge</dt><dd>{camp.contactName || 'Not recorded'}{camp.contactPhone ? ` · ${camp.contactPhone}` : ''}</dd></div>
            <div><dt>Position</dt><dd>{camp.lat.toFixed(5)}, {camp.lon.toFixed(5)}</dd></div>
          </dl>
          {zone && <DangerNote zone={zone} where="This location" />}
          {error && <div className="error" role="alert">{error}</div>}
          {!rejecting ? (
            <div className="review-actions">
              <button className="primary" data-approve-location={camp.id} disabled={busy} onClick={() => decide(true)}><IconCheck size={16} /> Approve this location</button>
              <button disabled={busy} data-reject-location={camp.id} onClick={() => setRejecting(true)}><IconX size={16} /> Reject</button>
            </div>
          ) : (
            <div className="reject-box">
              <label>Why is this location not right? The volunteer sees this.<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. The pin is not at the school" autoFocus /></label>
              <div className="review-actions">
                <button className="danger" disabled={busy || reason.trim().length < 5} onClick={() => decide(false)}>Reject and tell the volunteer</button>
                <button onClick={() => setRejecting(false)}>Cancel</button>
              </div>
            </div>
          )}
          <p className="muted small"><IconInfo size={14} /> Rejecting also sends back the requests that were posted for this location.</p>
        </div>
        <div className="review-col">
          <h4>Where it is</h4>
          <MapView points={[{ id: camp.id, lat: camp.lat, lon: camp.lon, label: camp.name.split(' - ')[0], sub: camp.district, state: 'pending' }]} height={260} zones={zones} />
          <div className="contact"><span><IconPin size={15} /> Check the pin against the address</span>
            <a href={googleMapsUrl({ lat: camp.lat, lon: camp.lon })} target="_blank" rel="noreferrer">Open in Google Maps</a></div>
        </div>
      </div>
    </article>
  );
}

/** A near match: the donor offers something close to what the camp asked for. The coordinator decides. */
function ProposalCard({ p, onDone }: { p: Proposal; onDone: (message: string) => void }) {
  const [note, setNote] = useState('');
  const [declining, setDeclining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const decide = async (approve: boolean) => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ message: string }>(`/offers/proposals/${p.id}/decide`, { method: 'POST', body: { approve, note } });
      onDone(r.message);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <article className={p.priority === 'HIGH' ? 'review high' : 'review'} data-proposal={p.id}>
      <div className="row spread gap">
        <div><b>Near match from {p.donorName}</b><div className="muted small">{p.donorArea ?? ''} · offered {p.createdAt}{p.deliveryMode === 'PICKUP' && <> · <IconTruck size={13} /> wants pickup</>}</div></div>
        <div className="review-flags">
          {p.priority === 'HIGH' && <span className="tag">Urgent need</span>}
          <span className="flag warn"><IconAlert size={15} /> Needs your decision</span>
        </div>
      </div>
      <div className="swap">
        <div><span>The donor offers</span><b>{fmt(p.quantity)} {p.unit} of {p.offeredItemName}</b>{p.rawText && <span>“{p.rawText}”</span>}</div>
        <IconArrow size={26} />
        <div><span>{p.campName}, {p.district} asked for</span><b>{p.neededItemName}</b><span>{fmt(p.needRemaining)} {p.unit} still open{p.distanceKm != null ? ` · ${p.distanceKm.toFixed(0)} km from the donor` : ''}</span></div>
      </div>
      {p.guidance && <p className="notice"><IconInfo size={18} /> {p.guidance}</p>}
      {p.quantity > p.needRemaining && <p className="muted small">Only {fmt(p.needRemaining)} {p.unit} are still open, so approving takes that many.</p>}
      {error && <div className="error" role="alert">{error}</div>}
      {!declining ? (
        <div className="review-actions">
          <button className="primary" data-approve={p.id} disabled={busy} onClick={() => decide(true)}><IconCheck size={16} /> Approve: the camp can use this</button>
          <button disabled={busy} onClick={() => setDeclining(true)}><IconX size={16} /> Decline</button>
        </div>
      ) : (
        <div className="reject-box">
          <label>Why can the camp not use it? The donor sees this.<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. The camp needs children's sizes only" autoFocus /></label>
          <div className="review-actions">
            <button className="danger" disabled={busy || note.trim().length < 5} onClick={() => decide(false)}>Decline and tell the donor</button>
            <button onClick={() => setDeclining(false)}>Cancel</button>
          </div>
        </div>
      )}
    </article>
  );
}

function ReviewCard({ review, onDone }: { review: Review; onDone: (message: string) => void }) {
  const n = review.need;
  const newCamp = n.campStatus === 'PENDING';
  const [open, setOpen] = useState(false);
  const [method, setMethod] = useState('');
  const [contacted, setContacted] = useState(false);
  const [stockChecked, setStockChecked] = useState(false);
  const [quantityConfirmed, setQuantityConfirmed] = useState(false);
  const [locationConfirmed, setLocationConfirmed] = useState(false);
  const [proofChecked, setProofChecked] = useState(false);
  const [proof, setProof] = useState<{ mime: string; dataBase64: string } | null>(null);
  const [showProof, setShowProof] = useState(false);
  const [qty, setQty] = useState(n.quantity);
  const [priority, setPriority] = useState(n.priority);
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [stamp, setStamp] = useState<'VERIFIED' | 'SENT BACK' | null>(null);

  const warnings = review.checks.filter((c) => c.level === 'warn').length;
  const listDone = contacted && stockChecked && quantityConfirmed && (!newCamp || locationConfirmed) && (!n.hasProof || proofChecked);
  const ready = !!method && listDone && qty > 0;
  const openProof = async () => {
    setShowProof(true);
    if (proof) return;
    try { setProof(await api<{ mime: string; dataBase64: string }>(`/needs/${n.id}/proof`)); } catch (err) { setError((err as Error).message); }
  };
  const missing = [!method && 'how you verified', !listDone && 'the checklist']
    .filter(Boolean).join(' and ');

  const send = async (approve: boolean) => {
    setError('');
    try {
      await api(`/needs/${n.id}/verify`, {
        method: 'POST',
        body: approve
          ? { approve: true, method, note, quantity: qty, priority, contactedCamp: contacted, stockChecked, quantityConfirmed, locationConfirmed, proofChecked }
          : { approve: false, reason },
      });
      setStamp(approve ? 'VERIFIED' : 'SENT BACK');
      const msg = approve
        ? `Request #${n.id} verified and published: ${fmt(qty)} ${n.unit} of ${n.itemName} for ${n.campName}.`
        : `Request #${n.id} sent back to the volunteer.`;
      window.setTimeout(() => onDone(msg), reducedMotion() ? 0 : 1300);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <article className={`review${n.priority === 'HIGH' ? ' high' : ''}${open ? ' open' : ''}${stamp ? ' stamped' : ''}`} data-need={n.id}>
      {stamp && <div className={`stamp ${stamp === 'VERIFIED' ? 'ok' : 'no'}`}>{stamp}</div>}
      <div className="review-head">
        <ItemBadge code={n.itemCode} size={46} />
        <div className="review-what">
          <div className="review-qty">{fmt(n.quantity)} <small>{n.unit}</small> <span>{n.itemName}</span></div>
          <div className="muted small">{n.campName} · posted by {n.postedBy}, {n.createdAt} · <IconClock size={13} /> waiting {n.waitingMinutes < 60 ? `${n.waitingMinutes} min` : `${Math.floor(n.waitingMinutes / 60)} h ${n.waitingMinutes % 60} min`}</div>
        </div>
        <div className="review-flags">
          {n.priority === 'HIGH' && <span className="tag">Urgent</span>}
          {newCamp && <span className="tag purple">New location</span>}
          {warnings > 0
            ? <span className="flag warn"><IconAlert size={15} /> {warnings} to check</span>
            : <span className="flag ok"><IconCheck size={15} /> Checks clear</span>}
        </div>
        <button className={open ? '' : 'primary'} onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Review'}</button>
      </div>

      {open && (
        <div className="review-body">
          <div className="review-col">
            <h4>What was asked</h4>
            <dl className="facts">
              <div><dt>Camp</dt><dd>{n.campName}<br /><span className="muted small">{n.campAddress}</span></dd></div>
              <div><dt>People staying</dt><dd>{n.campPeople > 0 ? fmt(n.campPeople) : 'Not recorded'}</dd></div>
              <div><dt>Request is for</dt><dd>{n.peopleAffected !== null ? `${fmt(n.peopleAffected)} people` : 'Not stated'}</dd></div>
              <div><dt>Already in stock</dt><dd>{n.stockOnHand !== null ? `${fmt(n.stockOnHand)} ${n.unit}` : 'Not stated'}</dd></div>
              {n.note && <div><dt>Volunteer's note</dt><dd>“{n.note}”</dd></div>}
            </dl>

            <h4>Proof from the volunteer</h4>
            {n.hasProof
              ? <button data-proof={n.id} onClick={openProof}><IconImage size={18} /> Open the proof photo</button>
              : <p className="muted small">No proof photo was attached.</p>}
            {showProof && (
              <Modal title={`Proof for request #${n.id}`} wide onClose={() => setShowProof(false)}>
                {proof ? <img className="proof-img" src={`data:${proof.mime};base64,${proof.dataBase64}`} alt={`Proof photo for ${n.quantity} ${n.unit} of ${n.itemName} at ${n.campName}`} /> : <p className="muted">Loading the photo…</p>}
                <p className="muted small">Posted by {n.postedBy}, {n.createdAt}. Compare it with the request: {fmt(n.quantity)} {n.unit} of {n.itemName} for {n.campName}.</p>
              </Modal>
            )}

            <h4>Automatic checks</h4>
            <ul className="checks">
              {review.checks.map((c, i) => (
                <li key={i} className={c.level}>
                  {c.level === 'ok' ? <IconCheck size={16} /> : c.level === 'warn' ? <IconAlert size={16} /> : <IconInfo size={16} />}
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>

            <h4>Where it is</h4>
            <MapView points={[{ id: n.campId, lat: n.campLat, lon: n.campLon, label: n.campName.split(' - ')[0], sub: n.district, state: newCamp ? 'pending' : 'idle' }]} height={220} />
            <div className="contact">
              <span><IconPhone size={15} /> {n.campContactName || 'Camp in-charge not recorded'}{n.campContactPhone ? ` · ${n.campContactPhone}` : ''}</span>
              <a href={googleMapsUrl({ lat: n.campLat, lon: n.campLon })} target="_blank" rel="noreferrer">Open in Google Maps</a>
            </div>
          </div>

          <div className="review-col">
            <h4>How did you verify it?</h4>
            <div className="methods">
              {METHODS.map(([v, label, icon]) => (
                <button key={v} data-method={v} className={method === v ? 'method on' : 'method'} onClick={() => setMethod(v)}>{icon}{label}</button>
              ))}
            </div>

            <h4>Checklist</h4>
            <label className="check"><input type="checkbox" checked={contacted} onChange={(e) => setContacted(e.target.checked)} /> I confirmed the request with the camp in-charge</label>
            <label className="check"><input type="checkbox" checked={stockChecked} onChange={(e) => setStockChecked(e.target.checked)} /> I checked what the camp already has in stock</label>
            <label className="check"><input type="checkbox" checked={quantityConfirmed} onChange={(e) => setQuantityConfirmed(e.target.checked)} /> The quantity below is what the camp really needs</label>
            {newCamp && <label className="check"><input type="checkbox" checked={locationConfirmed} onChange={(e) => setLocationConfirmed(e.target.checked)} /> The pin on the map is the right place for this new camp</label>}
            {n.hasProof && <label className="check"><input type="checkbox" data-check="proof" checked={proofChecked} onChange={(e) => setProofChecked(e.target.checked)} /> I opened the proof photo and it supports this request</label>}

            <h4>Quantity to publish <span className="muted small">(requested {fmt(n.quantity)} {n.unit})</span></h4>
            <div className="stepper small">
              <button aria-label="Less" onClick={() => setQty((q) => Math.max(1, q - 10))}><IconMinus /></button>
              <input type="number" min={1} max={100000} value={qty || ''} aria-label="Quantity to publish"
                onChange={(e) => setQty(Math.max(0, Math.min(100000, Number(e.target.value) || 0)))} />
              <button aria-label="More" onClick={() => setQty((q) => q + 10)}><IconPlus /></button>
            </div>
            {qty !== n.quantity && qty > 0 && <p className="muted small">You are correcting the quantity from {fmt(n.quantity)} to {fmt(qty)}. This is recorded in the audit trail.</p>}

            <h4>Priority</h4>
            <div className="seg">
              {PRIORITIES.map(([v, label]) => <button key={v} className={priority === v ? `on ${v.toLowerCase()}` : ''} onClick={() => setPriority(v)}>{label}</button>)}
            </div>

            <label>Verification note (optional)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="e.g. Spoke to the in-charge at 1:10 pm" /></label>

            {error && <div className="error">{error}</div>}
            {!rejecting ? (
              <div className="review-actions">
                <button className="primary" disabled={!ready || !!stamp} onClick={() => send(true)}><IconCheck size={16} /> Verify and publish</button>
                <button disabled={!!stamp} onClick={() => setRejecting(true)}><IconX size={16} /> Send back</button>
              </div>
            ) : (
              <div className="reject-box">
                <label>Why are you sending it back?<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Camp says this was already delivered" autoFocus /></label>
                <div className="review-actions">
                  <button className="danger" disabled={reason.trim().length < 5 || !!stamp} onClick={() => send(false)}>Send back to volunteer</button>
                  <button onClick={() => setRejecting(false)}>Cancel</button>
                </div>
              </div>
            )}
            {!ready && !rejecting && <p className="muted small"><IconUsers size={14} /> To publish, record {missing || 'a quantity'}.</p>}
          </div>
        </div>
      )}
    </article>
  );
}
