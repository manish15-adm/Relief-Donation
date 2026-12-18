import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type Partner, type Role, type User, type UserRow } from './api';
import { CountUp } from './anim';
import { IconCheck, IconDownload, IconPlus, IconX } from './Icons';
import { exportCsv, Modal, Page } from './Page';
import { ROLE_NAMES } from './Shell';

const SOURCE: Record<string, string> = { SEED: 'starting data', PHONE: 'mobile sign-in', SELF: 'registered', ADMIN: 'added by admin' };

/** Administrator: everyone who can sign in, registrations waiting for approval, adding and switching off accounts. */
export default function Users({ user }: { user: User }) {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [adding, setAdding] = useState(false);
  const [confirmPassword,setConfirmPassword]=useState('');
  const [saving,setSaving]=useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [f, setF] = useState({ username: '', displayName: '', role: 'VOLUNTEER', organisation: '', phone: '', password: '', partnerId: '' });

  const load = () => api<UserRow[]>('/admin/users').then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); api<Partner[]>('/admin/partners').then(setPartners).catch(() => undefined); }, []);

  const call = async (path: string, body: unknown, done: string) => {
    setError('');
    setNote('');
    try {
      await api(path, { method: 'POST', body });
      setNote(done);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if(saving)return;
    setError('');
    if(f.password!==confirmPassword){setError('Passwords do not match.');return;}
    setSaving(true);
    try {
      await api('/admin/users', { method: 'POST', body: { ...f, partnerId: f.partnerId ? Number(f.partnerId) : null } });
      setNote(`${f.displayName} was added and can sign in as ${f.username.toLowerCase()}.`);
      setAdding(false);
      setConfirmPassword('');
      setF({ username: '', displayName: '', role: 'VOLUNTEER', organisation: '', phone: '', password: '', partnerId: '' });
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {setSaving(false)}
  };
  const pending = rows.filter((r) => r.approval === 'PENDING');
  const shown = rows.filter((r) => r.approval !== 'PENDING' && (filter === 'ALL' || r.role === filter));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <Page visualTab={filter} title="Users" sub="Everyone who can sign in. Volunteers, transport partners and coordinators who register themselves wait here for your approval. Donors need no approval."
      aside={(
        <div className="band-stats">
          <div className="band-stat"><b><CountUp value={rows.length} /></b><span>accounts</span></div>
          <div className="band-stat"><b><CountUp value={pending.length} /></b><span>waiting for approval</span></div>
        </div>
      )}>
      {error && !adding && <div className="error" role="alert">{error}</div>}
      {note && <div className="success" role="status"><IconCheck size={18} /> {note}</div>}

      {pending.length > 0 && (
        <section aria-labelledby="pend-h" style={{ marginBottom: '1.4rem' }}>
          <h2 id="pend-h" className="section-title" style={{ marginTop: 0 }}>Waiting for approval</h2>
          <div className="reviews">
            {pending.map((r) => (
              <article className="review" key={r.id} data-pending={r.username}>
                <div className="row spread gap">
                  <div><b>{r.displayName}</b> <span className="muted">({r.username})</span> <span className="tag blue" data-pending-role={r.username}>{ROLE_NAMES[r.role] ?? r.role}</span>
                    <div className="muted small">{r.organisation}{r.partnerName && r.partnerName !== r.organisation ? ` (${r.partnerName})` : ''} · {r.areaName} · phone {r.phone} · registered {r.createdAt}</div></div>
                  <div className="row gap">
                    <button className="primary" data-approve-user={r.username} onClick={() => call(`/admin/users/${r.id}/approval`, { on: true }, `${r.displayName} is approved and can sign in now.`)}><IconCheck size={16} /> Approve</button>
                    <button data-reject-user={r.username} onClick={() => call(`/admin/users/${r.id}/approval`, { on: false }, `${r.displayName}'s registration was rejected.`)}><IconX size={16} /> Reject</button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <div className="row spread gap" style={{ marginBottom: '0.8rem' }}>
        <div className="tabs-inline" role="tablist" style={{ marginBottom: 0 }}>
          {['ALL', 'DONOR', 'VOLUNTEER', 'COORDINATOR', 'TRANSPORT', 'ADMIN'].map((r) => (
            <button key={r} role="tab" aria-selected={filter === r} onClick={() => setFilter(r)}>{r === 'ALL' ? 'All' : ROLE_NAMES[r as Role]}</button>
          ))}
        </div>
        <div className="row gap">
          <button onClick={() => exportCsv('users.csv', ['Name', 'Username', 'Role', 'Organisation', 'Phone', 'Area', 'Created', 'Last sign-in', 'Active'],
            shown.map((r) => [r.displayName, r.username, r.role, r.organisation, r.phone, r.areaName, r.createdAt, r.lastLoginAt, r.active ? 'yes' : 'no']))}><IconDownload size={18} /> Save as CSV</button>
          <button className="primary" id="add-user" onClick={() => { setAdding(true); setConfirmPassword(''); setF(old=>({...old,password:''})); setError(''); }}><IconPlus size={18} /> Create user</button>
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <caption className="sr">User accounts</caption>
          <thead><tr><th>Name</th><th>Role</th><th>Contact</th><th>How created</th><th>Last sign-in</th><th>Can sign in</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} data-user={r.username}>
                <td><b>{r.displayName}</b><span className="sub">{r.username}{r.organisation ? ` · ${r.organisation}` : ''}{r.partnerName ? ` · ${r.partnerName}` : ''}</span></td>
                <td>{ROLE_NAMES[r.role] ?? r.role}{r.role === 'DONOR' && r.offers > 0 && <span className="sub">{r.offers} offers</span>}</td>
                <td>{r.phone ?? <span className="muted">no phone yet</span>}<span className="sub">{r.areaName ?? ''}</span></td>
                <td>{SOURCE[r.createdVia] ?? r.createdVia}<span className="sub">{r.createdAt}</span></td>
                <td>{r.lastLoginAt ?? <span className="muted">never</span>}</td>
                <td>
                  {r.approval === 'REJECTED' ? <span className="status cancelled">Rejected</span> : (
                    <button className="switch" role="switch" aria-checked={r.active} aria-label={`${r.displayName} can sign in`} disabled={r.id === user.id}
                      onClick={() => call(`/admin/users/${r.id}/active`, { on: !r.active }, r.active ? `${r.displayName} was switched off and signed out everywhere.` : `${r.displayName} can sign in again.`)} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding && createPortal(
        <Modal title="Create user" onClose={() => {if(!saving){setAdding(false);setConfirmPassword('');setF(old=>({...old,password:''}))}}}>
          <form onSubmit={add}>
            <div className="form-row">
              <label>Full name<input id="nu-name" value={f.displayName} onChange={set('displayName')} maxLength={60} required /></label>
              <label>Role
                <select id="nu-role" value={f.role} onChange={set('role')}>
                  {(['VOLUNTEER', 'COORDINATOR', 'TRANSPORT', 'ADMIN', 'DONOR'] as Role[]).map((r) => <option key={r} value={r}>{ROLE_NAMES[r]}</option>)}
                </select>
              </label>
            </div>
            <div className="form-row">
              <label>Username<input id="nu-user" value={f.username} onChange={set('username')} maxLength={30} required /></label>
              <label>First password (8 or more characters)<input id="nu-pass" type="password" minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} maxLength={100} required /></label>
            </div>
            <label>Confirm first password<input id="nu-confirm" type="password" minLength={8} autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} required/></label>
            <div className="form-row">
              <label>Organisation<input value={f.organisation} onChange={set('organisation')} maxLength={80} /></label>
              <label>Mobile number<input inputMode="tel" value={f.phone} onChange={set('phone')} maxLength={16} /></label>
            </div>
            {f.role === 'TRANSPORT' && (
              <label>Transport partner
                <select value={f.partnerId} onChange={set('partnerId')} required>
                  <option value="">Choose…</option>
                  {partners.filter(p=>p.active).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </label>
            )}
            {error && <div className="error" role="alert">{error}</div>}
            <div className="modal-foot"><button type="button" disabled={saving} onClick={() => {setAdding(false);setConfirmPassword('');setF(old=>({...old,password:''}))}}>Cancel</button><button className="primary" id="nu-save" disabled={saving}>{saving?'Creating…':'Create user'}</button></div>
          </form>
        </Modal>,document.body
      )}
    </Page>
  );
}
