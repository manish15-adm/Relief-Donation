// Where the person is. The device's live position is used when the browser allows it (a secure https page and
// the person's permission). Otherwise the person picks their state and town from the list of places in India.
import { useEffect, useRef, useState } from 'react';
import { api, PREVIEW, type User } from './api';
import { t } from './i18n';
import { IconInfo, IconPin } from './Icons';
import { insideIndia, kmBetween, loadPlaces, nearestPlace, placeLabel, type Place, type Places } from './places';

export type Where = { lat: number; lon: number; name: string; live: boolean };
export type LiveStatus = 'asking' | 'live' | 'off' | 'unavailable';

/** True when this page can ask the device for its position. Never inside the Claude preview. */
export const canLocate = () => !PREVIEW && typeof navigator !== 'undefined' && !!navigator.geolocation && window.isSecureContext;

const round = (n: number) => Math.round(n * 1e4) / 1e4;

/**
 * The device's live position: asked for once when the screen opens, then followed while the screen is open.
 * status: asking (waiting for the device or the person's permission), live, off (refused, failed or outside India),
 * unavailable (this page cannot ask at all).
 */
export function useLivePosition(enabled = true) {
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const [status, setStatus] = useState<LiveStatus>(enabled && canLocate() ? 'asking' : 'unavailable');
  const [attempt, setAttempt] = useState(0);
  const last = useRef<{ lat: number; lon: number } | null>(null);

  useEffect(() => {
    if (!enabled || !canLocate()) { setStatus('unavailable'); return undefined; }
    setStatus((s) => (s === 'live' ? s : 'asking'));
    // Refused, timed out or outside India: screens that were waiting for the position carry on without it
    const fail = () => { setStatus((s) => (s === 'live' ? s : 'off')); window.dispatchEvent(new Event('uc61-nolive')); };
    const ok = (p: GeolocationPosition) => {
      const here = { lat: round(p.coords.latitude), lon: round(p.coords.longitude) };
      if (!insideIndia(here.lat, here.lon)) { fail(); return; }
      // Small movements (under 200 m) do not redraw the screen
      if (last.current && kmBetween(last.current, here) < 0.2) { setStatus('live'); return; }
      last.current = here;
      setPos(here);
      setStatus('live');
    };
    const options = { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 };
    navigator.geolocation.getCurrentPosition(ok, fail, options);
    const watch = navigator.geolocation.watchPosition(ok, () => undefined, options);
    return () => navigator.geolocation.clearWatch(watch);
  }, [enabled, attempt]);

  return { pos, status, retry: () => setAttempt((n) => n + 1) };
}

let lastSaved: { lat: number; lon: number } | null = null;

/**
 * Where this person is, for matching: the live position when there is one (it is also saved to their account,
 * so nobody has to pick an area by hand), otherwise the place saved in their account, otherwise a place they pick.
 * Without a user (the registration form) nothing is saved.
 */
export function useWhere(user: User | null) {
  const saved: Where | null = user && user.lat != null && user.lon != null
    ? { lat: user.lat, lon: user.lon, name: user.areaName ?? '', live: false } : null;
  const [picked, setPicked] = useState<Where | null>(null);
  const [liveName, setLiveName] = useState('');
  const { pos, status, retry } = useLivePosition(true);

  useEffect(() => {
    if (!pos) return;
    let alive = true;
    loadPlaces().then((places) => {
      if (!alive) return;
      const name = placeLabel(nearestPlace(places, pos.lat, pos.lon));
      setLiveName(name);
      if (user && (!lastSaved || kmBetween(lastSaved, pos) > 1)) {
        lastSaved = pos;
        api<User>('/auth/location', { method: 'PUT', body: { lat: pos.lat, lon: pos.lon, areaName: name } })
          .then((u) => window.dispatchEvent(new CustomEvent('uc61-user', { detail: u })))
          .catch(() => { lastSaved = null; });
      }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [pos?.lat, pos?.lon]); // eslint-disable-line

  const live: Where | null = pos && !picked ? { lat: pos.lat, lon: pos.lon, name: liveName || t('l.here'), live: true } : null;
  const where = picked ?? live ?? saved;
  return {
    where,
    status: picked ? 'off' as LiveStatus : status,
    choose: (p: Place) => setPicked({ lat: p.lat, lon: p.lon, name: placeLabel(p), live: false }),
    useLive: () => { setPicked(null); retry(); },
  };
}

/** State and town pickers for all of India. id-state and id-place are the two controls. */
export function PlacePicker({ id, near, onPick }: { id: string; near?: { lat: number; lon: number } | null; onPick: (p: Place) => void }) {
  const [places, setPlaces] = useState<Places | null>(null);
  const [state, setState] = useState('');
  const [name, setName] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadPlaces().then((p) => {
      if (!alive) return;
      setPlaces(p);
      // Start at the place nearest to what is already known, without choosing it for the person
      if (near) { const n = nearestPlace(p, near.lat, near.lon); setState(n.state); setName(n.name); }
    }).catch(() => setFailed(true));
    return () => { alive = false; };
  }, []); // eslint-disable-line

  if (failed) return <p className="error" role="alert">{t('l.listFailed')}</p>;
  const towns = places && state ? [...places.inState(state)].sort((a, b) => a.name.localeCompare(b.name)) : [];
  const pickState = (s: string) => { setState(s); setName(''); };
  const pickTown = (n: string) => {
    setName(n);
    const p = towns.find((x) => x.name === n);
    if (p) onPick(p);
  };
  return (
    <div className="form-row place-picker">
      <label>{t('l.state')}
        <select id={`${id}-state`} value={state} onChange={(e) => pickState(e.target.value)} disabled={!places}>
          <option value="">{places ? t('l.chooseState') : t('c.loading')}</option>
          {(places?.states ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </label>
      <label>{t('l.town')}
        <select id={`${id}-place`} value={name} onChange={(e) => pickTown(e.target.value)} disabled={!state}>
          <option value="">{state ? t('l.chooseTown') : t('l.stateFirst')}</option>
          {towns.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
        </select>
      </label>
    </div>
  );
}

/**
 * "Where are you?" as shown on a form: the live position when there is one, otherwise the pickers.
 * The person can always choose another place by hand.
 */
export function WhereBox({ id, where, status, onPick, onLive }: {
  id: string; where: Where | null; status: LiveStatus; onPick: (p: Place) => void; onLive: () => void;
}) {
  const [manual, setManual] = useState(false);
  const live = !!where?.live && !manual;
  return (
    <div className="where-box" data-live={live ? 'yes' : 'no'}>
      {live && (
        <p className="where-live" role="status">
          <span className="pulse" /> <b>{t('l.live')}</b> {t('l.near')} {where!.name}
          <button type="button" className="link small" onClick={() => setManual(true)}>{t('l.change')}</button>
        </p>
      )}
      {!live && status === 'asking' && !manual && <p className="muted small" role="status"><IconPin size={14} /> {t('l.asking')}</p>}
      {!live && where && !manual && status !== 'asking' && (
        <p className="where-saved"><IconPin size={15} /> {where.name || `${where.lat.toFixed(3)}, ${where.lon.toFixed(3)}`}
          <button type="button" className="link small" id={`${id}-change`} onClick={() => setManual(true)}>{t('l.change')}</button>
        </p>
      )}
      {(manual || (!where && status !== 'asking')) && (
        <>
          <PlacePicker id={id} near={where} onPick={(p) => { onPick(p); }} />
          {canLocate()
            ? <button type="button" className="link" onClick={() => { setManual(false); onLive(); }}><IconPin size={16} /> {t('l.useLive')}</button>
            : <p className="muted small"><IconInfo size={14} /> {t('l.noLive')}</p>}
        </>
      )}
    </div>
  );
}
