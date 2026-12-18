import { useEffect, useRef, useState } from 'react';
import { api, getToken, resetConfig, setToken, type DemoInfo, type User } from './api';
import Account, { ProfilePrompt } from './Account';
import Admin from './Admin';
import Board from './Board';
import { OperationsPanel } from './Tracking';
import { Page } from './Page';
import Deliveries from './Deliveries';
import { t } from './i18n';
import { IconCheck, IconX } from './Icons';
import { canLocate } from './location';
import { PostNeed, VerifyNeeds } from './Needs';
import { MakeOffer, MyOffers } from './Offers';
import DonorDashboard from './DonorDashboard';
import ExploreNeeds from './ExploreNeeds';
import Pickups from './Pickups';
import { applyPrefs, onPrefs } from './prefs';
import { go, useRoute } from './router';
import Shell, { allowedRoutes, HOME } from './Shell';
import { StandbyStock } from './Standby';
import { RegisterPage, SignInPage, isStaffLogin, type SignedIn } from './SignIn';
import { Accessibility, Help, Home, HowItWorks, Privacy, Results, SiteFrame } from './Site';
import Users from './Users';
import Zones from './Zones';

// The demonstration, step by step. Each step signs in as the right demo user and opens the right screen.
type Step = { title: string; text: string; user: string; page: string; cta: string; prefill?: string };
const STEPS: Step[] = [
  { title: 'Camps post needs', text: 'As the NGO volunteer, post baby food, blankets and sanitary pads for Camps A, B and C. Attach the sample proof photo to each.', user: 'volunteer1', page: 'post-need', cta: 'Open as NGO volunteer' },
  { title: 'The coordinator verifies', text: 'Urgent requests pop up at the side. Open each request, look at the proof photo and the automatic checks, tick the checklist, then publish.', user: 'coordinator1', page: 'verify', cta: 'Open as coordinator' },
  { title: 'A donor offers by voice', text: 'Say or type “old clothes and some biscuits”. Biscuits are accepted; for the clothes the donor is told that blankets are needed instead.', user: 'donor1', page: 'donate', cta: 'Open as donor', prefill: 'old clothes and some biscuits' },
  { title: 'A corporate bulk offer', text: '500 blankets are split across the camps that need them. No camp is over-filled.', user: 'corporate1', page: 'donate', cta: 'Open as corporate donor', prefill: '500 blankets' },
  { title: 'The board turns green', text: 'Needs fill up live and delivery routes appear on the map.', user: 'coordinator1', page: 'board', cta: 'Open the live board' },
  { title: 'Delivery and thank-you', text: 'Mark a delivery as received. The donor gets a thank-you with how much of the need is now met.', user: 'coordinator1', page: 'deliveries', cta: 'Open deliveries' },
  { title: 'A near match', text: 'Camp E asked for sweaters. Offer “40 warm clothes”: it is held as a near match until a coordinator decides.', user: 'donor1', page: 'donate', cta: 'Open as donor', prefill: '40 warm clothes' },
  { title: 'Approve the near match', text: 'Under Verify, open “Near matches” and approve or decline. The donor is told the answer.', user: 'coordinator1', page: 'verify', cta: 'Open as coordinator' },
  { title: 'Pickup by a transport partner', text: 'When a donor chooses “Please pick them up”, they also choose the day and the time. The job goes to the partner who serves the camp’s district (this partner serves Ahmedabad, Gandhinagar, Vadodara and Anand). Accept it, then mark it picked up.', user: 'transport1', page: 'pickups', cta: 'Open as transport partner' },
  { title: 'Several items in one request', text: 'As the NGO volunteer, tap several items, give each one a quantity and an urgency, attach one proof photo and post them together. The coordinator still decides each item on its own.', user: 'volunteer1', page: 'post-need', cta: 'Open as NGO volunteer' },
  { title: 'Standby stock', text: 'Offer “25 mosquito nets”. No camp needs them now, so they go on the donor’s standby list. When a coordinator later verifies a need for nets, the donor is asked “can you still give them?” under My donations.', user: 'donor1', page: 'donate', cta: 'Open as donor', prefill: '25 mosquito nets' },
  { title: 'Approve a new location', text: 'A volunteer can add a camp anywhere in India. It waits under Verify, in the “New locations” tab, until a coordinator or an administrator approves or rejects it.', user: 'coordinator1', page: 'verify', cta: 'Open as coordinator' },
];
const INFO_PAGES = ['how-it-works', 'results', 'help', 'accessibility', 'privacy', 'explore-needs'];

export default function App() {
  const route = useRoute();
  const [, redraw] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(!!getToken());
  const [demo, setDemo] = useState<DemoInfo | null>(null);
  const [online, setOnline] = useState(true);
  const [prompt, setPrompt] = useState(false);
  const [welcome, setWelcome] = useState('');
  const [guide, setGuide] = useState(false);
  const [done, setDone] = useState<number[]>([]);
  const [prefill, setPrefill] = useState('');
  const [visit, setVisit] = useState(0);
  const [guideError, setGuideError] = useState('');
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  useEffect(() => {
    applyPrefs();
    const stop = onPrefs(() => redraw((n) => n + 1));
    api<DemoInfo>('/auth/demo-info').then(setDemo).catch(() => undefined);
    if (getToken()) {
      api<User>('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setChecking(false));
    }
    const out = () => { setUser(null); setPrompt(false); };
    const net = (e: Event) => setOnline((e as CustomEvent<boolean>).detail);
    // The live location was saved to the account: the area is known now, so the contact question is not needed
    const located = (e: Event) => {
      const fresh = (e as CustomEvent<User>).detail;
      if (userRef.current && fresh && fresh.id === userRef.current.id) { setUser(fresh); if (fresh.profileComplete) setPrompt(false); }
    };
    const noLive = () => { if (userRef.current && !userRef.current.profileComplete) setPrompt(true); };
    window.addEventListener('uc61-signed-out', out);
    window.addEventListener('uc61-connection', net);
    window.addEventListener('uc61-user', located);
    window.addEventListener('uc61-nolive', noLive);
    return () => {
      stop(); window.removeEventListener('uc61-signed-out', out); window.removeEventListener('uc61-connection', net);
      window.removeEventListener('uc61-user', located);
      window.removeEventListener('uc61-nolive', noLive);
    };
  }, []);

  const enter = (res: SignedIn, goTo?: string, text = '') => {
    setToken(res.token);
    resetConfig();
    setUser(res.user);
    setWelcome(res.created ? t('s.created') : '');
    if (!res.user.profileComplete && canLocate()) {
      // The device's live location usually fills in the area within a few seconds. Ask by hand only if it does not.
      setPrompt(false);
      window.setTimeout(() => { if (userRef.current && !userRef.current.profileComplete) setPrompt(true); }, 8000);
    } else {
      setPrompt(!res.user.profileComplete);
    }
    setPrefill(text);
    setVisit((v) => v + 1);
    go(goTo ?? (res.user.role === 'DONOR' && (res.created === true || (demo?.showPassword && res.created === null)) ? 'donate' : HOME[res.user.role]), true);
  };

  const logout = async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* already signed out */ }
    setToken(null);
    setUser(null);
    setGuide(false);
    setPrompt(false);
    go('home');
  };

  const signInAs = async (username: string, goTo: string, text = '') => {
    if (!demo?.showPassword || !demo.password) throw new Error('Quick demonstration sign-in is disabled.');
    const res = await api<SignedIn>('/auth/login', { method: 'POST', body: { username, password: demo.password } });
    enter(res, goTo, text);
    setPrompt(false);
  };

  const runStep = async (i: number) => {
    const s = STEPS[i];
    setGuideError('');
    try {
      if (user?.username === s.user) {
        setPrefill(s.prefill ?? '');
        setVisit((v) => v + 1);
        go(s.page);
      } else {
        await signInAs(s.user, s.page, s.prefill ?? '');
      }
      setDone((d) => (d.includes(i) ? d : [...d, i]));
      setGuide(false);
    } catch (err) {
      setGuideError((err as Error).message);
    }
  };

  const resetDemo = async () => {
    if (!window.confirm('Reset synthetic demo data? All shared demo donations will be cleared. Registered accounts prevent resetting.')) return;
    setGuideError('');
    try {
      await signInAs('admin', 'board');
      await api('/admin/reset-demo', { method: 'POST' });
      setDone([]);
      setVisit((v) => v + 1);
      setGuide(false);
    } catch (err) {
      setGuideError((err as Error).message);
    }
  };

  // Where the address should lead for this person
  const allowed = user ? allowedRoutes(user.role) : [];
  const target = !user ? route : (allowed.includes(route) || INFO_PAGES.includes(route) ? route : HOME[user.role]);
  useEffect(() => {
    if (user && target !== route) go(target, true);
  }, [user, target, route]);

  if (checking) return <div className="center muted" role="status">{t('c.loading')}</div>;

  const info = route === 'explore-needs' ? <ExploreNeeds signedIn={!!user} canDonate={!!user&&['DONOR','ADMIN'].includes(user.role)} /> : route === 'how-it-works' ? <HowItWorks /> : route === 'results' ? <Results /> : route === 'help' ? <Help />
    : route === 'accessibility' ? <Accessibility /> : route === 'privacy' ? <Privacy /> : null;

  if (!user) {
    return (
      <SiteFrame route={route || 'home'}>
        {info ?? ((route === 'register' || ['register-volunteer','register-coordinator','register-transport'].includes(route)) ? <RegisterPage key={route} demo={demo} initialRole={route==='register'?'VOLUNTEER':route.slice(9).toUpperCase()} />
          : route === '' || route === 'home' ? <Home demo={demo} onDone={(r) => enter(r)} />
            : <SignInPage key={route} route={route} demo={demo} onDone={(r) => enter(r, route !== 'sign-in' && route !== '' && !isStaffLogin(route) ? route : undefined)} />)}
      </SiteFrame>
    );
  }

  return (
    <>
      <Shell user={user} route={target} demo={demo} online={online} onLogout={logout} onGuide={() => setGuide(true)}>
        {welcome && (
          <div className="wrap" style={{ paddingTop: '0.8rem' }}>
            <div className="success" role="status"><IconCheck size={18} /> <span style={{ flex: 1 }}>{welcome}</span>
              <button className="link" onClick={() => setWelcome('')}>{t('c.close')}</button></div>
          </div>
        )}
        <div key={`${user.username}-${target}-${visit}`} data-page={target}>
          {info}
          {target === 'board' && <Board user={user} />}
          {target === 'command-centre' && <Page title="Relief command centre" sub="Live requirements, pickup capacity, and authorised vehicle locations."><OperationsPanel user={user} defaultOpen /></Page>}
          {target === 'donate' && <MakeOffer user={user} initialText={prefill} />}
          {target === 'my-donations' && <MyOffers user={user} />}
          {target === 'donor-dashboard' && <DonorDashboard user={user} />}
          {target === 'post-need' && <PostNeed user={user} demo={!!demo?.showPassword} />}
          {target === 'verify' && <VerifyNeeds />}
          {target === 'deliveries' && <Deliveries user={user} />}
          {target === 'pickups' && <Pickups user={user} />}
          {target === 'zones' && <Zones user={user} />}
          {target === 'standby' && <StandbyStock />}
          {target === 'users' && <Users user={user} />}
          {target === 'system' && <Admin user={user} />}
          {target === 'account' && <Account user={user} demo={demo} onUser={setUser} />}
        </div>
      </Shell>

      {prompt && <ProfilePrompt user={user} onSaved={(u) => { setUser(u); setPrompt(false); }} onLater={() => setPrompt(false)} />}

      {guide && demo?.showPassword && (
        <div className="guide-shade" onClick={() => setGuide(false)}>
          <aside className="guide" onClick={(e) => e.stopPropagation()} aria-label="Demo guide">
            <div className="guide-head">
              <div><h2>Demo guide</h2><p>Each button signs in as the right person and opens the right screen. Steps 1 to 6 are the main story. Steps 7 to 12 show near matches, pickup with a day and time, several items at once, standby stock and the approval of new locations.</p></div>
              <button className="icon-btn" aria-label="Close" onClick={() => setGuide(false)}><IconX /></button>
            </div>
            {guideError && <div className="error">{guideError}</div>}
            <ol className="guide-steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className={done.includes(i) ? 'done' : ''}>
                  <span className="num">{done.includes(i) ? <IconCheck size={16} /> : i + 1}</span>
                  <div>
                    <b>{s.title}</b>
                    <p>{s.text}</p>
                    <button className="primary" data-step={i + 1} onClick={() => runStep(i)}>{s.cta}</button>
                  </div>
                </li>
              ))}
            </ol>
            <div className="guide-foot">
              <button onClick={resetDemo}>Reset shared demo data</button>
              <span className="muted small">Signed in as {user.displayName}</span>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
