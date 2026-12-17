import { useEffect, useState } from 'react';
import { api, type Partner, type Pickup, type User } from './api';
import { CountUp } from './anim';
import { IconArrow, IconCheck, IconClock, IconPhone, IconPin, IconTruck, IconX } from './Icons';
import { DangerNote } from './Danger';
import { googleMapsUrl, zoneOfCampName } from './geo';
import { useZones } from './zones';
import { Empty, Page } from './Page';

const STEPS: [string, string][] = [['REQUESTED', 'Requested'], ['ACCEPTED', 'Accepted'], ['PICKED_UP', 'Picked up'], ['DELIVERED', 'Received at camp']];

/** For transport and courier partners: pickups to accept, collect and hand over at the camp. */
export default function Pickups({ user }: { user: User }) {
  const [jobs, setJobs] = useState<Pickup[] | null>(null);
  const zones = useZones();
  const [partners, setPartners] = useState<Partner[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const lead = user.role === 'COORDINATOR' || user.role === 'ADMIN';

  const load = () => api<Pickup[]>('/pickups').then(setJobs).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => { if (lead) api<Partner[]>('/admin/partners').then(setPartners).catch(() => undefined); }, [lead]);

  const act = async (id: number, action: string, done: string) => {
    setError('');
    setNote('');
    try {
      await api(`/pickups/${id}/action/${action}`, { method: 'POST' });
      setNote(done);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const assign = async (id: number, partnerId: string) => {
    if (!partnerId) return;
    try {
      await api(`/pickups/${id}/assign`, { method: 'POST', body: { partnerId: Number(partnerId) } });
      setNote('Transport partner assigned and told.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const open = (jobs ?? []).filter((j) => j.status === 'SCHEDULED');
  const done = (jobs ?? []).filter((j) => j.status === 'DELIVERED');

  return (
    <Page title="Pickups" sub={lead ? 'Every pickup and the partner who has it. Assign a partner where none has taken the job.'
      : 'Donors who cannot travel ask for a pickup. Accept the job, collect the items and hand them over at the camp.'}
      aside={(
        <div className="band-stats">
          <div className="band-stat"><b><CountUp value={open.filter((j) => j.pickupStatus === 'REQUESTED').length} /></b><span>waiting for an answer</span></div>
          <div className="band-stat"><b><CountUp value={open.filter((j) => j.pickupStatus !== 'REQUESTED').length} /></b><span>in progress</span></div>
        </div>
      )}>
      {error && <div className="error" role="alert">{error}</div>}
      {note && <div className="success" role="status">{note}</div>}
      {jobs && open.length === 0 && <Empty icon={<IconTruck size={34} />} title="No pickups waiting" text="New pickup requests appear here, and you get a message when one arrives." />}
      {open.map((j) => {
        const at = STEPS.findIndex(([id]) => id === j.pickupStatus);
        return (
          <article key={j.id} className={`job ${j.pickupStatus.toLowerCase()}`} data-job={j.id}>
            <div className="job-head">
              <div><span className="job-code">{j.trackingCode}</span> <b>{j.quantity.toLocaleString('en-IN')} {j.unit} of {j.itemName}</b></div>
              <div className="track" aria-label={`Step: ${STEPS[Math.max(0, at)][1]}`}>
                {STEPS.map(([id, label], i) => <span key={id} className="row" style={{ gap: '0.3rem' }}>{i > 0 && <i className={i <= at ? 'on' : ''} />}<b className={i <= at ? 'on' : ''}>{label}</b></span>)}
              </div>
            </div>
            <div className="legs">
              <div className="leg"><span>Collect from</span><b>{j.donorName}</b><span>{j.pickupAddress}</span>
                {j.pickupWhen && <span className="slot" data-pickup-when={j.id}><IconClock size={14} /> The donor asked for <b>{j.pickupWhen.replace(' to ', ' – ')}</b></span>}
                <span><IconPhone size={14} /> {j.pickupPhone}{j.donorArea ? ` · ${j.donorArea}` : ''}</span></div>
              <IconArrow size={26} />
              <div className="leg"><span>Take to</span><b>{j.campName}</b><span>{j.campAddress}</span>
                <span><IconPhone size={14} /> {j.campContactName ?? 'Camp in-charge'}{j.campContactPhone ? `, ${j.campContactPhone}` : ''}</span>
                <span>The camp expects it {j.slotStart}–{j.slotEnd} · <a href={googleMapsUrl({ lat: j.campLat, lon: j.campLon })} target="_blank" rel="noreferrer"><IconPin size={13} /> Map</a></span></div>
            </div>
            {(() => { const z = zoneOfCampName(j.campName, zones); return z ? <DangerNote zone={z} where={j.campName.split(' - ')[0]} /> : null; })()}
            <div className="row gap spread">
              <span className="muted small">{j.partnerName ? `Partner: ${j.partnerName}` : 'No transport partner has this job yet'}</span>
              <div className="row gap">
                {lead && j.pickupStatus !== 'PICKED_UP' && (
                  <select aria-label="Transport partner" value="" onChange={(e) => assign(j.id, e.target.value)} style={{ width: 'auto', margin: 0 }}>
                    <option value="">{j.partnerName ? 'Change partner' : 'Assign partner'}</option>
                    {partners.filter((p) => p.active && p.id !== j.partnerId).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.openJobs} open)</option>)}
                  </select>
                )}
                {j.partnerId !== null && j.pickupStatus === 'REQUESTED' && <button className="primary" data-accept={j.id} onClick={() => act(j.id, 'accept', `${j.trackingCode} accepted. The donor has been told.`)}><IconCheck size={16} /> Accept</button>}
                {j.partnerId !== null && j.pickupStatus === 'ACCEPTED' && <button className="primary" data-picked={j.id} onClick={() => act(j.id, 'picked-up', `${j.trackingCode} marked as picked up. The donor has been told.`)}><IconTruck size={16} /> Mark picked up</button>}
                {j.partnerId !== null && j.pickupStatus !== 'PICKED_UP' && <button data-decline={j.id} onClick={() => act(j.id, 'decline', `${j.trackingCode} declined. It has gone to another partner or back to the coordinator.`)}><IconX size={16} /> Cannot do it</button>}
                {j.pickupStatus === 'PICKED_UP' && <span className="status review">Hand over at the camp. The camp marks it received.</span>}
              </div>
            </div>
          </article>
        );
      })}
      {done.length > 0 && <h2 className="section-title">Handed over</h2>}
      {done.slice(0, 20).map((j) => (
        <div key={j.id} className="mini done"><IconCheck size={22} /><div><b>{j.trackingCode}: {j.quantity} {j.unit} of {j.itemName}</b><span>{j.donorName} to {j.campName}{j.partnerName ? ` · ${j.partnerName}` : ''}</span></div></div>
      ))}
    </Page>
  );
}
