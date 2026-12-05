import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {openDb, type Database} from '../src/db.js';
import {listen} from '../src/listen.js';
import {Operations} from '../src/ops.js';
import {Evaluation} from '../src/evaluation.js';
import {Ingestion} from '../src/ingestion.js';
import {LocalObjects} from '../src/objects.js';
import {operationsApp,evaluationApp} from '../src/services.js';
import type {Rule,Sheet} from '../src/scoring.js';

test('service integration: fee event, durable admit job, protected PDF, revision and timed publication',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'pariksha-service-'));
  const closables:Array<()=>Promise<void>>=[];
  let opsDb:Database|undefined,evalDb:Database|undefined;
  process.env.DEMO_CANDIDATE_TOKEN='local-test-candidate';process.env.DEMO_ADMIN_TOKEN='local-test-admin';
  process.env.DEMO_HUB_TOKEN='local-test-hub';
  let clock=Date.UTC(2026,11,5,5,0);
  const admin={authorization:'Bearer local-test-admin'},candidate={authorization:'Bearer local-test-candidate'};
  try{
    opsDb=await openDb('migrations/operations');evalDb=await openDb('migrations/evaluation');
    const objects=new LocalObjects(dir);
    const ops=new Operations(opsDb,objects), evaluation=new Evaluation(evalDb,()=>clock);
    const opsWeb=await listen(operationsApp(ops));closables.push(opsWeb.close);
    const evalWeb=await listen(evaluationApp(evaluation,new Ingestion(evalDb,objects)));closables.push(evalWeb.close);
    const paid=()=>fetch(opsWeb.url+'/v1/ops/fee-received',{headers:admin});
    assert.deepEqual(await (await paid()).json(),{received:false});
    const feeEvent='580ec7cc-11c9-48bf-9c12-fd329347be9c';
    await ops.payment('demo-exam','demo-0001',feeEvent);
    await ops.payment('demo-exam','demo-0001',feeEvent);
    assert.deepEqual(await (await paid()).json(),{received:true});
    assert.equal((await fetch(opsWeb.url+'/v1/ops/allocations',{method:'POST',headers:candidate})).status,403);
    for(let i=0;i<2;i++)assert.equal((await fetch(opsWeb.url+'/v1/ops/allocations',{method:'POST',headers:admin})).status,202);
    const jobs=await opsDb.rows<{payload:{exam:string;candidate:string;revision:number}}>('SELECT payload FROM outbox');
    assert.equal(jobs.length,3);
    for(const {payload:p} of jobs)await ops.generate(p.exam,p.candidate,p.revision);
    const job=jobs.find(j=>j.payload.candidate==='demo-0001')!.payload;
    await ops.generate(job.exam,job.candidate,job.revision);
    const qrCode=(await opsDb.rows<{verify_code:string}>("SELECT verify_code FROM cards WHERE candidate='demo-0001'"))[0]!.verify_code;
    assert.deepEqual(await (await fetch(opsWeb.url+'/v1/ops/verify/'+qrCode)).json(),{valid:true});
    assert.deepEqual(await (await fetch(opsWeb.url+'/v1/ops/verify/not-a-qr')).json(),{valid:false});
    const pdf=await fetch(opsWeb.url+'/v1/ops/admit-card.pdf',{headers:candidate});
    assert.equal(pdf.status,200);
    assert.match((await pdf.text()).slice(0,10),/^%PDF/);
    assert.equal((await fetch(opsWeb.url+'/v1/ops/admit-card.pdf',{headers:admin})).status,403);
    const q=(await opsDb.rows<{n:string}>('SELECT COUNT(*) n FROM cards WHERE object_key IS NOT NULL'))[0]!;
    assert.equal(Number(q.n),3);
    const sheets:Sheet[]=Array.from({length:6},(_,i)=>({
      id:'sheet-'+i,candidate:'demo-000'+(i+1),shift:i%3+1,dob:'2000-01-01',
      sha256:createHash('sha256').update(String(i)).digest('hex'),
      answers:Array.from({length:150},(_,q)=>q<i?'A':'B')
    }));
    const a:Rule[]=Array.from({length:150},()=>({correct:['A']}));
    const b:Rule[]=a.map((v,i)=>i===0?{correct:['B']}:v);
    const publishAt=new Date(clock+60_000).toISOString();
    for(let version=1;version<=2;version++){
      const key={version,byShift:{1:version===1?a:b,2:a,3:a}};
      const req=await fetch(evalWeb.url+'/v1/evaluation/revisions',{method:'POST',headers:{...admin,'content-type':'application/json'},
        body:JSON.stringify({key,sheets,normalization:version,publishAt})});
      assert.equal(req.status,202);
      await evaluation.run('demo-exam',version);
      await evaluation.run('demo-exam',version);
    }
    const result=()=>fetch(evalWeb.url+'/v1/evaluation/result',{headers:candidate});
    assert.equal((await result()).status,404);
    clock+=60_000;
    const published=await result();
    assert.equal(published.status,200);
    const body=await published.json();
    assert.equal(body.score.keyVersion,2);assert.equal(body.changes.previous.key,1);
    assert.ok(!('dob' in body.score));
    assert.deepEqual(body.changes.changedQuestions,[{question:1,before:-0.25,after:1}]);
  }finally{
    for(const close of closables)await close();
    await opsDb?.close();await evalDb?.close();await rm(dir,{recursive:true,force:true});
  }
});
