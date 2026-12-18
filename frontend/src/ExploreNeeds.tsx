import {useEffect,useState} from 'react';
import {api} from './api';
import {Link} from './router';
import {ModuleVisual} from './ModuleVisual';
import './donor-dashboard.css';
type Need={id:number;campName:string;district:string;itemName:string;unit:string;remaining:number;priority:string};
export default function ExploreNeeds({canDonate,signedIn}:{canDonate:boolean;signedIn:boolean}){
 const [rows,setRows]=useState<Need[]|null>(null),[error,setError]=useState(''),[query,setQuery]=useState(''),[priority,setPriority]=useState('ALL'),[more,setMore]=useState(false),[busy,setBusy]=useState(false);
 const load=async(offset=0)=>{setBusy(true);setError('');try{const result=await api<Need[]>(`/public/needs?offset=${offset}`);setRows(old=>offset?[...(old??[]),...result.filter(r=>!old?.some(x=>x.id===r.id))]:result);setMore(result.length===100)}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 useEffect(()=>{load()},[]);
 const filtered=(rows??[]).filter(n=>(priority==='ALL'||n.priority===priority)&&`${n.itemName} ${n.campName} ${n.district}`.toLowerCase().includes(query.toLowerCase().trim()));
 return <section className="wrap section explore-needs"><div className="explore-hero"><div><h1>Explore relief needs</h1><p className="muted">Browse verified, currently unfilled relief requirements without signing in. Sign in only when you are ready to donate.</p>{(!signedIn||canDonate)&&<Link to={canDonate?'donate':'sign-in'} className="primary">{canDonate?'Donate items':'Sign in to donate'}</Link>}</div><ModuleVisual scene="explore-needs" variant="public"/></div>
 <div className="explore-controls"><label>Search item, camp or district<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search requirements"/></label><label>Priority<select value={priority} onChange={e=>setPriority(e.target.value)}><option value="ALL">All priorities</option><option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option></select></label><button onClick={()=>load()} disabled={busy}>Refresh</button></div>
 {error&&<p className="error" role="alert">{error}</p>}{rows===null&&!error&&<p role="status">Loading requirements…</p>}{rows&&<p className="muted small">{filtered.length} requirements shown{more?' · More available below':''}. Quantities may change as donations are confirmed.</p>}
 <div className="public-need-grid">{filtered.map(n=><article className="card public-need" key={n.id}><div className="dashboard-heading"><span className={`need-priority ${n.priority.toLowerCase()}`}>{n.priority} priority</span><small>{n.district}</small></div><h2>{n.itemName}</h2><b>{n.remaining.toLocaleString('en-IN')} {n.unit} needed</b><p>{n.campName}</p></article>)}</div>
 {rows&&filtered.length===0&&<div className="dashboard-empty">No matching requirements in the loaded list.</div>}{more&&<button disabled={busy} onClick={()=>load(rows?.length??0)}>Load more requirements</button>}
 </section>;
}
