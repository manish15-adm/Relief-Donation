import { useEffect, useState } from 'react';
import { api, type DemoInfo, type Inbox, type User } from './api';
import { LANGUAGES, t } from './i18n';
import { IconCheck, IconInfo } from './Icons';
import { useWhere, WhereBox } from './location';
import { Page } from './Page';
import { getPrefs, setPrefs, SIZES, THEMES, type Lang } from './prefs';

/** Name, mobile number, area and address: asked once after the first sign-in, editable under My account. */
export function ProfileForm({ user, onSaved, onLater }: { user: User; onSaved: (u: User) => void; onLater?: () => void }) {
  const [name, setName] = useState(user.displayName);
  const [phone, setPhone] = useState(user.phone ?? '');
  const { where, status, choose, useLive } = useWhere(user);
  const [address, setAddress] = useState(user.address ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const phoneFixed = user.createdVia === 'PHONE';

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!where) throw new Error(t('d.needWhere'));
      onSaved(await api<User>('/auth/profile', { method: 'PUT', body: { displayName: name, phone, areaName: where.name || t('l.here'), address, lat: where.lat, lon: where.lon } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save}>
      <div className="form-row">
        <label>{t('s.name')}<input id="pf-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
        <label>{t('s.phone')}<input id="pf-phone" inputMode="tel" autoComplete="tel-national" value={phone} readOnly={phoneFixed} onChange={(e) => setPhone(e.target.value)} maxLength={16} required /></label>
      </div>
      <div className="loc">
        <b className="loc-title">{t('p.area')}</b>
        <WhereBox id="pf" where={where} status={status} onPick={choose} onLive={useLive} />
      </div>
      <label>{t('p.address')} <span className="muted small">({t('c.optional')})</span>
        <input id="pf-address" autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={200} />
      </label>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="modal-foot">
        {onLater && <button type="button" onClick={onLater}>{t('c.later')}</button>}
        <button className="primary" id="pf-save" disabled={busy || name.trim().length < 2 || !where}>{busy ? t('c.loading') : t('c.save')}</button>
      </div>
    </form>
  );
}

export function ProfilePrompt({ user, onSaved, onLater }: { user: User; onSaved: (u: User) => void; onLater: () => void }) {
  return (
    <div className="guide-shade mid" role="dialog" aria-modal="true" aria-labelledby="pp-h">
      <div className="modal">
        <h2 id="pp-h">{t('p.title')}</h2>
        <p className="muted">{t('p.text')}</p>
        <ProfileForm user={user} onSaved={onSaved} onLater={onLater} />
      </div>
    </div>
  );
}

export default function Account({ user, demo, onUser }: { user: User; demo: DemoInfo | null; onUser: (u: User) => void }) {
  const [saved, setSaved] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [pwError, setPwError] = useState('');
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const prefs = getPrefs();
  useEffect(() => { api<Inbox>('/auth/inbox').then(setInbox).catch(() => undefined); }, []);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setSaved('');
    try {
      await api('/auth/password', { method: 'POST', body: { current, next } });
      setSaved(t('a.changed'));
      setCurrent('');
      setNext('');
    } catch (err) {
      setPwError((err as Error).message);
    }
  };
  const sharedDemo = !!demo?.showPassword && user.createdVia === 'SEED';

  return (
    <Page title={t('a.title')} sub={`${user.displayName} · ${user.username}`}>
      {saved && <div className="success" role="status"><IconCheck size={18} /> {saved}</div>}
      <div className="grid-2">
        <section className="card" aria-labelledby="ac-d">
          <h2 id="ac-d">{t('a.details')}</h2>
          <p className="muted small">{t('p.text')}</p>
          <ProfileForm key={`${user.phone}-${user.areaName}-${user.address}`} user={user} onSaved={(u) => { onUser(u); setSaved(t('p.saved')); }} />
        </section>
        <div>
          <section className="card" aria-labelledby="ac-v">
            <h2 id="ac-v">{t('a.display')}</h2>
            <label>{t('c.language')}
              <select value={prefs.lang} onChange={(e) => setPrefs({ lang: e.target.value as Lang })}>
                {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>
            <h4>{t('c.textSize')}</h4>
            <span className="chips onlight" role="group" aria-label={t('c.textSize')}>
              {SIZES.map((s) => <button key={s.id} aria-pressed={prefs.size === s.id} onClick={() => setPrefs({ size: s.id })}>{s.label}</button>)}
            </span>
            <h4>{t('c.colours')}</h4>
            <div className="swatches">
              {THEMES.map((th) => (
                <button key={th.id} className="swatch" data-theme-pick={th.id} aria-pressed={prefs.theme === th.id} onClick={() => setPrefs({ theme: th.id })}>
                  <i>{th.swatch.map((c) => <span key={c} style={{ background: c }} />)}</i>{th.name}
                </button>
              ))}
            </div>
          </section>
          <section className="card" aria-labelledby="ac-p" style={{ marginTop: '1.2rem' }}>
            <h2 id="ac-p">{t('a.password')}</h2>
            {sharedDemo ? (
              <p className="notice"><IconInfo size={18} /> This is a shared demonstration account, so its password cannot be changed while demo mode is on.</p>
            ) : (
              <form onSubmit={changePassword}>
                <label>{t('a.current')}{user.createdVia === 'PHONE' && <span className="hint">{t('a.currentYear')}</span>}
                  <input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} maxLength={200} required />
                </label>
                <label>{t('a.new')}<input id="pw-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} maxLength={100} required /></label>
                {pwError && <div className="error" role="alert">{pwError}</div>}
                <button className="primary" id="pw-save" disabled={!current || next.length < 8}>{t('a.change')}</button>
              </form>
            )}
          </section>
        </div>
      </div>
      <h2 className="section-title">{t('n.messages')}</h2>
      <div className="card">
        {inbox && inbox.items.length === 0 && <p className="muted">{t('n.noMessages')}</p>}
        {(inbox?.items ?? []).map((n) => (
          <div key={n.id} className={n.kind === 'URGENT' ? 'note urgent' : 'note'}><i /><span>{n.body}<time>{n.at}</time></span></div>
        ))}
      </div>
    </Page>
  );
}
