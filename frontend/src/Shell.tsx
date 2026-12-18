// The frame around every signed-in screen: navigation, notification bar, urgent pop-up, account menu.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, PREVIEW, type DemoInfo, type Inbox, type Note, type Role, type User } from './api';
import { LANGUAGES, t } from './i18n';
import {
  IconAlert, IconBell, IconBoard, IconBox, IconCheck, IconCog, IconGift, IconHeart, IconInfo, IconList, IconLogout, IconPlay, IconPlus,
  IconShield, IconTruck, IconUser, IconUsers, IconX, Logo,
} from './Icons';
import { getPrefs, setPrefs, type Lang } from './prefs';
import { go, Link } from './router';
import type { StrKey } from './strings';

type NavItem = { route: string; label: StrKey; icon: React.ReactNode; roles: Role[]; count?: 'verify' | 'pickups' | 'users' | 'standby' };
const NAV: NavItem[] = [
  { route: 'donor-dashboard', label: 'n.dashboard', icon: <IconHeart size={20} />, roles: ['DONOR', 'ADMIN'] },
  { route: 'board', label: 'n.board', icon: <IconBoard size={20} />, roles: ['DONOR', 'VOLUNTEER', 'COORDINATOR', 'ADMIN', 'TRANSPORT'] },
  { route: 'command-centre', label: 'n.command', icon: <IconBoard size={20} />, roles: ['COORDINATOR', 'ADMIN'] },
  { route: 'donate', label: 'n.donate', icon: <IconGift size={20} />, roles: ['DONOR', 'ADMIN'] },
  { route: 'my-donations', label: 'n.mine', icon: <IconList size={20} />, roles: ['DONOR', 'ADMIN'], count: 'standby' },
  { route: 'post-need', label: 'n.post', icon: <IconPlus size={20} />, roles: ['VOLUNTEER', 'COORDINATOR', 'ADMIN'] },
  { route: 'verify', label: 'n.verify', icon: <IconShield size={20} />, roles: ['COORDINATOR', 'ADMIN'], count: 'verify' },
  { route: 'zones', label: 'n.zones', icon: <IconAlert size={20} />, roles: ['COORDINATOR', 'ADMIN'] },
  { route: 'standby', label: 'n.standby', icon: <IconBox size={20} />, roles: ['COORDINATOR', 'ADMIN'] },
  { route: 'deliveries', label: 'n.deliveries', icon: <IconCheck size={20} />, roles: ['VOLUNTEER', 'COORDINATOR', 'ADMIN'] },
  { route: 'pickups', label: 'n.pickups', icon: <IconTruck size={20} />, roles: ['TRANSPORT', 'COORDINATOR', 'ADMIN'], count: 'pickups' },
  { route: 'users', label: 'n.users', icon: <IconUsers size={20} />, roles: ['ADMIN'], count: 'users' },
  { route: 'system', label: 'n.system', icon: <IconCog size={20} />, roles: ['COORDINATOR', 'ADMIN'] },
];
export const HOME: Record<Role, string> = { DONOR: 'donor-dashboard', VOLUNTEER: 'post-need', COORDINATOR: 'verify', ADMIN: 'board', TRANSPORT: 'pickups' };
export const ROLE_NAMES: Record<Role, string> = {
  DONOR: 'Donor', VOLUNTEER: 'NGO volunteer', COORDINATOR: 'Relief coordinator', ADMIN: 'Administrator', TRANSPORT: 'Transport partner',
};
export const allowedRoutes = (role: Role) => [...NAV.filter((n) => n.roles.includes(role)).map((n) => n.route), 'account'];
/** Where a message's "open" button leads. */
const LINKS: Record<string, string> = {
  verify: 'verify', 'my-offers': 'my-donations', 'post-need': 'post-need', board: 'board', users: 'users',
  pickups: 'pickups', deliveries: 'deliveries', account: 'account', zones: 'zones', standby: 'standby',
};

export default function Shell({ user, route, demo, online, onLogout, onGuide, children }: {
  user: User; route: string; demo: DemoInfo | null; online: boolean; onLogout: () => void; onGuide: () => void; children: React.ReactNode;
}) {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [toasts, setToasts] = useState<Note[]>([]);
  const [open, setOpen] = useState<'' | 'bell' | 'me'>('');
  const [hiddenUrgent, setHiddenUrgent] = useState('');
  const seen = useRef<number | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  // Reset after the route's new layout is committed, so sticky navigation cannot cover the first control.
  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, [route]);

  // The notification bar asks for news every 12 seconds, and at once after the person saves something.
  useEffect(() => {
    let alive = true;
    const load = () => api<Inbox>('/auth/inbox').then((box) => {
      if (!alive) return;
      const top = box.items.reduce((m, n) => Math.max(m, n.id), 0);
      if (seen.current !== null) {
        const fresh = box.items.filter((n) => n.id > seen.current! && n.kind !== 'URGENT').slice(0, 3);
        if (fresh.length) setToasts((now) => [...fresh, ...now].slice(0, 4));
      }
      seen.current = Math.max(seen.current ?? 0, top);
      setInbox(box);
    }).catch(() => undefined);
    load();
    const timer = window.setInterval(load, 12000);
    window.addEventListener('uc61-changed', load);
    return () => { alive = false; window.clearInterval(timer); window.removeEventListener('uc61-changed', load); };
  }, [user.id]);

  useEffect(() => {
    if (toasts.length === 0) return undefined;
    const timer = window.setTimeout(() => setToasts((now) => now.slice(0, -1)), 9000);
    return () => window.clearTimeout(timer);
  }, [toasts]);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e: MouseEvent) => { if (!anchor.current?.contains(e.target as Node)) setOpen(''); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(''); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const openBell = () => {
    const next = open === 'bell' ? '' : 'bell';
    setOpen(next);
    if (next && inbox && inbox.unread > 0) {
      api('/auth/inbox/read', { method: 'POST' }).then(() => setInbox((b) => (b ? { ...b, unread: 0 } : b))).catch(() => undefined);
    }
  };
  const follow = (n: Note) => {
    setOpen('');
    setToasts((now) => now.filter((x) => x.id !== n.id));
    const to = n.link ? LINKS[n.link] : undefined;
    if (to && allowedRoutes(user.role).includes(to)) go(to);
  };

  const work = inbox?.work;
  const counts = {
    verify: (work?.reviews ?? 0) + (work?.proposals ?? 0) + (work?.locations ?? 0), pickups: work?.pickups ?? 0,
    users: work?.registrations ?? 0, standby: work?.standby ?? 0,
  };
  const items = NAV.filter((n) => n.roles.includes(user.role));
  const urgent = inbox?.urgent ?? [];
  const urgentKey = urgent.map((u) => u.id).join(',');
  const showUrgent = urgent.length > 0 && urgentKey !== hiddenUrgent && route !== 'verify';

  return (
    <div className="app">
      <a className="skip" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById('content')?.focus(); }}>{t('c.skip')}</a>
      <header className="topbar">
        <div className="wrap topbar-in">
          <Link to={HOME[user.role]} className="brand"><Logo size={34} /><strong>Relief<span>Match</span></strong></Link>
          <div className="util" ref={anchor}>
          {demo?.showPassword && <button className="demo-btn" onClick={onGuide}><IconPlay size={15} /> <span className="hide-s">{t('n.demo')}</span></button>}
          <select className="sys hide-s" aria-label={t('c.language')} value={getPrefs().lang} onChange={(e) => setPrefs({ lang: e.target.value as Lang })}>
            {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
          <div className="pop-anchor">
            <button className="bell" id="bell" aria-expanded={open === 'bell'} aria-label={`${t('n.messages')}: ${inbox?.unread ?? 0} new`} onClick={openBell}>
              <IconBell size={20} />{(inbox?.unread ?? 0) > 0 && <span className="count">{inbox!.unread}</span>}
            </button>
            {open === 'bell' && (
              <div className="pop" role="region" aria-label={t('n.messages')}>
                <h3>{t('n.messages')}</h3>
                {(inbox?.items.length ?? 0) === 0 && <p className="muted" style={{ padding: '0 0.6rem 0.6rem' }}>{t('n.noMessages')}</p>}
                {(inbox?.items ?? []).slice(0, 15).map((n) => (
                  <button key={n.id} className={`note${n.unread ? ' unread' : ''}${n.kind === 'URGENT' ? ' urgent' : ''}`} onClick={() => follow(n)}>
                    <i /><span>{n.body}<time>{n.at}</time></span>
                  </button>
                ))}
                <Link to="account" className="menu-item" onClick={() => setOpen('')}>All messages</Link>
              </div>
            )}
          </div>
          <div className="pop-anchor">
            <button id="me" aria-expanded={open === 'me'} onClick={() => setOpen(open === 'me' ? '' : 'me')}>
              <IconUser size={20} /><span className="who"><b>{user.displayName}</b><span>{ROLE_NAMES[user.role]}</span></span>
            </button>
            {open === 'me' && (
              <div className="pop" style={{ width: 260 }}>
                <Link to="account" className="menu-item" onClick={() => setOpen('')}><IconUser size={18} /> {t('n.account')}</Link>
                <Link to="help" className="menu-item" onClick={() => setOpen('')}><IconInfo size={18} /> {t('n.help')}</Link>
                <button className="menu-item" id="sign-out" onClick={onLogout}><IconLogout size={18} /> {t('c.signOut')}</button>
              </div>
            )}
          </div>
          </div>
        </div>
      </header>
      <nav className="rail-nav tabs" aria-label="Main">
        <div className="wrap tabs-in">
          <span className="navigation-caption">{ROLE_NAMES[user.role]}</span>
          {items.map((n) => (
            <Link key={n.route} to={n.route} current={route === n.route}>
              {n.icon}<span>{t(n.label)}</span>
              {n.count && counts[n.count] > 0 && <span className="count" aria-label={`${counts[n.count]} waiting`}>{counts[n.count]}</span>}
            </Link>
          ))}
        </div>
      </nav>
      <div className="main">
        {PREVIEW && <div className="preview-banner">Preview: simulated backend, data resets when the page reloads</div>}
        {!online && <div className="offline" role="alert">{t('c.offline')}</div>}
        <main id="content" tabIndex={-1}>{children}</main>
        <footer className="foot">ReliefMatch v0.8.6 · SurakshaSetu 360 · <Link to="privacy">Test data</Link> · <Link to="accessibility">{t('n.access')}</Link> · <Link to="privacy">{t('n.privacy')}</Link></footer>
      </div>

      {showUrgent && (
        <aside className="urgent-pop" role="alert" aria-labelledby="up-h">
          <h3 id="up-h"><IconAlert size={20} /> {urgent.length === 1 ? 'Urgent need waiting for you' : `${urgent.length} urgent needs waiting for you`}</h3>
          <ul>{urgent.slice(0, 3).map((u) => <li key={u.id}>{u.text} <span className="muted small">· waiting {u.waitingMinutes} min</span></li>)}</ul>
          <div className="row gap">
            <button className="accent" id="urgent-go" onClick={() => { setHiddenUrgent(urgentKey); go('verify'); }}>Review now</button>
            <button onClick={() => setHiddenUrgent(urgentKey)}>Later</button>
          </div>
        </aside>
      )}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((n) => (
          <div className="toast" key={n.id}>
            <span>{n.body}</span>
            <span className="row gap">
              {n.link && LINKS[n.link] && <button className="accent" onClick={() => follow(n)}>Open</button>}
              <button className="ghost" aria-label={t('c.close')} onClick={() => setToasts((now) => now.filter((x) => x.id !== n.id))}><IconX size={16} /></button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
