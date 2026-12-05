import {createHmac,timingSafeEqual} from 'node:crypto';
import express,{type Express,type ErrorRequestHandler} from 'express';
import {monitorTraffic} from './traffic.js';
import {listen as netListen} from './listen.js';
import {Applications,Conflict,Missing,TransportUnknown,isUuid,FEE_PAISE,type Callback,type Charge,type Gateway,Fees,SimulatorLedger} from './payments.js';

export const callbackSignature=(secret:string,body:string|Buffer)=>createHmac('sha256',secret).update(body).digest('hex');
const handled:ErrorRequestHandler=(error,_req,res,_next)=>{
  if(error instanceof Conflict){res.status(409).json({error:error.message});return;}
  if(error instanceof Missing){res.status(404).json({error:error.message});return;}
  if(error?.status===400){res.status(400).json({error:'invalid JSON'});return;}
  if(error?.status===413){res.status(413).json({error:'request too large'});return;}
  console.error(error);
  res.status(500).json({error:'internal error'});
};

export function simulatorApp(ledger:SimulatorLedger, dropResponse:()=>boolean=()=>false):Express {
  const app=express();
  app.disable('x-powered-by');
  app.use(express.json({limit:'16kb'}));
  app.get('/health',(_req,res)=>res.json({ok:true,mode:'fake-gateway'}));
  app.post('/sim/charges',async(req,res)=>{
    const intent=req.header('Idempotency-Key');
    const amount=req.body?.amount;
    if(!isUuid(intent)||amount!==FEE_PAISE||req.body?.currency!=='INR'){
      res.status(400).json({error:'valid idempotency key and exam fee required'}); return;
    }
    const charge=await ledger.charge(intent,amount);
    if(dropResponse()){res.socket?.destroy();return;}
    res.json(charge);
  });
  app.get('/sim/charges/:intent',async(req,res)=>{
    if(!isUuid(req.params.intent)){res.status(400).json({error:'invalid intent'});return;}
    const charge=await ledger.read(req.params.intent);
    if(!charge){res.status(404).end();return;}
    res.json(charge);
  });
  app.use(handled);
  return app;
}
export class GatewayClient implements Gateway{
  constructor(readonly url:string,readonly timeoutMs=2000){}
  async charge(intent:string,amount:number):Promise<Charge>{
    let reply:Response;
    try {
      reply=await fetch(this.url+'/sim/charges',{
        method:'POST',headers:{'content-type':'application/json','idempotency-key':intent},
        body:JSON.stringify({amount,currency:'INR'}),signal:AbortSignal.timeout(this.timeoutMs)
      });
    } catch {
      throw new TransportUnknown('gateway connection lost or timed out');
    }
    if(reply.status>=500) throw new TransportUnknown('gateway could not confirm the outcome');
    if(!reply.ok) throw new Conflict('gateway rejected fee terms');
    let c:Charge;
    try {c=await reply.json() as Charge;} catch {throw new TransportUnknown('incomplete gateway response');}
    if(!isUuid(c.intent)||!isUuid(c.charge)||c.amount!==amount||c.currency!=='INR') throw new Conflict('invalid gateway receipt');
    return c;
  }
}
const nameOk=(x:string)=>/^[a-zA-Z0-9_-]{1,80}$/.test(x);
export function paymentApp(fees:Fees,signatureSecret:string,authorize:(bearer:string|undefined,exam:string,application:string)=>boolean,applications?:Applications):Express{
  const app=express();
  app.disable('x-powered-by');
  monitorTraffic(app,'applications');
  app.get('/health',(_req,res)=>res.json({ok:true,service:'applications'}));
  if(applications){
    app.post('/v1/exams/:exam/applications',express.json({limit:'16kb'}),async(req,res)=>{
      const {exam}=req.params;
      if(!nameOk(exam)){res.status(400).end();return;}
      if(!authorize(req.header('authorization'),exam,'new')){res.status(403).end();return;}
      const record=await applications.submit(exam,req.body);
      res.status(record.existing?200:201).json(record);
    });
    app.get('/v1/exams/:exam/applications/:application',async(req,res)=>{
      const {exam,application}=req.params;
      if(!nameOk(exam)||!nameOk(application)){res.status(400).end();return;}
      if(!authorize(req.header('authorization'),exam,application)){res.status(403).end();return;}
      const record=await applications.find(exam,application);
      if(!record){res.status(404).end();return;}
      res.json(record);
    });
  }
  app.post('/internal/gateway/callback',express.raw({type:'application/json',limit:'16kb'}),async(req,res)=>{
    const input=req.body;
    const signature=req.header('x-payment-signature')??'';
    if(!Buffer.isBuffer(input)||!/^[a-f0-9]{64}$/.test(signature)||
       !timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(callbackSignature(signatureSecret,input),'hex'))){
      res.status(401).json({error:'invalid callback signature'});return;
    }
    let c:Callback;
    try {c=JSON.parse(input.toString());} catch {res.status(400).json({error:'invalid callback'});return;}
    if(!c||!isUuid(c.eventId)||!isUuid(c.intent)||!isUuid(c.charge)||!Number.isInteger(c.amount)||
       c.currency!=='INR'||!['success','failed'].includes(c.status)||!Number.isFinite(Date.parse(c.occurredAt))){
      res.status(400).json({error:'invalid callback'});return;
    }
    const fee=await fees.reconcile(c,c);
    res.json({status:fee.status});
  });
  const route='/v1/exams/:exam/applications/:application/fee';
  app.get(route,async(req,res)=>{
    const {exam,application}=req.params;
    if(!nameOk(exam)||!nameOk(application)){res.status(400).end();return;}
    if(!authorize(req.header('authorization'),exam,application)){res.status(403).end();return;}
    const fee=await fees.find(exam,application);
    if(!fee){res.status(404).end();return;}
    res.json({status:fee.status,amount:fee.amount,currency:'INR'});
  });
  app.post(route,async(req,res)=>{
    const {exam,application}=req.params;
    if(!nameOk(exam)||!nameOk(application)){res.status(400).end();return;}
    if(!authorize(req.header('authorization'),exam,application)){res.status(403).end();return;}
    const fee=await fees.begin(exam,application);
    res.status(fee.status==='pending'?202:200).json({status:fee.status,amount:fee.amount,currency:'INR'});
  });
  app.use(handled);
  return app;
}
export {netListen as listen};
