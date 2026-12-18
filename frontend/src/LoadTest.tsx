import {useEffect,useState} from 'react';
import {api} from './api';
import {IconDownload} from './Icons';
import {exportCsv} from './Page';
type Run={id:number;startedBy:string;startedAt:string;requests:number;concurrency:number;p95Target:number;successTarget:number;status:string;successes:number|null;failures:number|null;p50:number|null;p95:number|null;p99:number|null;max:number|null;durationMs:number|null;passed:boolean|null;failureDetail:string|null};
type Status={enabled:boolean;running:boolean;runs:Run[]};
const ms=(v:number|null)=>v==null?'—':Math.round(v)+' ms';
export default function LoadTest(){
 const [data,setData]=useState<Status|null>(null),[err,setErr]=useState(''),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false);
 const [requests,setRequests]=useState(1000),[concurrency,setConcurrency]=useState(50),[p95Target,setP95]=useState(2000),[successTarget,setSuccess]=useState(99);
 const load=()=>api<Status>('/admin/load-tests').then(setData).catch(e=>setErr(e.message));
 useEffect(()=>{load();const timer=setInterval(load,2000);return()=>clearInterval(timer)},[]);
 const start=async()=>{setErr('');setBusy(true);try{await api('/admin/load-tests',{method:'POST',body:{requests,concurrency,p95Target,successTarget}});setConfirm(false);load()}catch(e){setErr((e as Error).message)}finally{setBusy(false)}};
 const latest=data?.runs[0];
 return <section className="admin-audit"><div className="audit-head"><div><h2>Capacity & threshold testing</h2><p className="muted small">Actual internal HTTP requests to the read-only public needs endpoint. No donation creation, messages, Google Maps or external services.</p></div><span className={'status '+(data?.enabled?'matched':'review')}>{data?.enabled?'Isolated testing enabled':'Testing disabled'}</span></div>
 {err&&<div className="error">{err}</div>}
 {!data?.enabled&&<div className="notice">Enable only in a separate synthetic test environment using the load-test compose overlay. Live relief operations must not be stress-tested.</div>}
 <div className="card audit-filter"><label>Total requests<input type="number" min={10} max={1000} value={requests} onChange={e=>{setRequests(Number(e.target.value));setConcurrency(c=>Math.min(c,Number(e.target.value)))}}/></label>
 <label>Maximum concurrent<input type="number" min={1} max={requests} value={concurrency} onChange={e=>setConcurrency(Number(e.target.value))}/></label>
 <label>p95 limit (ms)<input type="number" min={100} max={30000} value={p95Target} onChange={e=>setP95(Number(e.target.value))}/></label>
 <label>Success threshold (%)<input type="number" min={1} max={100} step={.1} value={successTarget} onChange={e=>setSuccess(Number(e.target.value))}/></label>
 <button type="button" onClick={()=>{setRequests(1000);setConcurrency(1000);setConfirm(false)}}>1000 concurrent preset</button>
 <button className="primary" type="button" disabled={!data?.enabled||data.running||busy||requests<10||requests>1000||concurrency<1||concurrency>requests||p95Target<100||p95Target>30000||successTarget<1||successTarget>100} onClick={()=>confirm?start():setConfirm(true)}>{data?.running?'Testing…':busy?'Starting…':confirm?'Confirm and run test':'Run threshold test'}</button>
 {confirm&&<button onClick={()=>setConfirm(false)}>Cancel</button>}</div>
 {confirm&&<p className="notice">Confirm this is an isolated test database and no live user activity is running. High concurrency can overwhelm limited Codespaces resources. Start with 50 before trying 1000.</p>}
 {latest&&<div className="card"><div className="row spread gap"><h3>Latest test #{latest.id}</h3><span className={'status '+(latest.passed?'matched':'review')}>{latest.status==='COMPLETE'?(latest.passed?'PASS':'FAIL'):latest.status}</span></div><p>{latest.requests} requests · Up to {latest.concurrency} concurrent · {latest.startedAt} IST</p><div className="command-stats">{[['Successful',latest.successes??'—'],['Failed',latest.failures??'—'],['p50',ms(latest.p50)],['p95',ms(latest.p95)],['p99',ms(latest.p99)],['Max',ms(latest.max)],['Requests/sec',latest.durationMs?Math.round(latest.requests*1000/latest.durationMs):'—']].map(([label,value])=><div key={label}><b>{value}</b><span>{label}</span></div>)}</div><p className="muted small">Pass requires ≥ {latest.successTarget}% successful responses and p95 ≤ {latest.p95Target} ms. This measures one read-only endpoint, not full-site capacity.</p>{latest.failureDetail&&<p className="error">{latest.failureDetail}</p>}</div>}
 {!!data?.runs.length&&<><div className="row spread gap"><h3>Recent test history</h3><button onClick={()=>exportCsv('load-test-results.csv',['Run','Started IST','Admin','Requests','Concurrency','Status','Successes','Failures','p50 ms','p95 ms','p99 ms','Max ms','Duration ms','Passed'],data.runs.map(r=>[r.id,r.startedAt,r.startedBy,r.requests,r.concurrency,r.status,r.successes,r.failures,r.p50,r.p95,r.p99,r.max,r.durationMs,r.passed==null?null:r.passed?'true':'false']))}><IconDownload size={16}/> Export results</button></div><div className="table-wrap"><table><thead><tr><th>Run</th><th>Requests / concurrent</th><th>Successful / failed</th><th>p95</th><th>Result</th></tr></thead><tbody>{data.runs.map(r=><tr key={r.id}><td>#{r.id} · {r.startedAt}</td><td>{r.requests} / {r.concurrency}</td><td>{r.successes??'—'} / {r.failures??'—'}</td><td>{ms(r.p95)}</td><td>{r.status==='COMPLETE'?r.passed?'PASS':'FAIL':r.status}</td></tr>)}</tbody></table></div></>}
 </section>
}
