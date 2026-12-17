import { useEffect, useState } from 'react';
import { api, resetConfig, type User } from './api';
import { IconCheck, IconDownload, IconInfo, IconKey } from './Icons';
import { exportCsv, Page } from './Page';

type AuditRow = { id: number; username: string; action: string; detail: string | null; at: string };
type Health = { backend?: string; database?: string; aiService?: { status?: string; llmConfigured?: boolean } };
type AiStatus = {
  savedInApp: boolean; baseUrl: string; model: string; keySaved: boolean; keyEnding: string; serviceUp: boolean;
  environmentConfigured: boolean;
  usage?: { calls: number; failures: number; averageMs: number; promptTokens: number; completionTokens: number; lastError: string };
};
type Evaluation = {
  offers: number; total: number; correct: number; accuracyPercent: number; targetPercent: number; targetMet: boolean; method: string;
  byLanguage: Record<string, { total: number; correct: number }>; misses: { text: string; expected: string[]; got: string[] }[];
};
type Side = { deliveredUnits: number; unusableUnits: number; unusablePercent: number; highPriorityCoveragePercent: number; allCoveragePercent: number; donorsToldWhere: number };
type Sim = {
  donors: number; offeredUnits: number; today: Side; matched: Side & { redirectedDonors: number; switchedDonors: number; noShowDonors: number };
  reductionPercent: number; targetPercent: number; targetMet: boolean; breakEvenIgnorePercent: number;
  sensitivity: { ignoreRatePercent: number; reductionPercent: number }[];
  repeat: { runs: number; reductionPercents: number[]; averageReductionPercent: number; minReductionPercent: number };
};
type Settings = { features: Record<string, boolean>; googleMapsKeySaved: boolean };
type Message = { id: number; kind: string; body: string; toName: string; toRole: string; phone: string; at: string; read: boolean };

const ACTION_TEXT: Record<string, string> = {
  LOGIN: 'signed in', LOGIN_FAILED: 'failed to sign in', NEED_POSTED: 'posted a need', NEED_VERIFIED: 'verified a need',
  NEED_REJECTED: 'sent a need back', OFFER_MADE: 'made an offer', DELIVERY_RECEIVED: 'received a delivery',
  CAMP_ADDED: 'added a camp location', CAMP_VERIFIED: 'confirmed a camp location', DEMO_RESET: 'reset the demo data',
  DONOR_REGISTERED: 'signed up with a mobile number', VOLUNTEER_REGISTERED: 'registered as a volunteer',
  REGISTRATION_APPROVED: 'approved a registration', REGISTRATION_REJECTED: 'rejected a registration',
  USER_ADDED: 'added a user', USER_SWITCHED_ON: 'switched an account on', USER_SWITCHED_OFF: 'switched an account off',
  PROFILE_UPDATED: 'updated contact details', PASSWORD_CHANGED: 'changed their password', PHOTO_SENT_BACK: 'had a photo sent back',
  NEAR_MATCH_APPROVED: 'approved a near match', NEAR_MATCH_DECLINED: 'declined a near match',
  DELIVERY_CANCELLED: 'cancelled a delivery', DELIVERY_NOT_ARRIVED: 'marked a delivery as not arrived',
  PICKUP_ACCEPT: 'accepted a pickup', PICKUP_PICKED_UP: 'picked up a donation', PICKUP_DECLINE: 'declined a pickup',
  PICKUP_ASSIGNED: 'assigned a pickup', AI_CONNECTION_SAVED: 'saved the AI connection', AI_CONNECTION_REMOVED: 'removed the AI connection',
  AI_ACCURACY_CHECK: 'ran the accuracy check', SIMULATION_RUN: 'ran the simulation', FEATURE_SWITCH: 'changed a feature switch',
  MAP_KEY_SAVED: 'changed the map key',
};
const FEATURES: [string, string, string][] = [
  ['nearMatch', 'Near matches', 'An offered item close to what a camp asked for is held for a coordinator to approve.'],
  ['pickup', 'Pickup by transport partners', 'Donors can ask for their items to be collected.'],
  ['phoneSignIn', 'Donor sign-in with a mobile number', 'Donors sign in with mobile number and year of birth, without a form.'],
  ['volunteerSignup', 'Volunteer registration', 'Volunteers can ask for an account, which an administrator approves.'],
];
const pct = (n: number) => `${Math.round(n * 10) / 10}%`;

export default function Admin({ user }: { user: User }) {
  const admin = user.role === 'ADMIN';
  const tabs: [string, string][] = [['status', 'Status'], ['sim', 'Simulation'], ['ai', 'AI model'],
    ...(admin ? [['settings', 'Settings'], ['messages', 'Messages sent']] as [string, string][] : []), ['audit', 'Audit trail']];
  const [tab, setTab] = useState('status');
  return (
    <Page title="System" sub="Service status, the AI model, the simulation behind the results, settings and the record of who did what.">
      <div className="tabs-inline" role="tablist">
        {tabs.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} data-tab={id} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === 'status' && <Status admin={admin} />}
      {tab === 'sim' && <Simulation />}
      {tab === 'ai' && <AiModel admin={admin} />}
      {tab === 'settings' && admin && <SettingsPanel />}
      {tab === 'messages' && admin && <Messages />}
      {tab === 'audit' && <Audit />}
    </Page>
  );
}

function Status({ admin }: { admin: boolean }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  useEffect(() => { api<Health>('/health').then(setHealth).catch((e) => setError(e.message)); }, []);
  const reset = async () => {
    if (!confirming) { setConfirming(true); return; }
    setConfirming(false);
    try {
      await api('/admin/reset-demo', { method: 'POST' });
      setMessage('Back to the starting data.');
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const up = (v?: string) => !!v && v.toUpperCase().startsWith('UP');
  const services: [string, boolean, string][] = [
    ['Screens and backend', up(health?.backend), health?.backend ?? 'Checking…'],
    ['Database', !!health?.database, health?.database ?? 'Checking…'],
    ['AI service', up(health?.aiService?.status), health?.aiService?.status ?? 'Checking…'],
    ['AI model', !!health?.aiService?.llmConfigured, health?.aiService?.llmConfigured ? 'Connected' : 'Not connected: keyword rules in use'],
  ];
  return (
    <>
      {error && <div className="error" role="alert">{error}</div>}
      {message && <div className="success" role="status">{message}</div>}
      <div className="services">
        {services.map(([name, ok, text]) => (
          <div className="service" key={name}><span className={ok ? 'pulse' : 'pulse amber'} /><div><b>{name}</b><span>{text}</span></div></div>
        ))}
      </div>
      {admin && (
        <div className="reset-box">
          <div><h3>Demonstration rehearsal</h3><p>Removes all needs, offers, deliveries, messages, photos, added camps and every account that was not in the starting data. Settings are kept.</p></div>
          <button id="reset-demo" onClick={reset}>{confirming ? 'Click again to confirm' : 'Reset to the starting data'}</button>
        </div>
      )}
    </>
  );
}

/** The success measure: how many donated items cannot be used, today's way against matching first. */
function Simulation() {
  const [f, setF] = useState({ donors: '400', ignore: '15', switched: '25', noShow: '10' });
  const [sim, setSim] = useState<Sim | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true);
    setError('');
    try {
      setSim(await api<Sim>('/admin/simulation', {
        method: 'POST',
        body: { donors: Number(f.donors), seed: 61, ignoreRatePercent: Number(f.ignore), switchRatePercent: Number(f.switched), noShowRatePercent: Number(f.noShow) },
      }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { run(); }, []); // eslint-disable-line
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '').slice(0, 4) });
  return (
    <div className="grid-2">
      <section className="card">
        <h2>Settings for the run</h2>
        <p className="muted small">Made-up donors, camps and needs. The offers are read by the real classifier and placed by the real matcher.</p>
        <label>Donors<input id="sim-donors" inputMode="numeric" value={f.donors} onChange={set('donors')} /></label>
        <label>Donors who ignore the advice (%)<span className="hint">They bring their items to the nearest camp anyway.</span><input inputMode="numeric" value={f.ignore} onChange={set('ignore')} /></label>
        <label>Donors who come back with something needed (%)<span className="hint">Of those told that their item is not needed.</span><input inputMode="numeric" value={f.switched} onChange={set('switched')} /></label>
        <label>Matched donors who do not turn up (%)<input inputMode="numeric" value={f.noShow} onChange={set('noShow')} /></label>
        {error && <div className="error" role="alert">{error}</div>}
        <button className="primary big" id="sim-run" disabled={busy} onClick={run}>{busy ? 'Running…' : 'Run the simulation'}</button>
      </section>
      <section className="card" aria-live="polite">
        <h2>Result</h2>
        {!sim && <p className="muted">Running…</p>}
        {sim && (
          <>
            <div className="bigfig">
              <div><b id="sim-reduction">{pct(sim.reductionPercent)}</b><span>fewer donated items that cannot be used (target: {sim.targetPercent}% or more)</span></div>
              <div><b>{sim.matched.donorsToldWhere}</b><span>donors told exactly where and when to deliver</span></div>
            </div>
            <p className={sim.targetMet ? 'success' : 'error'}>{sim.targetMet
              ? <><IconCheck size={18} /> Target met in all {sim.repeat.runs} simulated emergencies (lowest: {pct(sim.repeat.minReductionPercent)}).</>
              : <><IconInfo size={18} /> Target not met with these settings (lowest of {sim.repeat.runs} runs: {pct(sim.repeat.minReductionPercent)}).</>}</p>
            <div className="compare">
              <div className="compare-row"><span>Unusable, today's way</span><div className="compare-bar"><i style={{ width: `${sim.today.unusablePercent}%` }} /></div><b>{pct(sim.today.unusablePercent)}</b></div>
              <div className="compare-row"><span>Unusable, with matching</span><div className="compare-bar"><i className="good" style={{ width: `${sim.matched.unusablePercent}%` }} /></div><b>{pct(sim.matched.unusablePercent)}</b></div>
              <div className="compare-row"><span>Urgent needs filled, today's way</span><div className="compare-bar"><i style={{ width: `${sim.today.highPriorityCoveragePercent}%` }} /></div><b>{pct(sim.today.highPriorityCoveragePercent)}</b></div>
              <div className="compare-row"><span>Urgent needs filled, with matching</span><div className="compare-bar"><i className="good" style={{ width: `${sim.matched.highPriorityCoveragePercent}%` }} /></div><b>{pct(sim.matched.highPriorityCoveragePercent)}</b></div>
            </div>
            <dl className="kv">
              <dt>Units sorted at camps</dt><dd>{sim.today.deliveredUnits.toLocaleString('en-IN')} today's way, {sim.matched.deliveredUnits.toLocaleString('en-IN')} with matching</dd>
              <dt>Unusable units volunteers must handle</dt><dd>{sim.today.unusableUnits.toLocaleString('en-IN')} today's way, {sim.matched.unusableUnits.toLocaleString('en-IN')} with matching</dd>
              <dt>Donors told "not needed"</dt><dd>{sim.matched.redirectedDonors}, of whom {sim.matched.switchedDonors} came back with something needed</dd>
              <dt>Matched donors who did not turn up</dt><dd>{sim.matched.noShowDonors}</dd>
              <dt>Each run</dt><dd>{sim.repeat.reductionPercents.map((r) => pct(r)).join(', ')}</dd>
              <dt>Stops meeting the target when</dt><dd>{sim.breakEvenIgnorePercent}% or more of donors ignore the advice</dd>
            </dl>
          </>
        )}
      </section>
    </div>
  );
}

function AiModel({ admin }: { admin: boolean }) {
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [f, setF] = useState({ baseUrl: '', model: '', apiKey: '' });
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);

  const apply = (s: AiStatus) => { setStatus(s); setF({ baseUrl: s.baseUrl, model: s.model, apiKey: '' }); };
  useEffect(() => { if (admin) api<AiStatus>('/admin/ai').then(apply).catch((e) => setError(e.message)); }, [admin]);

  const run = async (name: string, work: () => Promise<void>) => {
    setBusy(name);
    setError('');
    setNote('');
    try { await work(); } catch (err) { setError((err as Error).message); } finally { setBusy(''); }
  };
  const save = () => run('save', async () => { apply(await api<AiStatus>('/admin/ai', { method: 'POST', body: f })); setNote('Saved. Use "Test the connection" to check it.'); });
  const remove = () => run('remove', async () => { apply(await api<AiStatus>('/admin/ai', { method: 'DELETE' })); setNote('The connection was removed. Keyword rules are in use.'); });
  const test = () => run('test', async () => {
    const r = await api<{ ok: boolean; message?: string; ms?: number; model?: string }>('/admin/ai/test', { method: 'POST' });
    if (r.ok) setNote(`The model answered${r.ms ? ` in ${r.ms} ms` : ''}.`); else setError(r.message ?? 'The model did not answer.');
  });
  const evaluate = () => run('evaluate', async () => setEvaluation(await api<Evaluation>('/admin/ai/evaluate', { method: 'POST' })));

  return (
    <div className="grid-2">
      {admin && (
        <section className="card">
          <h2><IconKey size={20} /> Connection to the approved AI model</h2>
          <p className="muted small">With a model connected, offers are read by the model, photos are looked at (and sent back if they do not show relief items), and messages to donors are written by it. Without one, keyword rules do the reading and photos are read from the donor's note.</p>
          <dl className="kv">
            <dt>In use now</dt><dd>{status?.savedInApp ? `${status.model} (saved here)` : status?.environmentConfigured ? 'Model from the server settings' : 'Keyword rules, no model'}</dd>
            {status?.keySaved && <><dt>Key</dt><dd>saved, ends in …{status.keyEnding || '****'}</dd></>}
            {status?.usage && status.usage.calls > 0 && <><dt>Use since start</dt><dd>{status.usage.calls} calls, {status.usage.failures} failed, about {status.usage.averageMs} ms each, {status.usage.promptTokens + status.usage.completionTokens} tokens</dd></>}
            {status?.usage?.lastError && <><dt>Last problem</dt><dd>{status.usage.lastError}</dd></>}
          </dl>
          <label>Service address<span className="hint">From the API instructions. It starts with https://</span><input id="ai-url" value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} placeholder="https://…/v1" maxLength={300} /></label>
          <label>Model name<input id="ai-model" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} maxLength={100} /></label>
          <label>Key<span className="hint">Type or paste it here yourself. It is kept on the server and never shown again. Do not send it by chat or email.{status?.keySaved ? ' Leave empty to keep the saved key.' : ''}</span>
            <input id="ai-key" type="password" autoComplete="off" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} maxLength={500} /></label>
          {error && <div className="error" role="alert">{error}</div>}
          {note && <div className="success" role="status">{note}</div>}
          <div className="row gap">
            <button className="primary" id="ai-save" disabled={!!busy || !f.baseUrl || !f.model} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
            <button disabled={!!busy} onClick={test}>{busy === 'test' ? 'Testing…' : 'Test the connection'}</button>
            {status?.savedInApp && <button disabled={!!busy} onClick={remove}>Remove</button>}
          </div>
        </section>
      )}
      <section className="card">
        <h2>Accuracy check</h2>
        <p className="muted small">Thirty offers in English, Hindi and Gujarati with known answers are read again, by the model if one is connected, otherwise by the keyword rules. The target is 90% or more.</p>
        {!admin && error && <div className="error" role="alert">{error}</div>}
        <button className="primary" id="ai-evaluate" disabled={!!busy} onClick={evaluate}>{busy === 'evaluate' ? 'Checking…' : 'Run the accuracy check'}</button>
        {evaluation && (
          <div aria-live="polite">
            <div className="bigfig">
              <div><b id="ai-accuracy">{pct(evaluation.accuracyPercent)}</b><span>{evaluation.correct} of {evaluation.total} items read correctly, by {evaluation.method === 'llm' ? 'the AI model' : 'keyword rules'}</span></div>
            </div>
            <p className={evaluation.targetMet ? 'success' : 'error'}>{evaluation.targetMet ? <><IconCheck size={18} /> Target met.</> : <><IconInfo size={18} /> Below the 90% target.</>}</p>
            <dl className="kv">
              {Object.entries(evaluation.byLanguage).map(([lang, v]) => (
                <span key={lang} style={{ display: 'contents' }}><dt>{lang === 'en' ? 'English' : lang === 'hi' ? 'Hindi' : 'Gujarati'}</dt><dd>{v.correct} of {v.total}</dd></span>
              ))}
            </dl>
            {evaluation.misses.length > 0 && (
              <><h4>Read wrongly</h4><ul>{evaluation.misses.slice(0, 8).map((m) => <li key={m.text}>“{m.text}”: expected {m.expected.join(', ')}, got {m.got.join(', ') || 'nothing'}</li>)}</ul></>
            )}
            <p className="muted small">The test offers were written alongside the keyword list, so the rules score is an upper bound. Offers from real donors will be harder.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function SettingsPanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [mapKey, setMapKey] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api<Settings>('/admin/settings').then(setSettings).catch((e) => setError(e.message)); }, []);
  const save = async (body: unknown, done: string) => {
    setError('');
    setNote('');
    try {
      setSettings(await api<Settings>('/admin/settings', { method: 'POST', body }));
      resetConfig();
      setNote(done);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <div className="grid-2">
      <section className="card">
        <h2>Feature switches</h2>
        <p className="muted small">Each switch takes effect at once, for everyone, without a new deployment.</p>
        {FEATURES.map(([id, name, text]) => (
          <div className="setting" key={id}>
            <div><b>{name}</b><span>{text}</span></div>
            <button className="switch" role="switch" data-feature={id} aria-checked={settings?.features[id] ?? false} aria-label={name}
              onClick={() => save({ features: { [id]: !settings?.features[id] } }, `${name}: ${settings?.features[id] ? 'off' : 'on'}.`)} />
          </div>
        ))}
        {error && <div className="error" role="alert">{error}</div>}
        {note && <div className="success" role="status">{note}</div>}
      </section>
      <section className="card">
        <h2>Map</h2>
        <p className="muted small">Without a key the app shows a free, zoomable map (OpenStreetMap) and uses Google only for directions and pasted links. With a Google Maps Platform key, every map in the app becomes a Google map. Google needs a billing account for such a key; restrict the key to this site's address.</p>
        <dl className="kv"><dt>In use now</dt><dd>{settings?.googleMapsKeySaved ? 'Google Maps' : 'OpenStreetMap'}</dd></dl>
        <label>Google Maps key<input id="map-key" type="password" autoComplete="off" value={mapKey} onChange={(e) => setMapKey(e.target.value)} maxLength={120} /></label>
        <div className="row gap">
          <button className="primary" disabled={!mapKey} onClick={() => save({ googleMapsKey: mapKey }, 'Map key saved. Open any map to see it.').then(() => setMapKey(''))}>Save the key</button>
          {settings?.googleMapsKeySaved && <button onClick={() => save({ googleMapsKey: '' }, 'Map key removed. The free map is in use.')}>Remove the key</button>}
        </div>
      </section>
    </div>
  );
}

function Messages() {
  const [rows, setRows] = useState<Message[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { api<Message[]>('/admin/messages').then(setRows).catch((e) => setError(e.message)); }, []);
  return (
    <>
      <p className="notice"><IconInfo size={18} /> Messages are shown to people inside the app. No SMS provider is connected in this build; this list is what one would send.</p>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="table-wrap">
        <table>
          <caption className="sr">Messages sent</caption>
          <thead><tr><th>When</th><th>To</th><th>Message</th><th>Read</th></tr></thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}><td style={{ whiteSpace: 'nowrap' }}>{m.at}</td><td><b>{m.toName}</b><span className="sub">{m.toRole.toLowerCase()}{m.phone ? ` · ${m.phone}` : ''}</span></td><td>{m.body}</td>
                <td>{m.read ? 'yes' : 'not yet'}</td></tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="muted">No messages yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Audit() {
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { api<AuditRow[]>('/audit').then(setAudit).catch((e) => setError(e.message)); }, []);
  return (
    <>
      <div className="row spread gap"><p className="muted" style={{ margin: 0 }}>The latest 200 actions. A donor's mobile number is shortened to its last four digits.</p>
        <button onClick={() => exportCsv('audit-trail.csv', ['When', 'Who', 'Action', 'Detail'], audit.map((a) => [a.at, a.username, a.action, a.detail]))}><IconDownload size={18} /> Save as CSV</button></div>
      {error && <div className="error" role="alert">{error}</div>}
      <ol className="audit" style={{ marginTop: '1rem' }}>
        {audit.map((a) => (
          <li key={a.id}>
            <time>{a.at}</time>
            <span><b>{a.username}</b> {ACTION_TEXT[a.action] ?? a.action.toLowerCase().replace(/_/g, ' ')}{a.detail ? <em> · {a.detail}</em> : null}</span>
          </li>
        ))}
      </ol>
    </>
  );
}
