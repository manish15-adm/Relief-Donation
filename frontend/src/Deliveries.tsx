import { TrackingPanel } from './Tracking';
import { useEffect, useState } from 'react';
import { api, PREVIEW, type Delivery, type Partner, type User } from './api';
import { CountUp, reducedMotion } from './anim';
import { IconCheck, IconClock, IconDownload, IconPhone, IconTruck, IconX } from './Icons';
import { DangerTag } from './Danger';
import { zoneOfCampName } from './geo';
import { Empty, exportCsv, Page } from './Page';
import { useZones } from './zones';

const TABS: [string, string][] = [['SCHEDULED', 'Expected'], ['DELIVERED', 'Received'], ['CANCELLED', 'Cancelled']];
const PICKUP_TEXT: Record<string, string> = { REQUESTED: 'pickup requested', ACCEPTED: 'pickup confirmed', PICKED_UP: 'picked up, on the way' };

/** Camp staff confirm when donated goods arrive. A delivery that will not come is freed so the need opens again. */
export default function Deliveries({ user }: { user: User }) {
  const zones = useZones();
  const [status, setStatus] = useState('SCHEDULED');
  const [rows, setRows] = useState<Delivery[]>([]);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [leaving, setLeaving] = useState<number | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const lead = user.role === 'COORDINATOR' || user.role === 'ADMIN';

  const load = () => api<Delivery[]>(`/deliveries?status=${status}`).then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [status]); // eslint-disable-line
  useEffect(() => { if (lead) api<Partner[]>('/admin/partners').then(setPartners).catch(() => undefined); }, [lead]);

  const received = async (id: number) => {
    setError('');
    try {
      await api(`/deliveries/${id}/received`, { method: 'POST' });
      setLeaving(id);
      window.setTimeout(() => { setLeaving(null); load(); }, reducedMotion() ? 0 : 900);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const notArrived = async (id: number) => {
    if (confirming !== id) { setConfirming(id); return; }
    setConfirming(null);
    setError('');
    try {
      await api(`/deliveries/${id}/cancel`, { method: 'POST' });
      setNote('Marked as not arrived. The need is open again and the donor has been told.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const assign = async (id: number, partnerId: string) => {
    if (!partnerId) return;
    setError('');
    try {
      await api(`/pickups/${id}/assign`, { method: 'POST', body: { partnerId: Number(partnerId) } });
      setNote('Transport partner assigned and told.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const download = () => {
    exportCsv(`deliveries-${status.toLowerCase()}.csv`,
      ['Number', 'Slot', 'Camp', 'Item', 'Quantity', 'Unit', 'Donor', 'Donor phone', 'Donor area', 'How', 'Transport partner', 'Status'],
      rows.map((r) => [r.id, r.slotStart ? `${r.slotStart} - ${r.slotEnd}` : '', r.campName, r.itemName, r.quantity, r.unit, r.donorName,
        r.donorPhone, r.donorArea, r.deliveryMode === 'PICKUP' ? 'Pickup' : 'Donor brings it', r.partnerName, r.status]));
    setNote(PREVIEW ? 'The preview cannot save files, so the list was copied. Paste it into Excel.' : 'The list was saved as a CSV file.');
  };

  const slots = new Map<string, Delivery[]>();
  rows.forEach((r) => {
    const key = r.slotStart ? `${r.slotStart} – ${r.slotEnd}` : 'No time set';
    slots.set(key, [...(slots.get(key) ?? []), r]);
  });

  return (
    <Page visualTab={status} title="Deliveries" sub="Donors arrive in these time slots. Mark each delivery when the goods are received; the donor then gets a thank-you."
      aside={<div className="band-stat"><b><CountUp value={rows.length} /></b><span>{status === 'SCHEDULED' ? 'expected' : status === 'DELIVERED' ? 'received' : 'cancelled'}</span></div>}>
      <div className="row spread gap">
        <div className="tabs-inline" role="tablist">
          {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={status === id} data-tab={id} onClick={() => { setStatus(id); setNote(''); }}>{label}</button>)}
        </div>
        {rows.length > 0 && <button onClick={download}><IconDownload size={18} /> Save as CSV</button>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {note && <div className="success" role="status">{note}</div>}
      {rows.length === 0 && <Empty icon={<IconTruck size={34} />} title="Nothing here" text={status === 'SCHEDULED' ? "When a donor's offer is matched to a camp, the delivery shows up here." : 'No deliveries with this status yet.'} />}
      <div className="timeline">
        {[...slots.entries()].map(([slot, list]) => (
          <div className="slot-group" key={slot}>
            <div className="slot-time"><IconClock size={16} /> {slot}</div>
            {list.map((r) => (
              <div className={leaving === r.id ? 'deliv leaving' : 'deliv'} key={r.id} data-delivery={r.id}>
                <div className="deliv-qty"><b>{r.quantity.toLocaleString('en-IN')}</b><span>{r.unit}</span></div>
                <div className="deliv-info">
                  <b>{r.itemName}{r.nearMatch && <> <span className="tag soft">near match for {r.neededItemName}</span></>}</b>
                  <span>to {r.campName}{(() => { const z = zoneOfCampName(r.campName, zones); return z ? <> <DangerTag zone={z} /></> : null; })()}</span>
                  <span className="muted">from {r.donorName}{r.donorArea ? `, ${r.donorArea}` : ''}{r.donorPhone && <> · <IconPhone size={13} /> {r.donorPhone}</>}</span>
                  {r.deliveryMode === 'PICKUP' && (
                    <span><IconTruck size={14} /> {r.partnerName ?? 'No transport partner yet'}{r.pickupStatus ? ` · ${PICKUP_TEXT[r.pickupStatus] ?? r.pickupStatus}` : ''}{r.pickupWhen ? ` · pickup asked for ${r.pickupWhen.replace(' to ', ' – ')}` : ''}</span>
                  )}
                </div>
                <div className="deliv-actions">
                  {status === 'SCHEDULED' && lead && r.deliveryMode === 'PICKUP' && r.pickupStatus !== 'PICKED_UP' && (
                    <select aria-label="Transport partner" value="" onChange={(e) => assign(r.id, e.target.value)} style={{ width: 'auto', margin: 0 }}>
                      <option value="">{r.partnerName ? 'Change partner' : 'Assign partner'}</option>
                      {partners.filter((p) => p.active && p.hasActiveUser !== false && p.id !== r.partnerId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  )}
                  {status === 'SCHEDULED' && (leaving === r.id
                    ? <span className="status matched"><IconCheck size={14} /> Received</span>
                    : (
                      <>
                        <button className="primary" data-received={r.id} onClick={() => received(r.id)}><IconCheck size={16} /> Mark received</button>
                        <button data-missed={r.id} onClick={() => notArrived(r.id)}><IconX size={16} /> {confirming === r.id ? 'Click again to confirm' : 'Did not arrive'}</button>
                      </>
                    ))}
                  {status !== 'SCHEDULED' && <span className={`status ${status === 'DELIVERED' ? 'matched' : 'cancelled'}`}>{status === 'DELIVERED' ? 'Received' : 'Cancelled'}</span>}
                </div>
                {status !== 'CANCELLED' && <TrackingPanel id={r.id} onChanged={load} />}
              </div>
            ))}
          </div>
        ))}
      </div>
    </Page>
  );
}
