import express,{type ErrorRequestHandler,type RequestHandler} from 'express';
import type {RedisClientType} from 'redis';
import {authorized,DEMO_CANDIDATE,DEMO_EXAM,type Role} from './demo-auth.js';
import {Operations,sampleCandidates,sampleSlots,slug} from './ops.js';
import {Evaluation} from './evaluation.js';
import {Ingestion,MAX_UPLOAD} from './ingestion.js';
import {Conflict,Missing,isUuid} from './payments.js';
import {monitorTraffic} from './traffic.js';
import {Monitoring} from './monitoring.js';
import {RequestError} from './monitoring-error.js';
const errors:ErrorRequestHandler=(e,_req,res,_next)=>{
  if(e instanceof RequestError){res.status(e.code).json({error:e.message});return;}
  if(e instanceof Conflict){res.status(409).json({error:e.message});return;}
  if(e instanceof Missing){res.status(404).json({error:e.message});return;}
  if(e?.status===413){res.status(413).json({error:'too large'});return;}
  if(e?.status===400||e instanceof TypeError){res.status(400).json({error:'invalid request'});return;}
  if(typeof e?.message==='string'&&/^(infeasible |invalid )/.test(e.message)){res.status(422).json({error:e.message});return;}
  console.error(e);res.status(500).json({error:'internal error'});
};
const role=(who:Role):RequestHandler=>(req,res,next)=>{
  if(authorized(req.header('authorization'),who))next();
  else res.status(403).json({error:'demo role not allowed'});
};
export function operationsApp(ops:Operations,cache?:Pick<RedisClientType,'get'|'set'|'isReady'>){
  const api=express();
  api.disable('x-powered-by');
  api.use(express.json({limit:'2mb'}));
  const traffic=monitorTraffic(api,'exam-operations');
  const monitoring=new Monitoring({payments:process.env.PAYMENTS_INTERNAL_URL,evaluation:process.env.EVALUATION_INTERNAL_URL,
    vendor:process.env.VENDOR_INTERNAL_URL,secret:process.env.SIM_CONTROLS_KEY},traffic);
  api.get('/v1/ops/monitoring',role('admin'),async(_req,res)=>{res.json(await monitoring.overview());});
  api.put('/v1/ops/monitoring/settings',role('admin'),async(req,res)=>{res.json(await monitoring.settings(req.body));});
  api.post('/v1/ops/monitoring/send-test',role('admin'),async(req,res)=>{res.status(202).json(await monitoring.send(req.body));});
  api.get('/health',(_req,res)=>res.json({ok:true,service:'exam-operations'}));
  api.get('/v1/ops/fee-received',role('admin'),async(req,res)=>{
    const raw=typeof req.query.applicationId==='string'?req.query.applicationId.trim():'';
    if(raw&&!slug(raw)){res.status(400).json({error:'invalid applicationId'});return;}
    const candidate=raw||DEMO_CANDIDATE;
    const key='ops:demo:fee-received:'+candidate;
    if(cache?.isReady){
      try{if(await cache.get(key)==='yes'){res.json({received:true});return;}}catch{}
    }
    const received=await ops.demoPaid(candidate);
    if(received&&cache?.isReady)void cache.set(key,'yes',{expiration:{type:'EX',value:30}}).catch(()=>{});
    res.json({received});
  });
  api.post('/v1/ops/allocations',role('admin'),async(req,res)=>{
    const {candidates,slots=sampleSlots}=req.body??{};
    res.status(202).json(candidates?await ops.runAllocation(DEMO_EXAM,candidates,slots):await ops.syncAllocation(DEMO_EXAM,slots));
  });
  api.get('/v1/ops/verify/:code',async(req,res)=>{
    res.set('Cache-Control','no-store').json({valid:isUuid(req.params.code)&&await ops.verify(req.params.code)});
  });
  api.get('/v1/ops/admit-card',role('candidate'),async(req,res)=>{
    const raw=typeof req.query.applicationId==='string'?req.query.applicationId.trim():'';
    if(raw&&!slug(raw)){res.status(400).json({error:'invalid applicationId'});return;}
    const card=await ops.card(DEMO_EXAM,raw||DEMO_CANDIDATE);
    res.json({status:card.object_key?'ready':'queued',revision:card.revision,decision:card.decision});
  });
  api.get('/v1/ops/admit-card.pdf',role('candidate'),async(req,res)=>{
    const raw=typeof req.query.applicationId==='string'?req.query.applicationId.trim():'';
    if(raw&&!slug(raw)){res.status(400).json({error:'invalid applicationId'});return;}
    res.set('Cache-Control','no-store').type('application/pdf').send(await ops.pdf(DEMO_EXAM,raw||DEMO_CANDIDATE));
  });
  api.use(errors);
  return api;
}
export function evaluationApp(evaluation:Evaluation,uploads:Ingestion){
  const api=express();
  api.disable('x-powered-by');
  api.use(express.json({limit:'8mb'}));
  monitorTraffic(api,'evaluation');
  api.get('/health',(_req,res)=>res.json({ok:true,service:'evaluation'}));
  api.post('/v1/evaluation/uploads',role('hub'),async(req,res)=>{
    const {clientKey,parts,bytes,hash}=req.body??{};
    res.status(201).json({uploadId:await uploads.create({hub:'demo-hub',exam:DEMO_EXAM,clientKey,parts,bytes,hash})});
  });
  api.get('/v1/evaluation/uploads/:id',role('hub'),async(req,res)=>{
    if(!isUuid(req.params.id)){res.status(400).end();return;}
    res.json(await uploads.status('demo-hub',req.params.id));
  });
  api.put('/v1/evaluation/uploads/:id/parts/:part',role('hub'),express.raw({type:'application/octet-stream',limit:MAX_UPLOAD}),async(req,res)=>{
    if(!isUuid(req.params.id)||!Buffer.isBuffer(req.body)){res.status(400).end();return;}
    res.json(await uploads.part('demo-hub',req.params.id,Number(req.params.part),req.body));
  });
  api.post('/v1/evaluation/uploads/:id/complete',role('hub'),async(req,res)=>{
    if(!isUuid(req.params.id)){res.status(400).end();return;}
    res.json({sheetId:await uploads.finish('demo-hub',req.params.id)});
  });
  api.post('/v1/evaluation/revisions',role('admin'),async(req,res)=>{
    const {sheets,key,normalization,publishAt=null}=req.body??{};
    res.status(202).json(await evaluation.enqueue(DEMO_EXAM,{sheets,key,normalization},publishAt));
  });
  api.get('/v1/evaluation/revisions/:version',role('admin'),async(req,res)=>{
    const v=Number(req.params.version);
    if(!Number.isSafeInteger(v)||v<1){res.status(400).end();return;}
    res.json(await evaluation.status(DEMO_EXAM,v));
  });
  api.get('/v1/evaluation/result',role('candidate'),async(req,res)=>{
    const candidate=typeof req.query.applicationId==='string'&&req.query.applicationId?req.query.applicationId:DEMO_CANDIDATE;
    res.set('Cache-Control','no-store').json(await evaluation.score(DEMO_EXAM,candidate));
  });
  api.use(errors);
  return api;
}
