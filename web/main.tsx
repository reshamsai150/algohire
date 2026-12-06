import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {Monitor} from './monitor.js';
import {feedback,failure,RequestError,type Feedback,type Action} from './feedback.js';
const roles=['candidate','admin','hub'] as const;
type Role=typeof roles[number];
type Need='standard'|'accessible'|'scribe';
function App(){
  const [role,setRole]=useState<Role>('candidate'),[token,setToken]=useState('');
  const [applicationId,setApplicationId]=useState('demo-0001');
  const [name,setName]=useState('Asha Rao'),[identity,setIdentity]=useState('asha.rao@demo.local'),[dob,setDob]=useState('2000-01-15');
  const [d1,setD1]=useState(1),[d2,setD2]=useState(2),[d3,setD3]=useState(3);
  const [need,setNeed]=useState<Need>('standard'),[waiver,setWaiver]=useState(false);
  const [submittedIdentity,setSubmittedIdentity]=useState<string|null>(null);
  const [appliedWaiver,setAppliedWaiver]=useState(false);
  const [idempotencyKey,setIdempotencyKey]=useState(()=>crypto.randomUUID());
  const [message,setMessage]=useState<Feedback>({headline:'Choose a demo role and sign in.'}),[loading,setLoading]=useState(false);
  const [details,setDetails]=useState('');
  const [monitorTick,setMonitorTick]=useState(0);
  const show=(message:Feedback)=>{setMessage(message);setDetails('');};
  const [file,setFile]=useState<File|null>(null);
  const auth=()=>({Authorization:'Bearer '+token});
  const activeId=applicationId.trim();
  const activeIdValid=/^[a-zA-Z0-9_-]{1,80}$/.test(activeId);
  const feeUrl=`/v1/exams/demo-exam/applications/${encodeURIComponent(activeId)}/fee`;
  const appQuery=`?applicationId=${encodeURIComponent(activeId)}`;
  const distinctDistricts=new Set([d1,d2,d3]).size===3;
  const formValid=Boolean(name.trim()&&identity.trim()&&dob&&distinctDistricts);
  const isLockedForIdentity=submittedIdentity!==null&&submittedIdentity===identity.trim().toLowerCase();
  async function request(path:string, options:RequestInit={}){
    const headers=new Headers(options.headers);
    headers.set('Authorization','Bearer '+token);
    const res=await fetch(path,{...options,headers,signal:AbortSignal.timeout(12000)});
    let detail:unknown;
    try{detail=await res.json();}catch{detail=null;}
    if(!res.ok) throw new RequestError(res.status,detail);
    return detail;
  }
  async function run(action:Action,fn:()=>Promise<unknown>){
    setLoading(true);setDetails('');
    try{
      const data=await fn();setMessage(feedback(action,data));setDetails(data==null?'':JSON.stringify(data,null,2));
    }catch(e){
      setMessage(failure(action,e));
      setDetails(e instanceof RequestError?'HTTP '+e.code+(e.detail?' '+JSON.stringify(e.detail):''):String(e));
    }finally{setLoading(false);setMonitorTick(t=>t+1);}
  }
  async function submitApplication(){
    if(!distinctDistricts)throw new Error('Choose 3 distinct district preferences.');
    const data=await request('/v1/exams/demo-exam/applications',{
      method:'POST',
      headers:{'Content-Type':'application/json','Idempotency-Key':idempotencyKey},
      body:JSON.stringify({name,identity,dob,districts:[d1,d2,d3],need,waiver})
    }) as {application:string;identity:string;waiver:boolean};
    setApplicationId(data.application);
    setSubmittedIdentity(data.identity);
    setAppliedWaiver(data.waiver);
    return data;
  }
  async function upload(){
    if(!file||file.size===0||file.size>1_000_000)throw new Error('Choose a small synthetic file (up to 1 MB).');
    const bytes=new Uint8Array(await file.arrayBuffer());
    const d=await crypto.subtle.digest('SHA-256',bytes);
    const hash=[...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,'0')).join('');
    const url='/v1/evaluation/uploads';
    const created=await request(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientKey:'demo-'+hash,parts:Math.min(2,bytes.length),bytes:bytes.length,hash})}) as {uploadId:string};
    const path=url+'/'+created.uploadId;
    const status=await request(path) as {parts:{part:number}[];expectedParts:number};
    const mid=Math.ceil(bytes.length/2);
    if(!status.parts.some(x=>x.part===1))await request(path+'/parts/1',{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:bytes.slice(0,mid)});
    if(status.expectedParts===2&&!status.parts.some(x=>x.part===2))await request(path+'/parts/2',{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:bytes.slice(mid)});
    return request(path+'/complete',{method:'POST'});
  }
  return <main><p className="kicker">SYNTHETIC DATA ONLY</p><h1>ParikshaHub</h1><p className="intro">Practice portal for the fictional Saptagiri State Recruitment Board.</p>
    <section aria-label="Demo role">
      <label htmlFor="role">Demo role</label>
      <select id="role" value={role} onChange={e=>{setRole(e.currentTarget.value as Role);setToken('');show({headline:'Click Use demo login to continue.'});}}>
        {roles.map(r=><option key={r}>{r}</option>)}
      </select>
      <button type="button" onClick={()=>{setToken('local-demo-'+role);show({headline:'Signed in as '+role+'.',hint:role==='candidate'?'Apply as a new candidate or use preloaded demo-0001.':role==='admin'?'Allocate seats to generate the admit cards.':'Choose a synthetic file to start an upload.'});}}>Use demo login</button>
    </section>
    {token&&role==='candidate'&&<section aria-label="Apply">
      <h2>Apply (new synthetic candidate)</h2>
      <div style={{display:'flex',flexWrap:'wrap',gap:'0.5rem',alignItems:'center',marginBottom:'0.75rem'}}>
        <input aria-label="Candidate name" placeholder="Full name" value={name} onChange={e=>setName(e.currentTarget.value)}/>
        <input aria-label="Unique identity (Email or Govt ID)" placeholder="Email / Govt ID" value={identity} onChange={e=>{
          const next=e.currentTarget.value;
          setIdentity(next);
          setIdempotencyKey(crypto.randomUUID());
          if(submittedIdentity!==null&&next.trim().toLowerCase()!==submittedIdentity){
            setSubmittedIdentity(null);setApplicationId('');setAppliedWaiver(false);
          }
        }}/>
        <input aria-label="Date of birth" type="date" value={dob} onChange={e=>setDob(e.currentTarget.value)}/>
        <label>Pref 1 <select value={d1} onChange={e=>setD1(Number(e.currentTarget.value))}>{[1,2,3].map(n=><option key={n} value={n}>District {n}</option>)}</select></label>
        <label>Pref 2 <select value={d2} onChange={e=>setD2(Number(e.currentTarget.value))}>{[1,2,3].map(n=><option key={n} value={n}>District {n}</option>)}</select></label>
        <label>Pref 3 <select value={d3} onChange={e=>setD3(Number(e.currentTarget.value))}>{[1,2,3].map(n=><option key={n} value={n}>District {n}</option>)}</select></label>
        <select aria-label="Accessibility need" value={need} onChange={e=>setNeed(e.currentTarget.value as Need)}>
          <option value="standard">Standard seat</option>
          <option value="accessible">Ground-floor (accessible)</option>
          <option value="scribe">Scribe required</option>
        </select>
        <label><input type="checkbox" checked={waiver} onChange={e=>setWaiver(e.currentTarget.checked)}/> Fee waiver</label>
        <button type="button" disabled={loading||!formValid||isLockedForIdentity} onClick={()=>void run('apply',submitApplication)}>Submit application</button>
      </div>
      {!distinctDistricts&&<p style={{color:'#b45309',margin:'0 0 0.5rem'}}>Select 3 distinct districts.</p>}
      {activeId&&!activeIdValid&&<p style={{color:'#b45309',margin:'0 0 0.5rem'}}>Active ID may contain only letters, digits, hyphens, or underscores.</p>}
      {isLockedForIdentity&&<p style={{color:'#0f766e',margin:'0 0 0.5rem'}}>Application active for {submittedIdentity} under ID <strong>{applicationId}</strong>. Proceed to Payment below, or click <strong>+ New Application</strong> to register someone else.</p>}
      <div style={{display:'flex',flexWrap:'wrap',gap:'0.5rem',alignItems:'center'}}>
        <label htmlFor="appId">Active ID:</label>
        <input id="appId" placeholder="none (submit form)" value={applicationId} onChange={e=>{setApplicationId(e.currentTarget.value);setAppliedWaiver(false);}}/>
        <button type="button" onClick={()=>{setName('');setIdentity('');setDob('2000-01-15');setWaiver(false);setApplicationId('');setSubmittedIdentity(null);setAppliedWaiver(false);setIdempotencyKey(crypto.randomUUID());show({headline:'Ready for a new candidate application.'});}}>+ New Application</button>
        <button type="button" onClick={()=>{setApplicationId('demo-0001');setAppliedWaiver(false);}}>Reset to demo-0001</button>
      </div>
    </section>}
    {token&&<section aria-label="Actions">
      {role==='candidate'&&<>
        <button disabled={loading||!activeIdValid||appliedWaiver} onClick={()=>void run('payment',()=>request(feeUrl,{method:'POST'}))}>{appliedWaiver?'Fee WAIVED (₹0)':'Pay ₹500 (simulation)'}</button>
        <button disabled={loading||!activeIdValid} onClick={()=>void run('payment',()=>request(feeUrl))}>Payment status</button>
        <button disabled={loading||!activeIdValid} onClick={()=>void run('card',()=>request('/v1/ops/admit-card'+appQuery))}>Admit card status</button>
        <button disabled={loading||!activeIdValid} onClick={()=>void run('pdf',async()=>{
          const res=await fetch('/v1/ops/admit-card.pdf'+appQuery,{headers:auth()});
          if(!res.ok)throw new RequestError(res.status,await res.json().catch(()=>null));
          const href=URL.createObjectURL(await res.blob()),a=document.createElement('a');
          a.href=href;a.download=activeId+'-admit-card.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);
          return null;
        })}>Download PDF</button>
        <button disabled={loading||!activeIdValid} onClick={()=>void run('result',()=>request('/v1/evaluation/result'+appQuery))}>Published result</button>
      </>}
      {role==='admin'&&<>
        <label htmlFor="adminAppId">App ID:</label>
        <input id="adminAppId" value={applicationId} onChange={e=>setApplicationId(e.currentTarget.value)} style={{maxWidth:'11rem'}}/>
        <button disabled={loading} onClick={()=>void run('receipt',()=>request('/v1/ops/fee-received'+appQuery))}>Check fee event</button>
        <button disabled={loading} onClick={()=>void run('allocation',()=>request('/v1/ops/allocations',{method:'POST'}))}>Allocate demo seats</button>
      </>}
      {role==='hub'&&<>
        <label htmlFor="sheet">Synthetic sheet file</label><input type="file" id="sheet" onChange={e=>setFile(e.currentTarget.files?.[0]??null)}/>
        <button disabled={loading||!file} onClick={()=>void run('upload',upload)}>Upload or resume</button>
      </>}
    </section>}
    <section className="result" data-tone={message.tone} aria-live="polite">
      <h2>{loading?'Working…':message.headline}</h2>
      {!loading&&message.hint&&<p>{message.hint}</p>}
      {role==='admin'&&!loading&&details&&<details><summary>Response details</summary><pre>{details}</pre></details>}
    </section>
    {token&&role==='admin'&&<Monitor token={token} refreshKey={monitorTick}/>}
  </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
