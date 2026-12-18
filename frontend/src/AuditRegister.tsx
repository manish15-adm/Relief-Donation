import {useEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import {api} from './api';
import {exportCsv,Modal} from './Page';
import {IconDownload,IconShield} from './Icons';
import './audit-register.css';
type Filters={search:string;from:string;to:string};
type Activity={id:number;username:string;action:string;detail:string|null;at:string};
type Snap={allocationId:number;offerId:number;reference:string;donorId:number;donorName:string;donorPhone:string|null;donorOrganisation:string|null;campName:string;campDistrict:string;campAddress:string;receiverName:string|null;receiverRole:string|null;recordedBy:string|null;transportPartner:string|null;handoverBy:string|null;itemName:string;unit:string;quantity:number;deliveryMode:string;offeredAt:string|null;receivedAt:string|null;verification:string;proofAt:string|null;proofHash:string|null};
type Receipt={id:number;source:string;snapshotAt:string;snapshot:string};
type Row=Activity|Receipt;
const initial={search:'',from:'',to:''};
const val=(v:unknown)=>v==null||v===''?'Not recorded':String(v);
function pathFor(kind:string,f:Filters,before?:number){
 const p=new URLSearchParams();if(f.search)p.set('search',f.search);if(f.from)p.set('from',f.from);if(f.to)p.set('to',f.to);if(before!=null)p.set('before',String(before));
 return (kind==='activity'?'/audit':'/admin/receipts')+'?'+p.toString();
}
const snap=(r:Receipt)=>JSON.parse(r.snapshot) as Snap;
export function AuditRegister({kind}:{kind:'activity'|'receipts'}){
 const [draft,setDraft]=useState(initial),[filters,setFilters]=useState(initial),[rows,setRows]=useState<Row[]>([]),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[note,setNote]=useState(''),[selected,setSelected]=useState<Receipt|null>(null),[photo,setPhoto]=useState(''),[photoErr,setPhotoErr]=useState('');
 useEffect(()=>{let live=true;setRows([]);setMore(false);setBusy(true);setErr('');
  api<Row[]>(pathFor(kind,filters)).then(r=>{if(live){setRows(r);setMore(r.length===200)}}).catch(e=>{if(live)setErr(e.message)}).finally(()=>{if(live)setBusy(false)});
  return()=>{live=false}
 },[kind,filters]);
 const loadOlder=async()=>{if(busy||!rows.length)return;setBusy(true);setErr('');try{const x=await api<Row[]>(pathFor(kind,filters,rows[rows.length-1].id));setRows(r=>[...r,...x]);setMore(x.length===200)}catch(e){setErr((e as Error).message)}finally{setBusy(false)}};
 const download=async()=>{if(busy)return;setBusy(true);setErr('');setNote('');
  try{
   const all:Row[]=[];let cursor:number|undefined;
   for(;;){const page=await api<Row[]>(pathFor(kind,filters,cursor));all.push(...page);if(page.length<200)break;cursor=page[page.length-1].id;if(all.length>=50000)throw new Error('More than 50,000 records match. Use a smaller date range to export the complete selection.')}
   if(kind==='activity')exportCsv('website-activity.csv',['ID','When','Account','Action','Detail'],(all as Activity[]).map(r=>[r.id,r.at,r.username,r.action,r.detail]));
   else exportCsv('donation-receipt-register.csv',['Receipt','Donation ID','Donor ID','Giver','Donor phone','Organisation','Item','Quantity','Unit','Camp','Camp district','Camp address','Receiver','Receiver role','Recorded by','Transport partner','Proof submitted by','Delivery mode','Offered at','Received at','Verification','Proof time IST','Photo SHA256','Snapshot source','Snapshot recorded IST'],(all as Receipt[]).map(r=>{const s=snap(r);return [s.reference,s.offerId,s.donorId,s.donorName,s.donorPhone,s.donorOrganisation,s.itemName,s.quantity,s.unit,s.campName,s.campDistrict,s.campAddress,s.receiverName,s.receiverRole,s.recordedBy,s.transportPartner,s.handoverBy,s.deliveryMode,s.offeredAt,s.receivedAt,s.verification,s.proofAt,s.proofHash,r.source,r.snapshotAt]}));
   setNote(all.length+' records exported.');
  }catch(e){setErr((e as Error).message)}finally{setBusy(false)}
 };
 const openProof=async(r:Receipt)=>{setPhoto('');setPhotoErr('');try{const p=await api<{mime:string;dataBase64:string}>('/tracking/'+r.id+'/photo');if(p.mime!=='image/jpeg'&&p.mime!=='image/png')throw new Error('Unsupported proof image');setPhoto('data:'+p.mime+';base64,'+p.dataBase64)}catch(e){setPhotoErr((e as Error).message)}};
 const activity=kind==='activity';
 return <section className="admin-audit">
  <div className="audit-head"><div><h2>{activity?'Website activity log':'Donation receipt register'}</h2><p className="muted small"><IconShield size={14}/> Administrator access only · {activity?'State changes, key accesses and HTTP results. No passwords, PINs, raw location stream or request bodies.':'Completed receipts, giver and receiving-account details, quantities, camp and handover evidence.'}</p></div><button onClick={download} disabled={busy}><IconDownload size={18}/> Export all matching CSV</button></div>
  <form className="audit-filter card" onSubmit={e=>{e.preventDefault();setNote('');setFilters({...draft})}}>
   <label>Search<input placeholder={activity?'Account, event or action':'Reference, item, donor, camp or receiver'} value={draft.search} onChange={e=>setDraft(f=>({...f,search:e.target.value}))}/></label>
   <label>From<input type="date" value={draft.from} onChange={e=>setDraft(f=>({...f,from:e.target.value}))}/></label>
   <label>To<input type="date" min={draft.from||undefined} value={draft.to} onChange={e=>setDraft(f=>({...f,to:e.target.value}))}/></label>
   <button className="primary" disabled={busy}>Apply filters</button>
   <button type="button" onClick={()=>{setDraft(initial);setFilters({...initial});setNote('')}} disabled={busy}>Clear</button>
  </form>
  {err&&<p className="error" role="alert">{err}</p>}{note&&<p className="success" role="status">{note}</p>}{busy&&!rows.length&&<p role="status">Loading records…</p>}
  {!busy&&!rows.length&&!err&&<div className="card empty">No matching records.</div>}
  {activity?<ol className="audit">{(rows as Activity[]).map(r=><li key={r.id}><time>{r.at}</time><span><b>{r.username||'System'}</b> · {r.action.replaceAll('_',' ').toLowerCase()} {r.detail&&<em>· {r.detail}</em>}</span></li>)}</ol>:
   <div className="receipt-grid">{(rows as Receipt[]).map(r=>{const s=snap(r);return <article className="card audit-receipt" key={r.id}><div className="row spread gap"><b>{s.reference}</b><span className="status matched">Received</span></div><h3>{s.quantity.toLocaleString('en-IN')} {s.unit} · {s.itemName}</h3><dl><dt>Giver</dt><dd>{val(s.donorName)}</dd><dt>Received at</dt><dd>{val(s.campName)}</dd><dt>Receiving account</dt><dd>{val(s.receiverName)}</dd><dt>Delivery recorded</dt><dd>{val(s.receivedAt)}</dd><dt>Verification</dt><dd>{s.verification}</dd></dl><button onClick={()=>{setSelected(r);setPhoto('');setPhotoErr('')}}>View receipt details</button></article>})}</div>}
  {more&&<button disabled={busy} onClick={loadOlder}>{busy?'Loading…':'Load older records'}</button>}
  {selected&&createPortal(<Modal title={'Receipt '+snap(selected).reference} wide onClose={()=>setSelected(null)}><div className="audit-detail">
  {(()=>{const s=snap(selected);return <><h3>{s.quantity} {s.unit} · {s.itemName}</h3><dl>{Object.entries({ 'Donation reference':s.offerId,'Donor ID':s.donorId,'Giver':s.donorName,'Donor phone':s.donorPhone,'Organisation':s.donorOrganisation,'Receiving camp':s.campName,'Camp district':s.campDistrict,'Camp address':s.campAddress,'Receiving account':s.receiverName,'Receiving role':s.receiverRole,'Recorded by':s.recordedBy,'Transport partner':s.transportPartner,'Proof submitted by':s.handoverBy,'Method':s.deliveryMode,'Offered at':s.offeredAt,'Received at':s.receivedAt,'Verification':s.verification,'Proof time (IST)':s.proofAt,'Photo SHA-256':s.proofHash,'Snapshot source':selected.source,'Snapshot recorded (IST)':selected.snapshotAt}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{val(v)}</dd></div>)}</dl>
   {selected.source==='LEGACY_BACKFILL'&&<p className="notice">Historical receipt reconstructed from existing records. Unrecorded people or evidence remain unknown; names reflect migration-time data.</p>}
   {s.proofHash&&<button onClick={()=>openProof(selected)}>View recorded handover photograph</button>}
   {photoErr&&<p className="error">{photoErr}</p>}{photo&&<img className="receipt-proof" src={photo} alt="Recorded handover proof"/>}
   </>})()}</div></Modal>,document.body)}
 </section>
}
