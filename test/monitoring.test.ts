import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openDb} from '../src/db.js';
import {listen} from '../src/listen.js';
import {LocalObjects} from '../src/objects.js';
import {Operations} from '../src/ops.js';
import {operationsApp} from '../src/services.js';
import {VendorSimulator,vendorsApp} from '../src/vendor-sim.js';

test('admin monitoring measures real traffic, gates simulator access, and enforces counts and limits',async()=>{
  let time=Date.UTC(2026,11,5,7);
  const sim=new VendorSimulator(()=>time);
  const vendor=await listen(vendorsApp(sim,'test-controls-key','sample-department-key'));
  const dir=await mkdtemp(join(tmpdir(),'pariksha-monitor-'));
  const db=await openDb('migrations/operations');
  process.env.VENDOR_INTERNAL_URL=vendor.url;
  process.env.SIM_CONTROLS_KEY='test-controls-key';
  process.env.DEMO_ADMIN_TOKEN='sim-test-admin';
  process.env.DEMO_CANDIDATE_TOKEN='sim-test-candidate';
  const ops=await listen(operationsApp(new Operations(db,new LocalObjects(dir))));
  const endpoint=ops.url+'/v1/ops/monitoring';
  const admin={authorization:'Bearer sim-test-admin','content-type':'application/json'};
  const action=(suffix:string,method:string,body:unknown)=>fetch(endpoint+suffix,{method,headers:admin,body:JSON.stringify(body)});
  try{
    assert.equal((await fetch(endpoint,{headers:{authorization:'Bearer sim-test-candidate'}})).status,403);
    assert.equal((await fetch(vendor.url+'/internal/demo/messages')).status,403);
    assert.equal((await fetch(ops.url+'/v1/ops/fee-received',{headers:admin})).status,200);
    assert.equal((await action('/settings','PUT',{smsPerSecond:101,whatsappDelaySeconds:2})).status,422);
    assert.equal((await action('/settings','PUT',{smsPerSecond:2,whatsappDelaySeconds:2})).status,200);
    const burst=await action('/send-test','POST',{channel:'sms',count:5});
    assert.equal(burst.status,202);
    const payload=await burst.json();
    assert.deepEqual(payload.burst,{attempted:5,accepted:2,rateLimited:3,capacityRejected:0,channel:'sms'});
    assert.equal(payload.counts.sms.delivered+payload.counts.sms.dropped,2);
    assert.equal((await action('/send-test','POST',{channel:'whatsapp',count:3})).status,202);
    let state=await (await fetch(endpoint,{headers:admin})).json();
    assert.equal(state.messages.counts.whatsapp.pending,3);
    assert.equal(state.services.find((s:{service:string})=>s.service==='exam-operations').requests,1);
    time+=2000;
    state=await (await fetch(endpoint,{headers:admin})).json();
    assert.equal(state.messages.counts.whatsapp.pending,0);
    assert.equal(state.messages.counts.whatsapp.delivered,3);
    assert.equal(state.messages.synthetic,true);
  }finally{
    await ops.close();await vendor.close();await db.close();await rm(dir,{recursive:true,force:true});
  }
});
