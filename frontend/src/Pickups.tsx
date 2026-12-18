import { TrackingPanel } from './Tracking';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type Partner, type Pickup, type User } from './api';
import { CountUp } from './anim';
import { IconArrow, IconCheck, IconClock, IconPhone, IconPin, IconTruck, IconX } from './Icons';
import { DangerNote } from './Danger';
import { googleMapsUrl, zoneOfCampName } from './geo';
import { useZones } from './zones';
import { Empty, Modal, Page } from './Page';
import './pickup-dashboard.css';

type NearbyPickup={id:number;trackingCode:string;itemName:string;unit:string;quantity:number;campName:string;district:string;pickupWhen:string|null;assignedToYou:boolean;routeFit:boolean;withinKm:number};
const STEPS: [string, string][] = [['REQUESTED', 'Requested'], ['ACCEPTED', 'Accepted'], ['PICKED_UP', 'Picked up'], ['DELIVERED', 'Received at camp']];

/** For transport and courier partners: pickups to accept, collect and hand over at the camp. */
export default function Pickups({ user }: { user: User }) {
  const [jobs, setJobs] = useState<Pickup[] | null>(null);
  const zones = useZones();
  const [partners, setPartners] = useState<Partner[]>([]);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [nearby,setNearby]=useState<NearbyPickup[]>([]);
  const [nearError,setNearError]=useState('');
  const [claimError,setClaimError]=useState('');
  const [claiming,setClaiming]=useState<number|null>(null);
  const [review,setReview]=useState<NearbyPickup|null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [updated, setUpdated] = useState<Date | null>(null);
  const lead = user.role === 'COORDINATOR' || user.role === 'ADMIN';

  const load = () => {
    setRefreshing(true);
    if(!lead)api<NearbyPickup[]>('/pickups/nearby').then(x=>{setNearby(x);setNearError('')}).catch(e=>setNearError(e.message));
    return api<Pickup[]>('/pickups').then(result=>{setJobs(result);setError('');setUpdated(new Date());})
      .catch((e)=>setError(e.message)).finally(()=>setRefreshing(false));
  };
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
  const claim=async(j:NearbyPickup)=>{
    setClaiming(j.id);setClaimError('');setError('');setNote('');
    try{
      await api('/pickups/'+j.id+'/claim',{method:'POST'});
      setReview(null);setFilter('ACCEPTED');setNote(j.trackingCode+' accepted. Collection address and contact are now available in Accepted pickups.');load();
    }catch(e){setReview(null);setClaimError((e as Error).message);setFilter('NEARBY');load()}
    finally{setClaiming(null)}
  };
  const open = (jobs ?? []).filter((j) => j.status === 'SCHEDULED');
  const done = (jobs ?? []).filter((j) => j.status === 'DELIVERED');
  const visible=open.filter(j=>filter==='ALL'||filter==='UNASSIGNED'&&j.partnerId===null||j.pickupStatus===filter);
  const filters=[['ALL','Open jobs',open.length],['REQUESTED','Waiting',open.filter(j=>j.pickupStatus==='REQUESTED').length],['ACCEPTED','Accepted',open.filter(j=>j.pickupStatus==='ACCEPTED').length],['PICKED_UP','In transit',open.filter(j=>j.pickupStatus==='PICKED_UP').length],...(lead?[['UNASSIGNED','Unassigned',open.filter(j=>j.partnerId===null).length]]:[]),...(!lead?[['NEARBY','Nearby',nearby.length]]:[]),['DELIVERED','Delivered',done.length]] as [string,string,number][];

  return (
    <Page title="Pickups" sub={lead ? 'Every pickup and the partner who has it. Assign a partner where none has taken the job.'
      : 'Donors who cannot travel ask for a pickup. Accept the job, collect the items and hand them over at the camp.'}
      aside={(
        <div className="band-stats">
          <div className="band-stat"><b><CountUp value={open.filter((j) => j.pickupStatus === 'REQUESTED').length} /></b><span>waiting for an answer</span></div>
          <div className="band-stat"><b><CountUp value={open.filter((j) => j.pickupStatus !== 'REQUESTED').length} /></b><span>in progress</span></div>
          <div className="band-stat"><b><CountUp value={done.length} /></b><span>delivered</span></div>
        </div>
      )}>
      {error && <div className="error" role="alert">{error}</div>}
      {note && <div className="success" role="status">{note}</div>}
      <div className="pickup-toolbar">
        <div><b>{lead?'Transport operations':user.organisation||'Assigned transport partner'}</b><small>{updated?'Updated '+updated.toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'}):'Loading pickup requests…'}</small></div>
        <button type="button" onClick={load} disabled={refreshing}>{refreshing?'Refreshing…':'Refresh pickups'}</button>
      </div>
      <div className="pickup-filters" role="group" aria-label="Pickup status">{filters.map(([id,label,count])=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label} <b>{count}</b></button>)}</div>
      {!lead&&user.partnerId===null&&<p className="notice">Your account is not linked to a transport partner. Ask the administrator to link your account.</p>}
      {lead&&partners.length>0&&!partners.some(p=>p.active&&p.hasActiveUser!==false)&&<p className="notice">No active transport company has an approved transport login. Approve or create a linked transport account to assign pickups.</p>}
      {jobs && filter!=='DELIVERED' && filter!=='NEARBY' && visible.length === 0 && <Empty icon={<IconTruck size={34} />} title={filter==='ALL'?'No open pickups':'No pickups with this status'} text={lead?'Confirmed pickup donations appear here. Near matches appear only after approval.':'Only pickups assigned to your company appear here. Confirmed pickup donations are dispatched automatically; a coordinator can reassign jobs.'} />}
      {filter!=='DELIVERED'&&filter!=='NEARBY'&&visible.map((j) => {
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
                    {partners.filter((p) => p.active && p.hasActiveUser !== false && p.id !== j.partnerId).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.openJobs} open)</option>)}
                  </select>
                )}
                {j.partnerId !== null && j.pickupStatus === 'REQUESTED' && <button className="primary" data-accept={j.id} onClick={() => act(j.id, 'accept', `${j.trackingCode} accepted. The donor has been told.`)}><IconCheck size={16} /> Accept</button>}
                {j.partnerId !== null && j.pickupStatus === 'ACCEPTED' && <button className="primary" data-picked={j.id} onClick={() => act(j.id, 'picked-up', `${j.trackingCode} marked as picked up. The donor has been told.`)}><IconTruck size={16} /> Mark picked up</button>}
                {j.partnerId !== null && j.pickupStatus !== 'PICKED_UP' && <button data-decline={j.id} onClick={() => act(j.id, 'decline', `${j.trackingCode} declined. It has gone to another partner or back to the coordinator.`)}><IconX size={16} /> Cannot do it</button>}
                {j.pickupStatus === 'PICKED_UP' && <span className="status review">Hand over at the camp. The camp marks it received.</span>}
              </div>
            </div>
            <TrackingPanel id={j.id} onChanged={load} />
          </article>
        );
      })}
      {filter==='NEARBY'&&<section className="nearby-pickups">
        <h2>Extra pickups near you or your planned route</h2>
        <p className="muted small">Based on your saved service location (within 50 km) or an accepted pickup for the same camp and day (within 25 km). Approximate straight-line distances, not road routes. Confirm pickup time and vehicle space before accepting.</p>
        {(claimError||nearError)&&<p className="error" role="alert">{claimError||nearError}</p>}
        {nearby.length===0&&!nearError&&<Empty icon={<IconTruck size={32}/>} title="No nearby pickups available" text="New confirmed requests appear here. Update your saved service location in My account."/>}
        <div className="nearby-grid">{nearby.map(j=><article className="card nearby-card" key={j.id}>
          <div className="row spread gap"><b>{j.quantity.toLocaleString('en-IN')} {j.unit} · {j.itemName}</b><span className={'status '+(j.routeFit?'matched':'review')}>{j.routeFit?'Same camp & day':'Nearby'}</span></div>
          <p><IconPin size={16}/> Within about {j.withinKm} km {j.routeFit?'of an existing pickup':'of your saved location'}</p>
          <p><b>Deliver to:</b> {j.campName}, {j.district}</p><p><IconClock size={16}/> {j.pickupWhen||'Arrange with donor after accepting'}</p>
          <button className="primary" onClick={()=>setReview(j)} disabled={claiming!==null}>Review & accept pickup</button>
        </article>)}</div>
      </section>}
      {filter!=='NEARBY'&&!lead&&nearby.length>0&&<button type="button" className="nearby-shortcut" onClick={()=>setFilter('NEARBY')}><IconPin size={18}/> {nearby.length} nearby pickups available — view opportunities</button>}
      {review&&createPortal(<Modal title="Accept nearby pickup" onClose={()=>{if(claiming===null)setReview(null)}}>
        <div className="nearby-review"><h3>{review.quantity} {review.unit} · {review.itemName}</h3><p><b>Destination:</b> {review.campName}</p><p><b>Pickup window:</b> {review.pickupWhen||'Arrange with donor'}</p><p>Confirm that your vehicle has room and you can collect within the requested window. The donor will be notified and private collection details will become available after acceptance.</p>
        <div className="modal-foot"><button onClick={()=>setReview(null)} disabled={claiming!==null}>Cancel</button><button className="primary" disabled={claiming!==null} onClick={()=>claim(review)}>{claiming!==null?'Accepting…':'Confirm pickup'}</button></div></div>
      </Modal>,document.body)}
      {filter==='DELIVERED' && !done.length && <Empty icon={<IconCheck size={34}/>} title="No completed pickups" text="Camp-confirmed deliveries appear here." />}
      {filter==='DELIVERED' && done.length > 0 && <h2 className="section-title">Handed over</h2>}
      {filter==='DELIVERED' && done.slice(0, 20).map((j) => (
        <div key={j.id} className="mini done"><IconCheck size={22} /><div><b>{j.trackingCode}: {j.quantity} {j.unit} of {j.itemName}</b><span>{j.donorName} to {j.campName}{j.partnerName ? ` · ${j.partnerName}` : ''}</span></div></div>
      ))}
    </Page>
  );
}
