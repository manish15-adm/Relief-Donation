import { TrackingPanel } from './Tracking';
import { Link } from './router';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import {
  api, getConfig, type Allocation, type Analysis, type Item, type Offer, type OfferLine, type OpenNeed, type Standby, type User, type Zone,
} from './api';
import { CountUp } from './anim';
import { t } from './i18n';
import { DeliveryChoice, deliveryBody, deliveryReady, newDelivery } from './Delivery';
import {
  CATEGORIES, CategoryTabs, categoryOf, IconCamera, IconCheck, IconClock, IconHeart, IconInfo, IconList, IconMic, IconMinus, IconPhone, IconPin, IconPlus,
  IconTruck, IconType, IconUser, IconX, ItemBadge,
} from './Icons';
import { useWhere, WhereBox } from './location';
import { StandbyCard } from './Standby';
import { DangerNote, DangerTag } from './Danger';
import { worstZoneAt } from './geo';
import MapView, { type MapPoint } from './MapView';
import { useZones } from './zones';
import { Empty, Modal, Page, PhotoPick, Progress } from './Page';
import './donor-dashboard.css';
import type { StrKey } from './strings';

type Mode = 'TEXT' | 'VOICE' | 'PHOTO' | 'LIST';
/** One item the donor is about to offer, with the quantity they can still correct. */
type BasketLine = { itemCode: string; itemName: string; unit: string; quantity: number; accepted: boolean; estimated: boolean };
/** Used for distances until the person's place is known: roughly the middle of India. */
const MIDDLE_OF_INDIA = { lat: 22.6, lon: 79.0 };
type PreviewMatch={needId:number;camp:string;address:string;priority:string;item:string;neededItem:string;unit:string;quantity:number;distanceKm:number;near:boolean};
type PreviewOffer={token:string;expiresInSeconds:number;items:{itemName:string;unit:string;quantity:number;quantityEstimated:boolean}[];matches:PreviewMatch[];leftovers:{itemName:string;unit:string;quantity:number;disposition:string}[];deliveryMode:'SELF'|'PICKUP';pickupAddress?:string;pickupDate?:string;pickupWindow?:string};

const fmt = (n: number) => n.toLocaleString('en-IN');

const LANGS = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'हिन्दी (Hindi)' },
  { code: 'gu-IN', label: 'ગુજરાતી (Gujarati)' },
];
const EXAMPLES = ['old clothes and some biscuits', 'मेरे पास 50 कंबल हैं', 'મારી પાસે 25 ધાબળા છે', '30 warm clothes'];

// Browser speech recognition (Chrome / Edge). Not part of the standard TypeScript types.
type Recognition = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void;
};
function speechRecognition(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
// Dictation offered by the Claude preview window (the browser microphone is blocked there).
type Dictation = {
  start: () => Promise<void>; stop: () => Promise<void>;
  onFinal: (cb: (e: { text: string }) => void) => void;
  onState: (cb: (e: { state: string }) => void) => void;
};
const VOICE_HELP = 'The microphone is blocked on this page (browsers allow it only on secure https addresses). '
  + 'Tip: click in the box below and press the Windows key + H to dictate, or use the microphone key on your phone keyboard.';

/** Shrinks a photo to at most 1280 px and returns base64 JPEG (without the data: prefix). */
export function photoToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error('This file is not a photo. Please choose a JPG, PNG or WebP picture.')); return; }
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error('This file could not be opened as a photo. Please choose another one.'));
    img.src = URL.createObjectURL(file);
  });
}

/**
 * The items of an offer with their quantities. Each row can be corrected or removed, and says whether camps
 * need that item now. Used when the donor picks items from the list and when a photo was read.
 */
function BasketEditor({ lines, open, onChange }: { lines: BasketLine[]; open: OpenNeed[]; onChange: (l: BasketLine[]) => void }) {
  const set = (code: string, quantity: number) => onChange(lines.map((l) => (l.itemCode === code ? { ...l, quantity: Math.max(1, Math.min(100000, quantity)), estimated: false } : l)));
  if (lines.length === 0) return <p className="muted small basket-empty">{t('d.basketEmpty')}</p>;
  return (
    <ul className="basket" aria-label={t('d.yourItems')}>
      {lines.map((l) => {
        const wanted = open.filter((n) => n.itemCode === l.itemCode);
        const needed = wanted.reduce((sum, n) => sum + n.remaining, 0);
        const camps = new Set(wanted.map((n) => n.campId)).size;
        return (
          <li key={l.itemCode} className={l.accepted ? 'basket-row' : 'basket-row no'} data-basket={l.itemCode}>
            <ItemBadge code={l.itemCode} size={36} />
            <div className="basket-what">
              <b>{l.itemName}</b>
              {!l.accepted
                ? <span className="status redirected">{t('d.notAccepted')}</span>
                : needed > 0
                  ? <span className="basket-need ok">{t(camps === 1 ? 'd.neededNow1' : 'd.neededNow', { n: fmt(needed), unit: l.unit, camps })}</span>
                  : <span className="basket-need">{t('d.notNeededNow')}</span>}
            </div>
            <button type="button" className="icon-btn" aria-label={`${t('d.remove')}: ${l.itemName}`} data-basket-remove={l.itemCode} onClick={() => onChange(lines.filter((x) => x.itemCode !== l.itemCode))}><IconX /></button>
            {l.accepted && (
              <div className="basket-qty">
                <div className="stepper small">
                  <button type="button" aria-label="Less" onClick={() => set(l.itemCode, l.quantity - (l.quantity > 20 ? 10 : 1))}><IconMinus /></button>
                  <input type="number" min={1} max={100000} value={l.quantity || ''} aria-label={`${l.itemName} (${l.unit})`} data-basket-qty={l.itemCode}
                    onChange={(e) => set(l.itemCode, Number(e.target.value) || 1)} />
                  <button type="button" aria-label="More" onClick={() => set(l.itemCode, l.quantity + (l.quantity >= 20 ? 10 : 1))}><IconPlus /></button>
                </div>
                <span className="basket-unit">{l.unit}{l.estimated ? ` (${t('o.estimated')})` : ''}</span>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Item tiles by category. Tapping an item adds it to the offer; tapping it again takes it out. */
function ItemChooser({ items, chosen, onToggle }: { items: Item[]; chosen: string[]; onToggle: (i: Item) => void }) {
  const [category, setCategory] = useState('Ready to eat');
  return (
    <>
      <CategoryTabs value={category} onChange={setCategory}
        counts={Object.fromEntries(CATEGORIES.map((c) => [c, chosen.filter((code) => categoryOf(code) === c).length]))} />
      <div className="tiles item-tiles">
        {items.filter((i) => i.accepted && categoryOf(i.code) === category).map((i) => (
          <button type="button" key={i.code} data-pick={i.code} aria-pressed={chosen.includes(i.code)} className={chosen.includes(i.code) ? 'tile item on' : 'tile item'} onClick={() => onToggle(i)}>
            <ItemBadge code={i.code} size={34} /><span><b>{i.name}</b><span className="muted">{i.unit}</span></span>
            <span className="tile-tick" aria-hidden="true"><IconCheck size={14} /></span>
          </button>
        ))}
      </div>
    </>
  );
}

/**
 * How far the chosen items go: each item's quantity divided by the planning guide per person (the same guide the
 * verification check uses). The item that reaches the most people is the headline. It is a rough guide, and says so.
 */
function Reach({ lines, items }: { lines: BasketLine[]; items: Item[] }) {
  const reach = lines.filter((l) => l.accepted && l.quantity > 0).map((l) => {
    const guide = items.find((i) => i.code === l.itemCode)?.guidePerPerson ?? 0;
    return { name: l.itemName, people: guide > 0 ? Math.floor(l.quantity / guide) : 0 };
  }).filter((r) => r.people > 0).sort((a, b) => b.people - a.people);
  if (reach.length === 0) return null;
  const top = reach[0];
  const figures = Math.max(1, Math.min(12, Math.ceil(Math.log2(top.people + 1))));
  return (
    <div className="reach" id="reach" aria-live="polite">
      <div className="reach-people" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <span key={i} className={i < figures ? 'on' : ''}><IconUser size={18} /></span>)}</div>
      <p><b><CountUp value={top.people} /></b> {t('g.reach', { item: top.name.toLowerCase() })}<span className="muted small"> {t('g.reachNote')}</span></p>
    </div>
  );
}

/**
 * FR-002 to FR-004: offer by text, voice or photo, pick several items from the list, or give to a chosen camp.
 * A photo is read first and shown to the donor, who corrects and confirms it before anything is saved.
 * The donor gets a camp and time or a pickup; what no camp needs now goes on their standby list.
 */
export function MakeOffer({ user, initialText = '' }: { user: User; initialText?: string }) {
  const [mode, setMode] = useState<Mode>('TEXT');
  const [lang, setLang] = useState('hi-IN');
  const [text, setText] = useState(initialText);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoData, setPhotoData] = useState('');
  const [corporate, setCorporate] = useState(user.isCorporate);
  const [delivery, setDelivery] = useState(() => newDelivery(user.address ?? '', user.phone ?? ''));
  const [pickupOn, setPickupOn] = useState(true);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Offer | null>(null);
  const [preview,setPreview]=useState<PreviewOffer|null>(null);
  const [open, setOpen] = useState<OpenNeed[]>([]);
  const [target, setTarget] = useState<OpenNeed | null>(null);
  const [campFilter, setCampFilter] = useState<number | null>(null);
  const [qty, setQty] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [review, setReview] = useState<Analysis | null>(null);
  const [adding, setAdding] = useState(false);
  const zones = useZones();
  const { where, status, choose: chooseWhere, useLive } = useWhere(user);
  const recRef = useRef<Recognition | null>(null);
  const dictRef = useRef<Dictation | null>(null);

  const location = where ?? MIDDLE_OF_INDIA;
  const loadOpen = () => api<OpenNeed[]>(`/needs/open?lat=${location.lat}&lon=${location.lon}`).then(setOpen).catch(() => undefined);
  useEffect(() => { loadOpen(); }, [location.lat, location.lon]); // eslint-disable-line
  useEffect(() => { getConfig().then((c) => setPickupOn(c.features?.pickup !== false)); }, []);
  useEffect(() => {
    if ((mode === 'LIST' || review) && items.length === 0) api<Item[]>('/items').then(setItems).catch((e) => setError(e.message));
  }, [mode, review]); // eslint-disable-line
  useEffect(() => {
    if (!photo) { setPhotoUrl(''); return undefined; }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    const use = (window as unknown as { claude?: { use?: (n: string) => Promise<Dictation | null> } }).claude?.use;
    use?.('dictation').then((d) => {
      if (!d) return;
      d.onFinal(({ text: said }) => setText((now) => (now ? `${now} ${said}` : said)));
      d.onState(({ state }) => setListening(state === 'listening'));
      dictRef.current = d;
    }).catch(() => undefined);
  }, []);

  const startVoice = () => {
    setError('');
    if (dictRef.current) {
      dictRef.current.start().catch(() => { setListening(false); setError(VOICE_HELP); });
      return;
    }
    const Rec = speechRecognition();
    if (!Rec || !window.isSecureContext) { setError(VOICE_HELP); return; }
    const rec = new Rec();
    rec.lang = lang;
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (e) => {
      const said = Array.from(e.results).map((r) => r[0].transcript).join(' ');
      setText((now) => (now ? `${now} ${said}` : said));
    };
    rec.onerror = (e) => setError(e.error === 'no-speech' ? 'We did not hear anything. Please try again.' : VOICE_HELP);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); setError(VOICE_HELP); }
  };
  const stopVoice = () => { if (dictRef.current) dictRef.current.stop().catch(() => undefined); else recRef.current?.stop(); };

  const switchMode = (m: Mode) => { setMode(m); setError(''); setReview(null); setBasket([]); setAdding(false); };
  const startAgain = () => { setReview(null); setBasket([]); setAdding(false); setError(''); };
  const toggleItem = (i: Item) => setBasket((now) => (now.some((l) => l.itemCode === i.code)
    ? now.filter((l) => l.itemCode !== i.code)
    : [...now, { itemCode: i.code, itemName: i.name, unit: i.unit, quantity: 10, accepted: i.accepted, estimated: false }]));

  const choose = (n: OpenNeed) => {
    setTarget(n);
    setQty('');
    setResult(null);
    setError('');
    document.getElementById('donate-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const submit = async () => {
    if (!where) { setError(t('d.needWhere')); return; }
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const body: Record<string, unknown> = {
        channel: mode, text, lat: where.lat, lon: where.lon, areaName: where.name || t('l.here'), corporate, ...deliveryBody(delivery),
      };
      const chosen = basket.map(({ itemCode, quantity }) => ({ itemCode, quantity }));
      if (target) {
        // The item is known from the chosen need, so nothing has to be read from words.
        body.channel = 'LIST';
        body.text = '';
        body.lines = [{ itemCode: target.itemCode, quantity: Number(qty) }];
        body.targetNeedId = target.id;
      } else if (mode === 'PHOTO' && !review) {
        // Step 1: the photo is read and shown to the donor. Nothing is saved yet.
        if (!photo) throw new Error(t('d.choosePhoto'));
        const image = await photoToBase64(photo);
        const seen = await api<Analysis>('/offers/analyse', { method: 'POST', body: { channel: 'PHOTO', text, imageBase64: image, mimeType: 'image/jpeg' } });
        setPhotoData(image);
        setBasket(seen.lines.map((l) => ({ itemCode: l.itemCode, itemName: l.itemName, unit: l.unit, quantity: l.quantity, accepted: l.accepted, estimated: l.quantityEstimated })));
        setReview(seen);
        return;
      } else if (mode === 'PHOTO') {
        // Step 2: the donor pressed OK on the items and quantities.
        body.imageBase64 = photoData;
        body.mimeType = 'image/jpeg';
        body.lines = chosen;
      } else if (mode === 'LIST') {
        body.text = '';
        body.lines = chosen;
      }
      const proposal=await api<PreviewOffer>('/offers/preview',{method:'POST',body});
      setPreview(proposal);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const confirmOffer=async()=>{
    if(!preview||busy)return;
    setBusy(true);setError('');
    try{
      const offer=await api<Offer>('/offers/confirm',{method:'POST',body:{token:preview.token}});
      setPreview(null);
      setResult(offer);
      setText('');
      setPhoto(null);
      setPhotoData('');
      setTarget(null);
      setQty('');
      setBasket([]);
      setReview(null);
      setAdding(false);
      loadOpen();
    } catch (err) {
      setPreview(null);
      setError((err as Error).message+' Review the latest match before trying again. If connection was lost, check My donations first.');
    } finally {
      setBusy(false);
    }
  };
  const refreshResult = () => {
    if (!result) return;
    api<Offer[]>('/offers/mine').then((list) => setResult(list.find((o) => o.id === result.id) ?? result)).catch(() => undefined);
    loadOpen();
  };

  const stageReady = target ? Number.isInteger(Number(qty)) && Number(qty) > 0 && Number(qty)<=target.remaining
    : mode === 'PHOTO' ? (review ? basket.length > 0 : !!photo)
      : mode === 'LIST' ? basket.length > 0 : text.trim().length > 0;
  const missing: string[]=[];
  if(!stageReady)missing.push(target?'Enter a valid item quantity within the open requirement.':mode==='PHOTO'?'Select a photo or the reviewed items.':mode==='LIST'?'Choose at least one item.':'Describe the goods you want to donate.');
  if(!where)missing.push('Choose your location.');
  if(delivery.mode==='PICKUP'&&!deliveryReady(delivery)){
    if(delivery.address.trim().length<8)missing.push('Enter the full pickup address (building/house, street or landmark), not just the locality. Minimum 8 characters.');
    if(delivery.phone.trim().length<4)missing.push('Enter a contact phone for pickup.');
    if(!delivery.day||!delivery.window)missing.push('Select a pickup day and time.');
    if(delivery.address.trim().length>=8&&delivery.phone.trim().length>=4&&delivery.day&&delivery.window)missing.push('Select an available pickup time (IST). A saved time may have expired.');
  }
  const canSubmit = !busy && !!where && deliveryReady(delivery) && stageReady;
  const goLabel = busy ? (mode === 'PHOTO' && !review && !target ? t('d.reading') : t('d.finding'))
    : mode === 'PHOTO' && !review && !target ? t('d.checkPhoto') : 'Find match & review';

  // Camps with open needs, for the map
  const byCamp = new Map<number, OpenNeed[]>();
  open.forEach((n) => byCamp.set(n.campId, [...(byCamp.get(n.campId) ?? []), n]));
  const points: MapPoint[] = [...byCamp.values()].map((list) => ({
    id: list[0].campId, lat: list[0].campLat, lon: list[0].campLon, label: list[0].campName.split(' - ')[0],
    sub: `${list.length} open`, state: list.some((n) => n.priority === 'HIGH') ? 'red' : 'amber',
  }));
  const shown = campFilter === null ? open : open.filter((n) => n.campId === campFilter);
  const modes: [Mode, StrKey, React.ReactNode][] = [
    ['TEXT', 'd.type', <IconType key="t" size={22} />], ['VOICE', 'd.speak', <IconMic key="m" size={22} />],
    ['PHOTO', 'd.photo', <IconCamera key="c" size={22} />], ['LIST', 'd.list', <IconList key="l" size={22} />],
  ];

  return (
    <Page visualTab={target || review ? 'match' : mode} title={t('d.title')} sub={t('d.sub')}
      aside={<div className="band-stat"><b><CountUp value={open.length} /></b><span>{t('d.openNow')}</span></div>}>
      <div className="donate">
        <div className="donate-form" id="donate-form">
          <div className="sheet">
            <Progress steps={[[t('g.what'), stageReady], [t('g.where'), !!where], [t('g.how'), deliveryReady(delivery)]]} doneText={t('g.ready')} />
            {target ? (
              <div className="target">
                <div className="target-head">
                  <ItemBadge code={target.itemCode} size={44} />
                  <div><span className="muted small">{t('d.givingTo')}</span><b>{target.campName}</b><span className="muted small">{target.campAddress}{where ? ` · ${target.distanceKm.toFixed(1)} ${t('d.kmAway')}` : ''}</span></div>
                  <button className="icon-btn" aria-label={t('c.cancel')} onClick={() => setTarget(null)}><IconX /></button>
                </div>
                {(() => { const z = worstZoneAt({ lat: target.campLat, lon: target.campLon }, zones); return z ? <DangerNote zone={z} where={target.campName.split(' - ')[0]} /> : null; })()}
                <label>{target.itemName} ({target.unit}): {t('d.howMany')}
                  <input type="number" min={1} max={target.remaining} value={qty} onChange={(e) => setQty(e.target.value)} placeholder={`1 – ${target.remaining}`} autoFocus id="give-qty" />
                </label>
                <div className="quick">
                  {[10, 25, 50, 100].filter((n) => n < target.remaining).concat(target.remaining).map((n) => (
                    <button key={n} onClick={() => setQty(String(n))}>{n}</button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div className="modes four" role="tablist">
                  {modes.map(([m, label, icon]) => (
                    <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? 'mode on' : 'mode'} data-mode={m} onClick={() => switchMode(m)}>{icon}{t(label)}</button>
                  ))}
                </div>
                {mode === 'VOICE' && (
                  <div className="voice-row">
                    <select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t('c.language')}>
                      {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                    </select>
                    {!listening
                      ? <button className="mic" onClick={startVoice}><IconMic size={22} /> {t('d.tapSpeak')}</button>
                      : <button className="mic on" onClick={stopVoice}><span className="bars"><i /><i /><i /><i /></span> {t('d.listening')}</button>}
                  </div>
                )}
                {mode === 'PHOTO' && !review && (
                  <>
                    <PhotoPick id="offer-photo" preview={photoUrl} name={photo?.name ?? ''} hint={t('d.choosePhoto')} takeLabel={t('d.takePhoto')}
                      galleryLabel={photo ? t('d.changePhoto') : t('d.fromGallery')} onFile={(f) => { setPhoto(f); setError(''); }} />
                    <p className="muted small"><IconInfo size={14} /> {t('d.photoRule')}</p>
                  </>
                )}
                {mode === 'PHOTO' && review && (
                  <div className="review-box" id="photo-review" role="group" aria-label={t('d.reviewTitle')}>
                    <div className="review-box-head">
                      {photoUrl && <img src={photoUrl} alt="The photo you chose" />}
                      <div><h3>{t('d.reviewTitle')}</h3><p className="muted small">{review.photoChecked ? t('d.reviewByAi') : t('d.reviewByNote')}</p></div>
                    </div>
                    <BasketEditor lines={basket} open={open} onChange={setBasket} />
                    {adding
                      ? <ItemChooser items={items} chosen={basket.map((l) => l.itemCode)} onToggle={toggleItem} />
                      : <button type="button" className="link" id="offer-add" onClick={() => setAdding(true)}><IconPlus size={16} /> {t('d.addItem')}</button>}
                    <button type="button" className="link danger-link" id="offer-back" onClick={startAgain}><IconX size={16} /> {t('d.notRight')}</button>
                  </div>
                )}
                {mode === 'LIST' && (
                  <div className="pick-box" id="pick-items">
                    <p className="pick-title">{t('d.pickTitle')}</p>
                    <ItemChooser items={items} chosen={basket.map((l) => l.itemCode)} onToggle={toggleItem} />
                    <h4>{t('d.yourItems')}{basket.length > 0 ? ` (${basket.length})` : ''}</h4>
                    <BasketEditor lines={basket} open={open} onChange={setBasket} />
                    <Reach lines={basket} items={items} />
                  </div>
                )}
                {mode !== 'LIST' && !(mode === 'PHOTO' && review) && (
                  <label>{mode === 'PHOTO' ? t('d.photoNote') : mode === 'VOICE' ? t('d.heard') : t('d.yourOffer')}
                    <textarea id="offer-text" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('d.placeholder')} maxLength={2000} />
                  </label>
                )}
                {mode === 'TEXT' && (
                  <div className="examples">
                    <span className="muted small">{t('d.try')}</span>
                    {EXAMPLES.map((ex) => <button key={ex} className="example" onClick={() => setText(ex)}>{ex}</button>)}
                  </div>
                )}
              </>
            )}

            <div className="loc">
              <b className="loc-title">{t('d.from')}</b>
              <WhereBox id="offer" where={where} status={status} onPick={chooseWhere} onLive={useLive} />
              <p className="muted small">{t('d.whereHint')}</p>
            </div>

            <DeliveryChoice value={delivery} onChange={setDelivery} pickupOn={pickupOn} />

            {(user.isCorporate || user.role === 'ADMIN') && !target && (
              <label className="check">
                <input type="checkbox" checked={corporate} onChange={(e) => setCorporate(e.target.checked)} />
                {t('d.corporate')}
              </label>
            )}

            {error && <div className="error" role="alert">{error}</div>}
            {!busy&&missing.length>0&&<div className="offer-missing" role="status"><b>Complete these details to find a match:</b><ul>{missing.map(m=><li key={m}>{m}</li>)}</ul></div>}
            <div className="go-bar"><button className="primary big" id="offer-go" disabled={!canSubmit} onClick={submit}>{goLabel}</button></div>
          </div>

          {busy && <div className="radar" role="status"><span /><span /><span /><IconPin size={26} /><p>{mode === 'PHOTO' && !review && !target ? t('d.reading') : t('d.matching')}</p></div>}
          {result && <OfferResult offer={result} fresh user={user} onGive={choose} onChanged={refreshResult} />}
          {preview&&createPortal(<Modal title="Review your donation" wide onClose={()=>{if(!busy)setPreview(null)}}>
            <div className="match-preview" id="match-review">
              <p className="notice"><IconInfo size={18}/> Nothing has been saved or reserved yet. Review the proposed matches before confirming. Valid for five minutes.</p>
              <h3>Your offered items</h3><ul className="preview-items">{preview.items.map((i,index)=><li key={index}><b>{fmt(i.quantity)} {i.unit} · {i.itemName}</b>{i.quantityEstimated&&<small>Estimated quantity</small>}</li>)}</ul>
              <h3>Recommended camps</h3>
              {preview.matches.length===0&&<p>No matching camp is available now. Review the unmatched items below.</p>}
              {preview.matches.map((m,index)=><article className="preview-match-row" key={index}><div><b>{fmt(m.quantity)} {m.unit} · {m.item}</b><p>{m.camp}</p><small>{m.address} · {m.priority} priority{typeof m.distanceKm==='number'? ` · ${m.distanceKm.toFixed(1)} km straight-line`:''}</small>{m.near&&<p className="notice">Proposed substitute for {m.neededItem}. Coordinator approval required.</p>}</div><span className="dashboard-status">{m.near?'Near match':'Proposed match'}</span></article>)}
              {preview.leftovers.length>0&&<><h3>Items without a current match</h3>{preview.leftovers.map((i,index)=><div className="preview-match-row" key={index}><b>{fmt(i.quantity)} {i.unit} · {i.itemName}</b><span>{i.disposition==='STANDBY'?'Save to standby list':'Not accepted; no delivery'}</span></div>)}</>}
              <h3>Delivery method</h3><p>{preview.deliveryMode==='PICKUP'?<>Pickup requested at <b>{preview.pickupAddress}</b> on {preview.pickupDate}, {preview.pickupWindow} (IST). Transport assignment is not guaranteed until confirmation.</>:<>You will bring the goods to the listed camp. The available handover time will be assigned after confirmation.</>}</p>
              <p className="muted small">If requirements change before confirmation, you will be asked to review a new match. We will not silently switch camps.</p>
              <div className="modal-foot"><button type="button" disabled={busy} onClick={()=>setPreview(null)}>Edit / cancel</button><button type="button" className="primary big" id="confirm-donation" disabled={busy} onClick={confirmOffer}>{busy?'Confirming…':preview.matches.length?'Confirm donation':'Save offer to my history'}</button></div>
            </div>
          </Modal>,document.body)}
        </div>

        <div className="donate-needs">
          <div className="needed-head">
            <h2>{t('d.needed')}</h2>
            <span className="muted small">{t('d.neededSub')}</span>
          </div>
          <div className="map-card light">
            <MapView points={points} donor={where ?? undefined} focusId={campFilter} onSelect={setCampFilter} height={280} zones={zones} />
          </div>
          {campFilter !== null && <button className="link" onClick={() => setCampFilter(null)}>{t('d.showAll')}</button>}
          {open.length === 0 && <Empty icon={<IconCheck size={30} />} title={t('d.allCovered')} text={t('d.allCoveredText')} />}
          {shown.length > 0 && (
            <div className="needed-list">
              {shown.map((n) => <NeededRow key={n.id} n={n} on={target?.id === n.id} label={t('d.giveThis')} onGive={choose} known={!!where} zone={worstZoneAt({ lat: n.campLat, lon: n.campLon }, zones)} />)}
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}

function NeededRow({ n, on, label, onGive, zone, known = true }: { n: OpenNeed; on?: boolean; label: string; onGive: (n: OpenNeed) => void; zone?: Zone | null; known?: boolean }) {
  return (
    <div className={on ? 'needed-row on' : 'needed-row'}>
      <ItemBadge code={n.itemCode} />
      <div className="needed-info">
        <b>{n.remaining.toLocaleString('en-IN')} {n.unit} · {n.itemName}{n.priority === 'HIGH' && <span className="tag">{t('c.urgent')}</span>}</b>
        <span><IconPin size={13} /> {n.campName}, {n.district}{known ? ` · ${n.distanceKm.toFixed(0)} km` : ''}</span>
        {zone && <span><DangerTag zone={zone} /></span>}
      </div>
      <button className="give" data-give={n.id} onClick={() => onGive(n)}>{label}</button>
    </div>
  );
}

// Thank-you and utilisation message, in the language the donor used.
function thanks(lang: string, a: Allocation, l: OfferLine) {
  const pct = a.needQuantity > 0 ? Math.min(100, Math.round((a.needDelivered / a.needQuantity) * 100)) : 0;
  const what = `${a.quantity} ${l.unit} ${l.itemName}`;
  if (lang === 'hi') return `धन्यवाद! आपके ${what} ${a.campName} पहुँच गए हैं। शिविर की यह ज़रूरत अब ${pct}% पूरी हो चुकी है।`;
  if (lang === 'gu') return `આભાર! તમારા ${what} ${a.campName} પહોંચી ગયા છે. કેમ્પની આ જરૂરિયાત હવે ${pct}% પૂરી થઈ છે.`;
  return `Thank you! Your ${a.quantity} ${l.unit} of ${l.itemName} reached ${a.campName}. This need at the camp is now ${pct}% delivered.`;
}

const METHOD_TEXT: Record<string, string> = {
  rules: 'keyword rules', llm: 'AI model', 'rules-from-note': 'your note', confirmed: 'checked by you', list: 'picked from the list',
  standby: 'your standby list',
};

/**
 * One offer as a delivery pass. hideAsked leaves out standby questions that are already shown at the top of
 * the page (My donations).
 */
export function OfferResult({ offer, fresh = false, user, hideAsked = false, onGive, onChanged }: {
  offer: Offer; fresh?: boolean; user?: User; hideAsked?: boolean; onGive?: (n: OpenNeed) => void; onChanged?: () => void;
}) {
  const [confirming, setConfirming] = useState<number | null>(null);
  const [cancelled, setCancelled] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const standbyFor = (l: OfferLine): Standby[] => (offer.standby ?? []).filter((s) => s.itemCode === l.itemCode
    && s.status !== 'WITHDRAWN' && !(hideAsked && s.status === 'ASKED'));
  const zones = useZones();
  const matched = offer.lines.some((l) => l.allocations.some((a) => a.status === 'SCHEDULED' || a.status === 'DELIVERED' || a.status === 'PROPOSED'));
  const pickup = offer.deliveryMode === 'PICKUP';

  const cancel = async (a: Allocation) => {
    if (confirming !== a.id) { setConfirming(a.id); return; }
    setConfirming(null);
    try {
      await api(`/deliveries/${a.id}/cancel`, { method: 'POST' });
      setCancelled((c) => [...c, a.id]);
      onChanged?.();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className={fresh ? 'pass fresh' : 'pass'} data-offer={offer.id}>
      <div className="pass-head">
        <div>
          <span className="pass-kicker">{t('o.pass')} · #{offer.id}{pickup ? ` · ${t('d.pickup')}` : ''}</span>
          <h2>{matched ? t('o.thanksMatched') : t('o.thanksOnly')}</h2>
        </div>
        <span className="small"><IconClock size={13} /> {offer.createdAt}</span>
      </div>
      <div className="pass-cut" />
      <div className="pass-body">
        {offer.rawText && <p className="quote">“{offer.rawText}” <span className="muted small">· {t('o.readBy')}: {METHOD_TEXT[offer.method.split(' ')[0]] ?? offer.method}</span></p>}
        {pickup && offer.pickupWhen && <p className="pickup-asked"><IconTruck size={16} /> {t('k.asked')}: <b>{offer.pickupWhen.replace(' to ', ' – ')}</b>{offer.pickupAddress ? ` · ${offer.pickupAddress}` : ''}</p>}
        {error && <div className="error" role="alert">{error}</div>}
        {note && <div className="success" role="status"><IconCheck size={18} /> {note}</div>}
        {offer.lines.map((l) => (
          <div key={l.id} className={`line ${l.status.toLowerCase()}`}>
            <div className="line-top">
              <b>{l.itemName}: {l.quantity} {l.unit}{l.quantityEstimated ? ` (${t('o.estimated')})` : ''}</b>
              <span className={`status ${l.status.toLowerCase()}`}>{l.status === 'MATCHED' && <IconCheck size={14} />}{t(`o.${l.status}` as StrKey) ?? l.status}</span>
            </div>
            {l.allocations.map((a) => {
              const status = cancelled.includes(a.id) ? 'CANCELLED' : a.status;
              return (
                <div key={a.id} className={`ticket ${status.toLowerCase()}`} data-allocation={a.id}>
                  <div className="ticket-qty"><b>{a.quantity}</b><span>{l.unit}</span></div>
                  <div className="ticket-info">
                    <b>{a.campName}</b>
                    {(() => { const z = worstZoneAt({ lat: a.campLat, lon: a.campLon }, zones); return z ? <DangerNote zone={z} /> : null; })()}
                    <span><IconPin size={14} /> {a.campAddress} · {a.distanceKm?.toFixed(1)} km</span>
                    {a.slotStart && status !== 'CANCELLED' && !(pickup && offer.pickupWhen) && <span className="slot"><IconClock size={14} /> {a.slotStart} – {a.slotEnd}</span>}
                    {status === 'SCHEDULED' && !pickup && a.campContactName && (
                      <span><IconPhone size={14} /> {t('o.contact')}: {a.campContactName}{a.campContactPhone ? `, ${a.campContactPhone}` : ''}</span>
                    )}
                    {status === 'SCHEDULED' && a.pickupStatus && (
                      <span><IconTruck size={14} /> {t(`o.pk.${a.pickupStatus}` as StrKey)}
                        {a.partnerName ? ` · ${t('o.pickupBy')}: ${a.partnerName}${a.partnerPhone ? `, ${a.partnerPhone}` : ''}` : ` · ${t('o.pickupFinding')}`}</span>
                    )}
                  </div>
                  <div className="ticket-side">
                    {status === 'DELIVERED' && <span className="status matched"><IconCheck size={14} /> {t('o.delivered')}</span>}
                    {status === 'PROPOSED' && <span className="status review">{t('o.REVIEW')}</span>}
                    {status === 'DECLINED' && <span className="status declined">{t('o.declined')}</span>}
                    {status === 'CANCELLED' && <span className="status cancelled">{t('o.CANCELLED')}</span>}
                    {status === 'SCHEDULED' && !pickup && (
                      <a className="maplink" href={`https://www.google.com/maps/dir/?api=1&destination=${a.campLat},${a.campLon}`} target="_blank" rel="noreferrer">{t('o.directions')}</a>
                    )}
                    {(status === 'SCHEDULED' || status === 'PROPOSED') && a.pickupStatus !== 'PICKED_UP' && (
                      <button className="link small" data-cancel={a.id} onClick={() => cancel(a)}>{confirming === a.id ? t('o.cancelConfirm') : t('o.cancel')}</button>
                    )}
                  </div>
                  {a.nearMatch && status === 'PROPOSED' && <div className="ticket-note notice"><IconInfo size={18} /><span>{t('o.near', { item: a.neededItemName })} {t('o.slotAfter')}</span></div>}
                  {a.nearMatch && (status === 'SCHEDULED' || status === 'DELIVERED') && <div className="ticket-note muted small">{t('o.nearOk', { item: a.neededItemName })}</div>}
                  {(status === 'DECLINED' || (status === 'CANCELLED' && a.status === 'CANCELLED')) && a.decisionNote && <div className="ticket-note muted small">{a.decisionNote}</div>}
                  {user && (status === 'SCHEDULED' || status === 'DELIVERED') && <TrackingPanel id={a.id} onChanged={onChanged} />}
                  {status === 'DELIVERED' && <div className="thanks"><IconHeart size={18} /><span>{thanks(offer.language, a, l)}</span></div>}
                </div>
              );
            })}
            {l.status === 'PARTIAL' && standbyFor(l).length === 0 && <div className="muted small">{t('o.partialNote', { n: l.matchedQty, unit: l.unit })}</div>}
            {user && standbyFor(l).map((sb) => <StandbyCard key={sb.id} s={sb} user={user} onDone={(m) => { setNote(m); onChanged?.(); }} />)}
          </div>
        ))}
        {offer.redirectMessage && <div className="redirect"><IconInfo size={20} /><span>{offer.redirectMessage}</span></div>}
        {offer.suggestions?.length > 0 && onGive && (
          <div className="suggest">
            <h4>{t('o.instead')}</h4>
            {offer.suggestions.map((n) => <NeededRow key={n.id} n={n} label={t('o.giveInstead')} onGive={onGive} zone={worstZoneAt({ lat: n.campLat, lon: n.campLon }, zones)} />)}
          </div>
        )}
      </div>
    </div>
  );
}

export function MyOffers({ user }: { user: User }) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [standby, setStandby] = useState<Standby[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [more,setMore]=useState(false),[loading,setLoading]=useState(false);
  const load = () => {
    setError('');
    api<Offer[]>('/offers/mine').then(rows=>{setOffers(rows);setMore(rows.length===20)}).catch((e) => setError(e.message));
    api<Standby[]>('/standby/mine').then(setStandby).catch(() => undefined);
  };
  useEffect(() => {
    load();
    // A camp can ask for standby items at any moment, so the list looks for new questions by itself
    const timer = window.setInterval(() => api<Standby[]>('/standby/mine').then(setStandby).catch(() => undefined), 20000);
    return () => window.clearInterval(timer);
  }, []);
  const loadEarlier=async()=>{
    if(loading)return;setLoading(true);setError('');
    try{const rows=await api<Offer[]>(`/offers/mine?offset=${offers?.length??0}`);setOffers(old=>[...(old??[]),...rows.filter(row=>!old?.some(x=>x.id===row.id))]);setMore(rows.length===20)}catch(e){setError((e as Error).message)}finally{setLoading(false)}
  };
  const allocs = (offers ?? []).flatMap((o) => o.lines.flatMap((l) => l.allocations)).filter((a) => a.status === 'SCHEDULED' || a.status === 'DELIVERED');
  const units = allocs.reduce((s, a) => s + a.quantity, 0);
  const delivered = allocs.filter((a) => a.status === 'DELIVERED').reduce((s, a) => s + a.quantity, 0);
  const camps = new Set(allocs.map((a) => a.campName)).size;
  const asked = standby.filter((s) => s.status === 'ASKED');
  return (
    <Page title={t('m.title')} sub={t('m.sub')}
      aside={(
        <div className="band-stats">
          <div className="band-stat"><b><CountUp value={units} /></b><span>{t('m.matched')}</span></div>
          <div className="band-stat"><b><CountUp value={delivered} /></b><span>{t('m.delivered')}</span></div>
          <div className="band-stat"><b><CountUp value={camps} /></b><span>{t('m.camps')}</span></div>
        </div>
      )}>
      <div className="history-account card"><div><b>{user.displayName}</b><p className="muted small">Donor account #{user.id} · {user.createdVia==='PHONE'?'Mobile ending '+user.username.slice(-4):user.username}{user.createdVia==='SEED'?' · shared demo account':''}</p></div><div className="row gap"><Link to="donor-dashboard">My dashboard</Link><button type="button" onClick={load}>Refresh history</button><Link to="donate" className="primary">Make a donation</Link></div></div>
      {error && <div className="error" role="alert">{error}</div>}
      {note && <div className="success" role="status"><IconCheck size={18} /> {note}</div>}
      {asked.length > 0 && (
        <section className="standby-asks" aria-labelledby="asks-h">
          <h2 id="asks-h"><span className="pulse red" /> {t('sb.title')}</h2>
          {asked.map((s) => <StandbyCard key={s.id} s={s} user={user} onDone={(m) => { setNote(m); load(); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />)}
        </section>
      )}
      {offers===null&&!error&&<p role="status">Loading your saved donations…</p>}
      {offers && offers.length === 0 && <div className="history-empty"><Empty icon={<IconTruck size={34} />} title={t('m.none')} text="No saved offers belong to this account. If you previously donated, confirm this is the same donor account and database."/><Link to="donate" className="primary">Donate items →</Link></div>}
      {!!offers?.length&&<div className="feature-callout"><div><b>{offers.length} saved donation{offers.length===1?'':'s'} shown</b><p>Open Track donation on any scheduled allocation to see its QR, match explanation and handover status. Verified receipts appear after delivery.</p></div></div>}
      <div className="passes">{(offers ?? []).map((o) => <OfferResult key={o.id} offer={o} user={user} hideAsked onChanged={load} />)}</div>
      {more&&<button type="button" onClick={loadEarlier} disabled={loading}>{loading?'Loading…':'Load earlier donations'}</button>}
    </Page>
  );
}
