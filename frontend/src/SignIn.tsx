import { useState } from 'react';
import { api, type DemoInfo, type User } from './api';
import { t } from './i18n';
import { IconCheck, IconInfo } from './Icons';
import { useWhere, WhereBox } from './location';
import { Link } from './router';

export type SignedIn = { token: string; user: User; created: boolean | null };

const DEMO_ROLES: Record<string, [string, string]> = {
  donor1: ['Donor', 'Offers items by text, voice or photo'],
  corporate1: ['Corporate donor', 'Makes bulk offers for several camps'],
  volunteer1: ['NGO volunteer', 'Posts what a camp needs, with proof'],
  coordinator1: ['Relief coordinator', 'Verifies needs, approves near matches'],
  transport1: ['Transport partner', 'Picks up donations for camps'],
  admin: ['Administrator', 'Users, settings and the audit trail'],
};

/** Donors do not fill a sign-up form: mobile number, name and year of birth are enough. */
export function DonorSignIn({ demo, onDone }: { demo: DemoInfo | null; onDone: (r: SignedIn) => void }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      onDone(await api<SignedIn>('/auth/donor', { method: 'POST', body: { phone, name, birthYear: year } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (demo && !demo.phoneSignIn) return <p className="notice"><IconInfo size={18} /> Sign-in with a mobile number is switched off. Please use a password.</p>;
  return (
    <form onSubmit={submit} noValidate>
      <label>{t('s.phone')}
        <input id="donor-phone" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="98765 43210" maxLength={16} required />
      </label>
      <div className="form-row">
        <label>{t('s.name')}<span className="hint">{t('s.nameHint')}</span>
          <input id="donor-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        <label>{t('s.year')}<span className="hint">{t('s.yearHint')}</span>
          <input id="donor-year" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="1990" maxLength={4} required />
        </label>
      </div>
      {demo?.showPassword && <p className="muted small">{t('s.demoNumber')}</p>}
      {error && <div className="error" role="alert">{error}</div>}
      <button className="primary big" id="donor-go" disabled={busy || phone.replace(/\D/g, '').length < 10 || year.length !== 4}>{busy ? t('c.loading') : t('c.continue')}</button>
    </form>
  );
}

export function SignInPage({ demo, onDone }: { demo: DemoInfo | null; onDone: (r: SignedIn) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const login = async (u: string, p: string) => {
    setBusy(u);
    setError('');
    try {
      onDone(await api<SignedIn>('/auth/login', { method: 'POST', body: { username: u, password: p } }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="wrap section civic-login">
      <h1>{t('s.title')}</h1>
      <div className="signin-grid" style={{ marginTop: '1.4rem' }}>
        <section className="card" aria-labelledby="donor-h">
          <h2 id="donor-h">{t('s.donor')}</h2>
          <p className="muted">{t('s.donorText')}</p>
          <DonorSignIn demo={demo} onDone={onDone} />
        </section>
        <section className="card" aria-labelledby="staff-h">
          <h2 id="staff-h">{t('s.staff')}</h2>
          <p className="muted">{t('s.staffText')}</p>
          <form onSubmit={(e) => { e.preventDefault(); login(username, password); }}>
            <label>{t('s.username')}<input id="login-user" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={60} required /></label>
            <label>{t('s.password')}<input id="login-pass" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} required /></label>
            {error && <div className="error" role="alert">{error}</div>}
            <button className="primary big" disabled={!!busy || !username || !password}>{busy && busy === username ? t('c.loading') : t('c.signIn')}</button>
          </form>
          {(!demo || demo.volunteerSignup) && <p style={{ marginTop: '1rem' }}><Link to="register">{t('s.register')}</Link></p>}
        </section>
      </div>
          {demo?.showPassword && (
            <section className="login-deck card">
              <h2>{t('s.demo')}</h2>
              <p className="muted small">{t('s.demoText')}</p>
              <div className="role-grid">
                {demo.users.map((u) => (
                  <button key={u} className="role-chip" data-role={u} disabled={!!busy} onClick={() => login(u, demo.password)}>
                    <b>{DEMO_ROLES[u]?.[0] ?? u}</b><span>{DEMO_ROLES[u]?.[1] ?? ''}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
    </div>
  );
}

/**
 * A volunteer, a transport partner or a relief coordinator asks for an account. An administrator approves it
 * before it can be used. Donors do not register: they sign in with their mobile number.
 */
export function RegisterPage({ demo }: { demo: DemoInfo | null }) {
  const [f, setF] = useState({ role: 'VOLUNTEER', partnerId: '', displayName: '', organisation: '', phone: '', username: '', password: '' });
  const { where, status, choose, useLive } = useWhere(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!where) throw new Error(t('d.needWhere'));
      const r = await api<{ message: string }>('/auth/register', {
        method: 'POST',
        body: {
          role: f.role, partnerId: f.role === 'TRANSPORT' && f.partnerId ? Number(f.partnerId) : null, displayName: f.displayName,
          organisation: f.organisation, phone: f.phone, username: f.username, password: f.password,
          areaName: where.name || t('l.here'), lat: where.lat, lon: where.lon,
        },
      });
      setDone(r.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wrap section">
      <div className="card" style={{ maxWidth: 640 }}>
        <h1 style={{ fontSize: '1.7rem' }}>{t('r.title')}</h1>
        <p className="muted">{t('r.text')}</p>
        {demo && !demo.volunteerSignup && <p className="notice"><IconInfo size={18} /> Registration is switched off at the moment.</p>}
        {done ? (
          <>
            <div className="success" role="status"><IconCheck size={18} /> {done}</div>
            <Link to="sign-in">{t('c.signIn')}</Link>
          </>
        ) : (
          <form onSubmit={submit}>
            <label>{t('r.role')}
              <select id="reg-role" value={f.role} onChange={set('role')}>
                <option value="VOLUNTEER">{t('r.roleVolunteer')}</option>
                <option value="TRANSPORT">{t('r.roleTransport')}</option>
                <option value="COORDINATOR">{t('r.roleCoordinator')}</option>
              </select>
              <span className="hint">{t('r.donorNote')}</span>
            </label>
            <label>{t('r.fullName')}<input id="reg-name" autoComplete="name" value={f.displayName} onChange={set('displayName')} maxLength={60} required /></label>
            {f.role === 'TRANSPORT' ? (
              <label>{t('r.partner')}
                <select id="reg-partner" value={f.partnerId} onChange={set('partnerId')} required>
                  <option value="">{t('r.choosePartner')}</option>
                  {(demo?.partners ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            ) : (
              <label>{f.role === 'COORDINATOR' ? t('r.orgOffice') : t('r.org')}<input id="reg-org" value={f.organisation} onChange={set('organisation')} maxLength={80} required /></label>
            )}
            <label>{t('s.phone')}<input id="reg-phone" inputMode="tel" autoComplete="tel-national" value={f.phone} onChange={set('phone')} maxLength={16} placeholder="98765 43210" required /></label>
            <div className="loc">
              <b className="loc-title">{t('r.area')}</b>
              <WhereBox id="reg" where={where} status={status} onPick={choose} onLive={useLive} />
            </div>
            <div className="form-row">
              <label>{t('r.username')}<input id="reg-user" autoComplete="username" value={f.username} onChange={set('username')} maxLength={30} required /></label>
              <label>{t('r.password')}<input id="reg-pass" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} maxLength={100} required /></label>
            </div>
            {demo?.showPassword && <p className="muted small">{t('s.demoNumber')}</p>}
            {error && <div className="error" role="alert">{error}</div>}
            <button className="primary big" id="reg-go" disabled={busy || f.password.length < 8 || f.username.length < 3 || !where || (f.role === 'TRANSPORT' && !f.partnerId)}>{busy ? t('c.loading') : t('r.send')}</button>
            <p style={{ marginTop: '1rem' }}><Link to="sign-in">{t('r.haveAccount')}</Link></p>
          </form>
        )}
      </div>
    </div>
  );
}
