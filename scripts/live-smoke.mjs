import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const base=process.env.PARIKSHA_BASE_URL??'http://127.0.0.1:8080';
const header=role=>({authorization:'Bearer local-demo-'+role});
const resultPath='/v1/evaluation/result';
async function send(path,{role='candidate',body,method='GET',raw,expected=[200]}={}){
  const headers=header(role);
  if(raw)headers['content-type']='application/octet-stream';
  if(body!==undefined)headers['content-type']='application/json';
  const response=await fetch(base+path,{method,headers,body:raw??(body===undefined?undefined:JSON.stringify(body)),signal:AbortSignal.timeout(5000)});
  const content=await response.text();
  assert.ok(expected.includes(response.status),`HTTP ${response.status} ${path}: ${content.slice(0,300)}`);
  return response.headers.get('content-type')?.includes('application/json')?JSON.parse(content):content;
}
async function until(fn,ready,label){
  const timeout=Date.now()+45_000;
  while(Date.now()<timeout){
    try{const x=await fn();if(ready(x))return x;}catch{}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw new Error('Timed out: '+label);
}
const fee='/v1/exams/demo-exam/applications/demo-0001/fee';
await until(()=>send('/v1/ops/fee-received',{role:'admin'}),x=>typeof x?.received==='boolean','exam operations ready');
const payment=await send(fee,{method:'POST',expected:[200,202]});
if(payment.status==='pending')await until(()=>send(fee,{method:'POST',expected:[200,202]}),x=>x.status==='confirmed','repeat payment');
await until(()=>send('/v1/ops/fee-received',{role:'admin'}),x=>x.received,'payment event arrived through broker');
const allocation=await send('/v1/ops/allocations',{role:'admin',method:'POST',expected:[202]});
assert.equal(allocation.allocated,3);
await until(()=>send('/v1/ops/admit-card'),x=>x.status==='ready','admit worker ready');
assert.match(await send('/v1/ops/admit-card.pdf'),/^%PDF/);
const sheetParts=[Buffer.from('synthetic sheet part alpha'),Buffer.from('synthetic sheet part beta')];
const file=Buffer.concat(sheetParts), hash=createHash('sha256').update(file).digest('hex');
async function ingest(clientKey,stopAndResume){
  const path='/v1/evaluation/uploads';
  const {uploadId}=await send(path,{role:'hub',method:'POST',expected:[201],body:{clientKey,parts:2,bytes:file.length,hash}});
  const session=path+'/'+uploadId;
  await send(session+'/parts/1',{role:'hub',method:'PUT',raw:sheetParts[0]});
  const s=await send(session,{role:'hub'});
  if(stopAndResume&&!s.sheet)assert.ok(s.parts.some(x=>x.part===1));
  await send(session+'/parts/2',{role:'hub',method:'PUT',raw:sheetParts[1]});
  return (await send(session+'/complete',{role:'hub',method:'POST'})).sheetId;
}
assert.equal(await ingest('smoke-1',true),await ingest('smoke-2',false));
const baseline=Array.from({length:150},()=>({correct:['A']}));
const revised=baseline.map((r,i)=>i===0?{correct:['B']}:i===1?{correct:['C']}:i===2?{correct:['C','D']}:i===3?{correct:[],dropped:true}:r);
const sheets=Array.from({length:18},(_,i)=>({
 id:'smoke-sheet-'+i,candidate:'demo-'+String(i+1).padStart(4,'0'),shift:i%3+1,dob:'2000-01-01',
 sha256:i===0?hash:createHash('sha256').update('sheet'+i).digest('hex'),
 answers:Array.from({length:150},(_,q)=>i===0&&q<4?['B','C','D',null][q]:q<i?'A':'B')
}));
for(let version=1;version<=2;version++){
  await send('/v1/evaluation/revisions',{role:'admin',method:'POST',expected:[202],body:{
    sheets,key:{version,byShift:{1:version===1?baseline:revised,2:baseline,3:baseline}},normalization:version,publishAt:'2026-12-05T00:00:00Z'
  }});
  await until(()=>send('/v1/evaluation/revisions/'+version,{role:'admin'}),x=>x.status==='ready','scoring worker revision '+version);
}
const final=await send(resultPath);
assert.equal(final.score.keyVersion,2);
assert.equal(final.changes.previous.key,1);
assert.deepEqual(final.changes.changedQuestions.map(x=>x.question),[1,2,3,4]);
const monitor=await send('/v1/ops/monitoring',{role:'admin'});
assert.ok(monitor.services.every(s=>s.available),'all three API metrics should be available');
assert.equal(monitor.messages.synthetic,true);
const sample=await send('/v1/ops/monitoring/send-test',{role:'admin',method:'POST',body:{channel:'whatsapp',count:3},expected:[202]});
assert.equal(sample.burst.accepted,3);
console.log(JSON.stringify({monitoring:true,syntheticMessagesAccepted:sample.burst.accepted,payment:'confirmed',initialPayment:payment.status,brokerEvent:true,allocated:allocation.allocated,pdfReady:true,
  dedupedSheet:true,normalizedRevision:final.score.keyVersion,changedQuestions:final.changes.changedQuestions.length}));
