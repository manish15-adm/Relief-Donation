// Standby stock: items a donor offered that no camp needed at that moment.
// The donor keeps them. When a camp needs the item later, the donor is asked "can you still give this?".
import { useEffect, useState } from 'react';
import { api, type Standby, type StandbyOverview, type User } from './api';
import { DeliveryChoice, deliveryBody, deliveryReady, newDelivery } from './Delivery';
import { t } from './i18n';
import { IconBox, IconCheck, IconClock, IconHeart, IconPin, IconX, ItemBadge } from './Icons';
import { Empty, Page } from './Page';

const fmt = (n: number) => n.toLocaleString('en-IN');

/** One entry of the donor's standby list. When a camp asks for it, the donor answers here. */
export function StandbyCard({ s, user, pickupOn = true, onDone }: { s: Standby; user: User; pickupOn?: boolean; onDone: (message: string) => void }) {
  const [step, setStep] = useState<'ask' | 'how'>('ask');
  const [delivery, setDelivery] = useState(() => newDelivery(user.address ?? '', user.phone ?? ''));
  const [confirmNo, setConfirmNo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const answer = async (yes: boolean) => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ message: string; given: boolean }>(`/standby/${s.id}/answer`, { method: 'POST', body: yes ? { yes: true, ...deliveryBody(delivery) } : { yes: false } });
      onDone(yes ? (r.given ? t('sb.doneYes') : t('sb.doneCovered')) : t('sb.doneNo'));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const no = () => { if (!confirmNo) { setConfirmNo(true); return; } answer(false); };
  const what = `${fmt(s.quantity)} ${s.unit} · ${s.itemName}`;

  if (s.status === 'ASKED') {
    const take = Math.min(s.quantity, s.needRemaining ?? s.quantity);
    return (
      <div className="standby-card asked" data-standby={s.id} role="group" aria-label={s.itemName}>
        <div className="standby-top">
          <ItemBadge code={s.itemCode} size={44} />
          <div>
            <b>{t('sb.askTitle', { camp: s.campName ?? '' })}{s.priority === 'HIGH' && <span className="tag">{t('c.urgent')}</span>}</b>
            <span>{t('sb.askText', { n: fmt(take), unit: s.unit, item: s.itemName })}</span>
            <span className="muted small"><IconPin size={13} /> {s.campAddress}{s.distanceKm != null ? ` · ${s.distanceKm.toFixed(0)} km` : ''} · <IconClock size={13} /> {s.askedAt}</span>
          </div>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
        {step === 'ask' ? (
          <div className="review-actions">
            <button className="primary" data-standby-yes={s.id} disabled={busy} onClick={() => (pickupOn ? setStep('how') : answer(true))}><IconCheck size={16} /> {t('sb.yes')}</button>
            <button data-standby-no={s.id} disabled={busy} onClick={no}><IconX size={16} /> {confirmNo ? t('sb.noConfirm') : t('sb.no')}</button>
          </div>
        ) : (
          <>
            <DeliveryChoice value={delivery} onChange={setDelivery} idPrefix={`sb${s.id}`} />
            <div className="review-actions">
              <button className="primary" data-standby-confirm={s.id} disabled={busy || !deliveryReady(delivery)} onClick={() => answer(true)}>{busy ? t('d.finding') : t('sb.confirm')}</button>
              <button disabled={busy} onClick={() => setStep('ask')}>{t('c.cancel')}</button>
            </div>
          </>
        )}
      </div>
    );
  }
  if (s.status === 'GIVEN') {
    return <div className="standby-card given" data-standby={s.id}><IconHeart size={18} /><span>{t('sb.given', { what })}</span></div>;
  }
  if (s.status === 'WITHDRAWN') return null;
  return (
    <div className="standby-card waiting" data-standby={s.id}>
      <ItemBadge code={s.itemCode} size={34} />
      <div><b>{t('sb.kept', { what })}</b><span className="muted small">{t('sb.keptText')}</span></div>
      {error && <div className="error" role="alert">{error}</div>}
      <button className="link small" data-standby-remove={s.id} disabled={busy} onClick={no}>{confirmNo ? t('sb.noConfirm') : t('sb.remove')}</button>
    </div>
  );
}

/** Coordinator's view: what donors are holding on standby, per item and per donor. */
export function StandbyStock() {
  const [data, setData] = useState<StandbyOverview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = () => api<StandbyOverview>('/standby').then(setData).catch((e) => setError(e.message));
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, []);
  const units = (data?.totals ?? []).reduce((sum, x) => sum + x.quantity, 0);
  const asked = (data?.items ?? []).filter((s) => s.status === 'ASKED').length;
  return (
    <Page title="Standby stock"
      sub="Items donors offered that no camp needed at that moment. The donors keep them. When you verify a need for one of these items, the nearest donors are asked at once whether they can still give."
      aside={(
        <div className="band-stats">
          <div className="band-stat"><b>{fmt(units)}</b><span>units on standby</span></div>
          <div className="band-stat"><b>{asked}</b><span>donors being asked now</span></div>
        </div>
      )}>
      {error && <div className="error" role="alert">{error}</div>}
      {data && data.items.length === 0 && <Empty icon={<IconBox size={34} />} title="Nothing on standby" text="When a donor offers something no camp needs right now, it appears here." />}
      {data && data.totals.length > 0 && (
        <div className="stock-tiles">
          {data.totals.map((x) => (
            <div key={x.itemCode} className="stock-tile" data-stock={x.itemCode}>
              <ItemBadge code={x.itemCode} size={40} />
              <div><b>{fmt(x.quantity)} <small>{x.unit}</small></b><span>{x.itemName}</span>
                <span className="muted small">{x.donors} {x.donors === 1 ? 'donor' : 'donors'}{x.asked > 0 ? ` · ${x.asked} being asked` : ''}</span></div>
            </div>
          ))}
        </div>
      )}
      {data && data.items.length > 0 && (
        <div className="table-wrap" style={{ marginTop: '1.2rem' }}>
          <table>
            <caption className="sr">Standby stock by donor</caption>
            <thead><tr><th>Item</th><th>Quantity</th><th>Donor</th><th>Area</th><th>Offered</th><th>Status</th></tr></thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id}>
                  <td><b>{s.itemName}</b></td><td>{fmt(s.quantity)} {s.unit}</td><td>{s.donorName}</td><td>{s.areaName ?? ''}</td><td>{s.createdAt}</td>
                  <td>{s.status === 'ASKED'
                    ? <span className="pill amber">Asked for {s.campName?.split(' - ')[0]}{s.askedAt ? `, ${s.askedAt}` : ''}</span>
                    : <span className="pill blue">Waiting for a need</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
