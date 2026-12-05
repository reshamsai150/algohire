import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDb,type Database} from './db.js';
import {callbackSignature,GatewayClient,listen,paymentApp,simulatorApp} from './http.js';
import {Fees,SimulatorLedger,type Callback,type Charge} from './payments.js';

export async function scenario1(seed=42,callbackFirst=false){
  const dir=await mkdtemp(join(tmpdir(),'pariksha-payment-'));
  let appDb:Database|undefined, gatewayDb:Database|undefined;
  let api:Awaited<ReturnType<typeof listen>>|undefined, gateway:typeof api;
  const appStore=join(dir,'applications'), gwStore=join(dir,'gateway');
  const appId='app-'+seed;
  const feePath='/v1/exams/test-exam/applications/'+appId+'/fee';
  let now=Date.UTC(2026,11,5,4,30);
  let drop=true;
  const secret=randomUUID(),token='Bearer '+randomUUID();
  const send=async(url:string,body:Callback,sig=true)=>{
    const data=JSON.stringify(body);
    return fetch(url+'/internal/gateway/callback',{method:'POST',headers:{'content-type':'application/json','x-payment-signature':sig?callbackSignature(secret,data):'0'.repeat(64)},body:data});
  };
  const count=async(db:Database,table:'fees'|'gateway_ledger'|'outbox'|'gateway_callbacks') =>
    Number((await db.rows<{count:string}>('SELECT COUNT(*) AS count FROM '+table))[0]!.count);
  try{
    gatewayDb=await openDb('migrations/gateway',{file:gwStore});
    gateway=await listen(simulatorApp(new SimulatorLedger(gatewayDb),()=>{const once=drop;drop=false;return once;}));
    const connectApp=async()=>{
      appDb=await openDb('migrations/payments',{file:appStore});
      api=await listen(paymentApp(new Fees(appDb,new GatewayClient(gateway!.url),()=>now),secret,
        (provided,exam,application)=>provided===token&&exam==='test-exam'&&application===appId));
    };
    await connectApp();
    const first=await fetch(api!.url+feePath,{method:'POST',headers:{authorization:token}});
    assert.equal(first.status,202);
    assert.equal((await first.json()).status,'pending');
    assert.equal(await count(gatewayDb,'gateway_ledger'),1);
    assert.equal(await count(appDb!,'outbox'),0);
    const intent=(await appDb!.rows<{intent:string}>('SELECT intent FROM fees'))[0]!.intent;
    await api!.close(); api=undefined;
    await appDb!.close(); appDb=undefined;
    await connectApp();
    const requestState=async()=> {
      const response=await fetch(api!.url+feePath,{headers:{authorization:token}});
      assert.equal(response.status,200);
      return response.json();
    };
    const receipt=(await gatewayDb.rows<Charge>('SELECT intent,charge,amount,currency FROM gateway_ledger'))[0]!;
    const event:Callback={...receipt,eventId:randomUUID(),status:'success',occurredAt:new Date(now).toISOString()};
    assert.equal((await send(api!.url,event,false)).status,401);
    assert.equal((await send(api!.url,{...event,amount:1})).status,409);
    if(callbackFirst){
      assert.equal((await requestState()).status,'pending');
      assert.equal((await send(api!.url,event)).status,200);
      assert.equal((await requestState()).status,'confirmed');
      assert.equal(await count(appDb!,'outbox'),1);
    }
    // Retries collide intentionally at the HTTP layer after a service/database reopen.
    const retried=await Promise.all(Array.from({length:4},async()=>{
      const reply=await fetch(api!.url+feePath,{method:'POST',headers:{authorization:token}});
      assert.equal(reply.status,200);
      return (await reply.json()).status;
    }));
    assert.ok(retried.every(status=>status==='confirmed'));
    assert.equal((await appDb!.rows<{intent:string}>('SELECT intent FROM fees'))[0]!.intent,intent);
    assert.equal((await send(api!.url,event)).status,200);
    now+=3_600_000;
    assert.equal((await send(api!.url,event)).status,200); // identical callback, one simulated hour late
    assert.equal((await send(api!.url,{...event,status:'failed',eventId:randomUUID()})).status,200);
    const state=await fetch(api!.url+feePath,{headers:{authorization:token}});
    assert.equal((await state.json()).status,'confirmed');
    assert.equal((await fetch(api!.url+feePath.replace(appId,'other'),{headers:{authorization:token}})).status,403);
    const result={seed,firstConfirmation:callbackFirst?'callback':'retry-response',simulatedLateSeconds:3600,gatewayCharges:await count(gatewayDb,'gateway_ledger'),
      applicationFees:await count(appDb!,'fees'),outboxConfirmations:await count(appDb!,'outbox'),
      uniqueCallbackReceipts:await count(appDb!,'gateway_callbacks')};
    assert.equal(result.gatewayCharges,1);assert.equal(result.applicationFees,1);
    assert.equal(result.outboxConfirmations,1);assert.equal(result.uniqueCallbackReceipts,2);
    return result;
  }finally{
    await api?.close(); await gateway?.close();
    await appDb?.close(); await gatewayDb?.close();
    await rm(dir,{recursive:true,force:true});
  }
}
