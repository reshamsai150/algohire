import React,{useEffect,useState} from 'react';
type Channel='sms'|'whatsapp';
type Traffic={service:string;available:boolean;requests?:number;lastMinute?:number;clientErrors?:number;serverErrors?:number;startedAt?:string};
type Counts={attempted:number;accepted:number;delivered:number;pending:number;dropped:number;rateLimited:number;duplicateAttempts:number;capacityRejected:number};
type Simulator={settings:{smsPerSecond:number;whatsappDelaySeconds:number;smsDropTargetPercent:number};counts:Record<Channel,Counts>;startedAt:string};
type Overview={services:Traffic[];messages:Simulator|null;measuredAt:string};
const url='/v1/ops/monitoring';
const names={applications:'Applications',evaluation:'Evaluation','exam-operations':'Exam Operations'};
const limit=(x:number,min:number,max:number)=>Number.isInteger(x)&&x>=min&&x<=max;

export function Monitor({token,refreshKey=0}:{token:string;refreshKey?:number}){
  const [data,setData]=useState<Overview|null>(null);
  const [rate,setRate]=useState(100),[delay,setDelay]=useState(10);
  const [channel,setChannel]=useState<Channel>('sms'),[count,setCount]=useState(105);
  const [loading,setLoading]=useState(true);
  const [message,setMessage]=useState('');
  async function request<T>(path='',method='GET',body?:unknown,signal?:AbortSignal):Promise<T>{
    const res=await fetch(url+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body),signal:signal??AbortSignal.timeout(7000)});
    const result=await res.json().catch(()=>null);
    if(!res.ok) throw new Error(result?.error??'Monitoring isn’t available (HTTP '+res.status+').');
    if(result===null)throw new Error('Monitoring responded without data.');
    return result as T;
  }
  useEffect(()=>{
    const stop=new AbortController(),timer=setTimeout(()=>stop.abort(),8000);
    request<Overview>('', 'GET',undefined,stop.signal).then(r=>{
      setData(r);if(r.messages){setRate(r.messages.settings.smsPerSecond);setDelay(r.messages.settings.whatsappDelaySeconds);}
      setLoading(false);
    }).catch(err=>{if(!stop.signal.aborted){setMessage(err.message);setLoading(false);}else setLoading(false);});
    return()=>{clearTimeout(timer);stop.abort();};
  },[token,refreshKey]);
  async function perform(run:()=>Promise<string>){
    setLoading(true);
    try {const status=await run();setMessage(status);}
    catch(e){setMessage(e instanceof Error?e.message:'The test could not run.');}
    finally{setLoading(false);}
  }
  function refresh(){return perform(async()=>{
    const latest=await request<Overview>();
    setData(latest);
    if(latest.messages){setRate(latest.messages.settings.smsPerSecond);setDelay(latest.messages.settings.whatsappDelaySeconds);}
    return 'Monitoring updated.';
  });}
  return <section className="monitor" aria-labelledby="monitor-title">
    <div className="monitor-head"><div><p className="kicker">ADMIN · LOCAL DEMO</p><h2 id="monitor-title">Traffic and messaging</h2></div>
    <button disabled={loading} type="button" onClick={()=>void refresh()}>Refresh</button></div>
    <p>Counts are measured from this demo, not estimates of production traffic. They reset when their service restarts.</p>
    {data&&<><h3>API request traffic</h3>
    <div className="table-wrap"><table><thead><tr><th scope="col">Service</th><th scope="col">Total</th><th scope="col">Last 60s</th><th scope="col">4xx</th><th scope="col">5xx</th></tr></thead>
      <tbody>{data.services.map(r=><tr key={r.service}><th scope="row">{names[r.service as keyof typeof names]??r.service}</th>
       {r.available?<><td>{r.requests}</td><td>{r.lastMinute}</td><td>{r.clientErrors}</td><td>{r.serverErrors}</td></>:<td colSpan={4}>Unavailable</td>}
      </tr>)}</tbody></table></div>
    <h3>Simulated notification traffic</h3>
    {!data.messages?<p>The fake vendor service isn’t reachable. Refresh to retry.</p>:<>
      <div className="table-wrap"><table><thead><tr><th scope="col">Channel</th><th scope="col">Attempts</th><th scope="col">Accepted</th><th scope="col">Delivered</th><th scope="col">Pending</th><th scope="col">Dropped</th><th scope="col">Rate limited</th><th scope="col">Duplicate</th><th scope="col">Capacity rejected</th></tr></thead>
      <tbody>{(['sms','whatsapp'] as const).map(c=>{const s=data.messages!.counts[c];return <tr key={c}><th scope="row">{c==='sms'?'SMS':'WhatsApp'}</th>
        <td>{s.attempted}</td><td>{s.accepted}</td><td>{s.delivered}</td><td>{s.pending}</td><td>{s.dropped}</td><td>{s.rateLimited}</td><td>{s.duplicateAttempts}</td><td>{s.capacityRejected}</td>
      </tr>;})}</tbody></table></div>
      <p>At the current limit, SMS can accept at most <strong>{(data.messages.settings.smsPerSecond*1800).toLocaleString('en-IN')}</strong> messages in 30 minutes, before simulated drops. The brief calls for 9 lakh.</p>
      <h3>Simulator settings</h3>
      <div className="monitor-form">
        <label>SMS limit per second<input type="number" min={1} max={100} value={rate} onChange={e=>setRate(e.currentTarget.valueAsNumber||0)}/></label>
        <label>WhatsApp receipt delay (seconds)<input type="number" min={1} max={60} value={delay} onChange={e=>setDelay(e.currentTarget.valueAsNumber||0)}/></label>
        <button disabled={loading||!limit(rate,1,100)||!limit(delay,1,60)} type="button" onClick={()=>void perform(async()=>{
          const messages=await request<Simulator>('/settings','PUT',{smsPerSecond:rate,whatsappDelaySeconds:delay});
          setData(d=>d?{...d,messages}:d);
          return 'Simulator settings saved for this run.';
        })}>Save settings</button>
      </div>
      <h3>Test the limit</h3>
      <div className="monitor-form">
        <label>Channel<select value={channel} onChange={e=>setChannel(e.currentTarget.value as Channel)}><option value="sms">SMS</option><option value="whatsapp">WhatsApp</option></select></label>
        <label>Messages in one test burst<input type="number" min={1} max={250} value={count} onChange={e=>setCount(e.currentTarget.valueAsNumber||0)}/></label>
        <button type="button" disabled={loading||!limit(count,1,250)} onClick={()=>void perform(async()=>{
          const response=await request<Simulator&{burst:{attempted:number;accepted:number;rateLimited:number;capacityRejected:number}}>('/send-test','POST',{channel,count});
          const {burst,...messages}=response;
          setData(d=>d?{...d,messages}:d);
          return `Tested ${burst.attempted} synthetic messages: ${burst.accepted} accepted, ${burst.rateLimited} rate limited, ${burst.capacityRejected} rejected at capacity. Nothing was sent to real numbers.`;
        })}>Run synthetic test</button>
      </div>
    </>}
    </>}
    <p className="monitor-status" aria-live="polite">{loading?'Checking monitoring data…':message}</p>
  </section>;
}
