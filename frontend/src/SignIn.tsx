import { useState } from 'react';
import { api, type DemoInfo, type User, type Role } from './api';
import { t } from './i18n';
import { IconCheck, IconInfo, IconUsers, IconShield, IconTruck, IconCog, IconArrow } from './Icons';
import { useWhere, WhereBox } from './location';
import { Link } from './router';
import { ModuleVisual } from './ModuleVisual';
import donorImage from './module-images/handover.webp';
import staffImage from './module-images/team.webp';

export type SignedIn = { token: string; user: User; created: boolean | null };

const DEMO_ROLES: Record<string, [string, string]> = {
  donor1: ['Donor', 'Offers items by text, voice or photo'],
  corporate1: ['Corporate donor', 'Makes bulk offers for several camps'],
  volunteer1: ['NGO volunteer', 'Posts what a camp needs, with proof'],
  coordinator1: ['Relief coordinator', 'Verifies needs, approves near matches'],
  transport1: ['Transport partner', 'Picks up donations for camps'],
  admin: ['Administrator', 'Users, settings and the audit trail'],
};

const STAFF_ENTRIES = [
  {path:'volunteer-login', role:'VOLUNTEER', label:'s.volunteerLogin', icon:IconUsers},
  {path:'coordinator-login', role:'COORDINATOR', label:'s.coordinatorLogin', icon:IconShield},
  {path:'transport-login', role:'TRANSPORT', label:'s.transportLogin', icon:IconTruck},
  {path:'admin-login', role:'ADMIN', label:'s.adminLogin', icon:IconCog},
] as const;
export const isStaffLogin = (route:string) => STAFF_ENTRIES.some(entry=>entry.path===route);

/** Staff access remains separate from the default donor form. */
export function StaffAccessLinks(){
  return <nav className="staff-access" aria-label={t('s.staffAccess')}>
    <h3>{t('s.staffAccess')}</h3>
    <div className="staff-access-grid">{STAFF_ENTRIES.map(({path,label,icon:Icon})=>
      <Link key={path} to={path} className="staff-access-link"><Icon size={18}/><span>{t(label)}</span><IconArrow size={14}/></Link>
    )}</div>
  </nav>;
}

/** Existing mobile accounts use the same password. Donor usernames work in this one form too. */
export function DonorSignIn({ demo, onDone }: { demo: DemoInfo | null; onDone: (r: SignedIn) => void }) {
  const [mode,setMode]=useState<'login'|'register'>('login');
  const [phone,setPhone]=useState(''),[name,setName]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const phoneEnabled=demo?.phoneSignIn!==false;
  const register=mode==='register'&&phoneEnabled;
  const phoneLike=/^[+0-9 ()-]+$/.test(phone.trim());
  const validPhone=phoneLike&&phone.replace(/\D/g,'').length>=10;
  const validName=/^[a-z][a-z0-9._-]{2,59}$/i.test(phone.trim());
  const valid=(register?validPhone&&name.trim().length>=2&&password.length>=8&&password===confirm:(validPhone||validName)&&password.length>0);
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();if(!valid||busy)return;setBusy(true);setError('');
    try{
      const result=register||(phoneEnabled&&validPhone)
        ? await api<SignedIn>('/auth/donor',{method:'POST',body:{phone,name,password,mode:register?'register':'login'}})
        : await api<SignedIn>('/auth/login',{method:'POST',body:{username:phone.trim(),password,expectedRole:'DONOR'}});
      onDone(result);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  };
  const select=(m:'login'|'register')=>{setMode(m);setError('');setPassword('');setConfirm('');if(m==='register'&&!phoneLike)setPhone('')};
  return <form className="donor-login-form" onSubmit={submit} noValidate>
    {phoneEnabled&&<div className="donor-mode" role="group" aria-label={t('s.donor')}>
      <button type="button" disabled={busy} aria-pressed={!register} onClick={()=>select('login')}>{t('s.login')}</button>
      <button type="button" disabled={busy} aria-pressed={register} onClick={()=>select('register')}>{t('s.createAccount')}</button>
    </div>}
    <label>{register?t('s.phone'):t('s.donorIdentity')}<input id="donor-phone" name="donor-identity" inputMode={register?'tel':undefined} autoComplete={register?'section-donor tel-national':'section-donor username'} value={phone} onChange={e=>setPhone(e.target.value)} placeholder={register?t('s.mobilePlaceholder'):t('s.donorIdentity')} maxLength={register?18:60} required/></label>
    {register&&<label>{t('r.fullName')}<input id="donor-name" value={name} autoComplete="section-donor name" onChange={e=>setName(e.target.value)} maxLength={60} required/></label>}
    <label>{t('s.password')}<input id="donor-password" name="donor-password" type="password" value={password} autoComplete={register?'section-donor new-password':'section-donor current-password'} onChange={e=>setPassword(e.target.value)} maxLength={100} required/></label>
    {register&&<><label>{t('s.confirmPassword')}<input id="donor-confirm" type="password" autoComplete="section-donor new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} maxLength={100} required/></label><p className="hint">{t('s.passwordHint')}</p>{confirm&&password!==confirm&&<p className="error">{t('s.mismatch')}</p>}</>}
    {error&&<div className="error" role="alert">{error}</div>}
    <button className="primary big" id="donor-go" disabled={busy||!valid}>{busy?t('c.loading'):register?t('s.createDonor'):t('s.donorSubmit')}</button>
  </form>;
}

export function SignInPage({ demo, onDone, route }: { demo: DemoInfo | null; onDone: (r: SignedIn) => void; route:string }) {
  const entry=STAFF_ENTRIES.find(item=>item.path===route);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const login = async (u: string, p: string, expectedRole?:Role) => {
    if(busy)return;
    setBusy(u);setError('');
    try {
      onDone(await api<SignedIn>('/auth/login', { method: 'POST', body: { username: u, password: p, expectedRole } }));
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(''); }
  };

  return (
    <div className="wrap section civic-login login-single">
      <div className="login-layout card">
        {!entry?<section className="login-form" aria-labelledby="donor-h">
          <h1 id="donor-h">{t('s.donor')}</h1>
          <p className="muted login-lead">{t('s.donorText')}</p>
          <DonorSignIn demo={demo} onDone={onDone} />
          <StaffAccessLinks/>
        </section>:<section className="login-form" aria-labelledby="staff-h">
          <Link to="sign-in" className="back-donor">← {t('s.backDonor')}</Link>
          <h1 id="staff-h">{t(entry.label)}</h1>
          <form onSubmit={e=>{e.preventDefault();if(username.trim()&&password)void login(username.trim(),password,entry.role)}}>
            <label>{t('s.username')}<input id="login-user" name={entry.path+'-username'} autoComplete={'section-'+entry.path+' username'} value={username} onChange={e=>setUsername(e.target.value)} maxLength={60} required /></label>
            <label>{t('s.password')}<input id="login-pass" name={entry.path+'-password'} type="password" autoComplete={'section-'+entry.path+' current-password'} value={password} onChange={e=>setPassword(e.target.value)} maxLength={200} required /></label>
            {error&&<div className="error" role="alert">{error}</div>}
            <button className="primary big" disabled={!!busy||!username.trim()||!password}>{busy?t('c.loading'):t('c.signIn')}</button>
          </form>
          {entry.role!=='ADMIN'&&(!demo||demo.volunteerSignup)&&<p className="staff-register"><Link to={'register-'+entry.role.toLowerCase()}>{t('s.requestAccount')}</Link></p>}
          <StaffAccessLinks/>
        </section>}
        <aside className="login-visual" aria-hidden="true"><div className="login-image"><img src={entry?staffImage:donorImage} alt=""/></div></aside>
      </div>
      {demo?.showPassword&&<section className="login-deck card">
        <h2>{t('s.demo')}</h2><p className="muted small">{t('s.demoText')}</p>
        <div className="role-grid">{demo.users.map(u=><button key={u} className="role-chip" data-role={u} disabled={!!busy} onClick={()=>login(u,demo.password)}><b>{DEMO_ROLES[u]?.[0]??u}</b><span>{DEMO_ROLES[u]?.[1]??''}</span></button>)}</div>
      </section>}
    </div>
  );
}

/**
 * A volunteer, a transport partner or a relief coordinator asks for an account. An administrator approves it
 * before it can be used. Donors do not register: they sign in with their mobile number.
 */
export function RegisterPage({ demo, initialRole='VOLUNTEER' }: { demo: DemoInfo | null; initialRole?:string }) {
  const [f, setF] = useState({ role: initialRole, partnerId: '', displayName: '', organisation: '', phone: '', username: '', password: '' });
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
        <ModuleVisual scene="register" tab={f.role} variant="card" />
        <p className="muted">{t('r.text')}</p>
        {demo && !demo.volunteerSignup && <p className="notice"><IconInfo size={18} /> Registration is switched off at the moment.</p>}
        {done ? (
          <>
            <div className="success" role="status"><IconCheck size={18} /> {done}</div>
            <Link to={STAFF_ENTRIES.find(entry=>entry.role===f.role)?.path??'sign-in'}>{t('c.signIn')}</Link>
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
            <p style={{ marginTop: '1rem' }}><Link to={STAFF_ENTRIES.find(entry=>entry.role===f.role)?.path??'sign-in'}>{t('r.haveAccount')}</Link></p>
          </form>
        )}
      </div>
    </div>
  );
}
