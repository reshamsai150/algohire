import {createHash,createHmac,timingSafeEqual,randomUUID} from 'node:crypto';
import express from 'express';
type Channel='sms'|'whatsapp';
type Receipt={channel:Channel;at:number;dropped:boolean;delay:number};
const isChannel=(x:unknown):x is Channel=>x==='sms'||x==='whatsapp';
const counter=()=>({attempted:0,accepted:0,rateLimited:0,duplicateAttempts:0,capacityRejected:0});
export class VendorSimulator{
  settings={smsPerSecond:100,whatsappDelaySeconds:10};
  readonly startedAt:number;
  private readonly totals={sms:counter(),whatsapp:counter()};
  private readonly receipts=new Map<string,Receipt>();
  private second=-1;
  private smsUsed=0;
  constructor(readonly now=Date.now){this.startedAt=now();}
  configure(rate:unknown,delay:unknown){
    if(typeof rate!=='number'||!Number.isInteger(rate)||rate<1||rate>100||
       typeof delay!=='number'||!Number.isInteger(delay)||delay<1||delay>60) return false;
    this.settings={smsPerSecond:rate,whatsappDelaySeconds:delay};return true;
  }
  admit(channel:Channel,key:string,now=this.now()){
    const tally=this.totals[channel],unique=channel+':'+key;
    tally.attempted++;
    if(this.receipts.has(unique)){tally.duplicateAttempts++;return 202;}
    const second=Math.floor(now/1000);
    if(second!==this.second){this.second=second;this.smsUsed=0;}
    if(channel==='sms'&&this.smsUsed>=this.settings.smsPerSecond){tally.rateLimited++;return 429;}
    if(this.receipts.size>=10000){tally.capacityRejected++;return 503;}
    if(channel==='sms')this.smsUsed++;
    const bucket=createHash('sha256').update(unique).digest().readUInt16BE();
    this.receipts.set(unique,{channel,at:now,dropped:channel==='sms'&&bucket<1311,delay:channel==='whatsapp'?this.settings.whatsappDelaySeconds*1000:0});
    tally.accepted++;return 202;
  }
  receipt(channel:Channel,key:string){
    const item=this.receipts.get(channel+':'+key);
    if(!item||item.dropped)return null;
    return {state:this.now()-item.at>=item.delay?'delivered':'pending',acceptedAt:new Date(item.at).toISOString()};
  }
  snapshot(){
    const now=this.now();
    const counts={
      sms:{...this.totals.sms,pending:0,delivered:0,dropped:0},
      whatsapp:{...this.totals.whatsapp,pending:0,delivered:0,dropped:0}
    };
    for(const row of this.receipts.values()){
      if(row.dropped)counts[row.channel].dropped++;
      else if(now-row.at<row.delay)counts[row.channel].pending++;
      else counts[row.channel].delivered++;
    }
    return {settings:{...this.settings,smsDropTargetPercent:2},counts,synthetic:true,
      startedAt:new Date(this.startedAt).toISOString(),measuredAt:new Date(now).toISOString()};
  }
  batch(channel:Channel,count:number){
    // All attempts in one burst share the same window intentionally. This tests
    // per-second saturation without sending anything outside the simulator.
    const at=this.now(),batch=randomUUID();let accepted=0,rateLimited=0,capacityRejected=0;
    for(let i=0;i<count;i++){
      const status=this.admit(channel,batch+'-'+i,at);
      if(status===202)accepted++;
      else if(status===429)rateLimited++;
      else capacityRejected++;
    }
    return {attempted:count,accepted,rateLimited,capacityRejected,channel};
  }
}
const validSecret=(input:string|undefined,secret:string)=>{
  const a=Buffer.from(input??''),b=Buffer.from(secret);
  return a.length===b.length&&b.length>0&&timingSafeEqual(a,b);
};
export function vendorsApp(sim:VendorSimulator,controlsSecret:string,departmentKey:string,departmentDown=false){
  const a=express();
  a.use(express.json({limit:'128kb'}));
  a.get('/health',(_req,res)=>res.json({ok:true,synthetic:true}));
  a.get('/internal/demo/messages',(req,res)=>{
    if(!validSecret(req.header('x-sim-key'),controlsSecret)){res.sendStatus(403);return;}
    res.json(sim.snapshot());
  });
  a.put('/internal/demo/messages/settings',(req,res)=>{
    if(!validSecret(req.header('x-sim-key'),controlsSecret)){res.sendStatus(403);return;}
    if(!sim.configure(req.body?.smsPerSecond,req.body?.whatsappDelaySeconds)){res.status(422).json({error:'Use 1–100 SMS/sec and 1–60 seconds of WhatsApp delay.'});return;}
    res.json(sim.snapshot());
  });
  a.post('/internal/demo/messages/burst',(req,res)=>{
    if(!validSecret(req.header('x-sim-key'),controlsSecret)){res.sendStatus(403);return;}
    const {channel,count}=req.body??{};
    if(!isChannel(channel)||!Number.isInteger(count)||count<1||count>250){res.status(422).json({error:'Choose a channel and 1–250 simulated messages.'});return;}
    res.status(202).json({burst:sim.batch(channel,count),...sim.snapshot()});
  });
  a.post('/vendors/:kind',(req,res)=>{
    const {kind}=req.params,key=req.header('idempotency-key');
    if(!isChannel(kind)||!key||key.length>100){res.sendStatus(400);return;}
    const status=sim.admit(kind,key);
    if(status===429)res.setHeader('Retry-After','1');
    res.status(status).json({accepted:status===202,synthetic:true});
  });
  a.get('/vendors/:kind/receipts/:key',(req,res)=>{
    const {kind,key}=req.params;
    const status=isChannel(kind)?sim.receipt(kind,key):null;
    if(!status){res.sendStatus(404);return;}
    res.status(status.state==='pending'?202:200).json({status:status.state,acceptedAt:status.acceptedAt});
  });
  a.post('/department/events',(req,res)=>{
    if(departmentDown){res.sendStatus(503);return;}
    const raw=JSON.stringify(req.body),provided=req.header('x-event-signature')??'';
    const expected=createHmac('sha256',departmentKey).update(raw).digest();
    if(!/^[a-f0-9]{64}$/i.test(provided)||!timingSafeEqual(expected,Buffer.from(provided,'hex'))){res.sendStatus(401);return;}
    res.status(202).json({received:true,synthetic:true});
  });
  return a;
}
