import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cardKey,demoCard,renderCard} from './admit.js';
import {LocalObjects,sha256} from './objects.js';
import {Ingestion} from './ingestion.js';
import {openDb,type Database} from './db.js';

export async function scenario4(seed=42,total=120){
  const dir=await mkdtemp(join(tmpdir(),'pariksha-cards-'));
  let first:ReturnType<typeof spawn>|undefined, second:typeof first;
  const args=['--import','tsx','src/card-demo-worker.ts',dir,String(total),String(seed)];
  const half=Math.floor(total/2);
  try{
    first=spawn(process.execPath,[...args,String(half)],{stdio:['ignore','pipe','pipe']});
    const exit1=once(first,'exit');
    const started=once(first.stdout!,'data');
    const firstSignal=await Promise.race([started,exit1.then(()=>{throw new Error('initial PDF worker exited before halfway');})]);
    assert.match(String(firstSignal[0]),/halfway/);
    assert.ok(first.kill('SIGKILL'));
    const [,reason]=await exit1;assert.equal(reason,'SIGKILL');
    assert.equal((await readdir(join(dir,'cards'))).length,half);
    const child=spawn(process.execPath,args,{stdio:['ignore','pipe','pipe']});
    second=child;
    let stdout='',stderr='';
    child.stdout.on('data',chunk=>stdout+=String(chunk));
    child.stderr.on('data',chunk=>stderr+=String(chunk));
    const [code]=await once(child,'close');
    assert.equal(code,0,stderr);
    assert.deepEqual(JSON.parse(stdout),{created:total-half});
    const store=new LocalObjects(dir);
    assert.equal((await readdir(join(dir,'cards'),{recursive:true})).length,total*2);
    for(let i=0;i<total;i++){
      const c=demoCard(i,seed);
      assert.deepEqual(await store.get(cardKey(c)),renderCard(c));
    }
    return {seed,cards:total,killedAt:half,createdAfterRestart:total-half,workerExitSignal:reason};
  }finally{
    first?.kill();second?.kill();await rm(dir,{recursive:true,force:true});
  }
}

export async function scenario7(seed=42){
  const dir=await mkdtemp(join(tmpdir(),'pariksha-ingestion-'));
  let db:Database|undefined;
  try{
    const storage=new LocalObjects(join(dir,'objects'));
    const open=()=>openDb('migrations/evaluation',{file:join(dir,'database')});
    db=await open();
    let service=new Ingestion(db,storage);
    const parts=Array.from({length:4},(_,i)=>createHash('sha256').update('Sheet/'+seed+'/part/'+i).digest());
    const bytes=Buffer.concat(parts);
    const manifest={exam:'sample',parts:parts.length,bytes:bytes.length,hash:sha256(bytes)};
    const first=await service.create({...manifest,hub:'north',clientKey:'batch-001-sheet-1'});
    await service.part('north',first,1,parts[0]!);
    await service.part('north',first,2,parts[1]!);
    await assert.rejects(service.finish('north',first),/missing/);
    await db.close();db=undefined;
    db=await open();service=new Ingestion(db,storage);
    assert.deepEqual((await service.status('north',first)).parts.map(x=>x.part),[1,2]);
    assert.equal(await service.create({...manifest,hub:'north',clientKey:'batch-001-sheet-1'}),first);
    await assert.rejects(service.status('south',first),/unknown upload/);
    await service.part('north',first,2,parts[1]!);
    await assert.rejects(service.part('north',first,2,parts[2]!),/different bytes/);
    for(const [i,b] of parts.slice(2).entries())await service.part('north',first,i+3,b);
    const second=await service.create({...manifest,hub:'south',clientKey:'batch-029-sheet-1'});
    for(const [i,b] of parts.entries())await service.part('south',second,i+1,b);
    const [a,b]=await Promise.all([service.finish('north',first),service.finish('south',second)]);
    assert.equal(a,b);
    assert.equal(await service.finish('south',second),a);
    assert.deepEqual(await storage.get('sheets/sample/'+manifest.hash),bytes);
    const count=Number((await db.rows<{n:string}>('SELECT COUNT(*) AS n FROM sheets'))[0]!.n);
    assert.equal(count,1);
    return {seed,partsRetained:2,partsSentAfterResume:2,uploadSessions:2,registeredSheets:count};
  }finally{
    await db?.close();await rm(dir,{recursive:true,force:true});
  }
}
