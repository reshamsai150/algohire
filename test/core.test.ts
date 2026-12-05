import assert from 'node:assert/strict';
import test from 'node:test';
import {allocate,runAllocation,type Candidate,type Slot} from '../src/allocation.js';
import {scenario10} from '../src/scenario-scoring.js';

test('scenario 2 core engine: 900,000 applicants, no overfill, reserved capacity, deterministic under input reorder',()=>{
  const r=runAllocation(900_000,42);
  assert.deepEqual(r.counts,{standard:864000,accessible:27000,scribe:9000});
});
test('allocation: preference rounds before application time; refuse infeasible inventory',()=>{
  const s:Slot[]=[
    {id:'centre-1',district:0,shift:1,standard:1,accessible:0,scribe:0},
    {id:'centre-2',district:1,shift:1,standard:1,accessible:1,scribe:0}
  ];
  const c:Candidate[]=[
    {id:'later',appliedAt:2,districts:[0,1,2],need:'standard'},
    {id:'earlier',appliedAt:1,districts:[0,1,2],need:'standard'}
  ];
  assert.deepEqual(allocate(c,s).map(x=>[x.candidate,x.slot,x.preference]),[['earlier','centre-1',1],['later','centre-2',2]]);
  assert.throws(()=>allocate([{...c[0]!,need:'scribe'}],s),/infeasible capacity for scribe/);
  assert.throws(()=>allocate([c[0]!,c[0]!],s),/duplicate candidate/);
});
test('scenario 10 core engine: three changed answers, a dropped question and all shifts renormalized',()=>{
  const result=scenario10(42);
  assert.deepEqual(result.renormalizedShifts,[1,2,3]);
});

test('generated allocation campaigns preserve capacity and deterministic seats under varied arrival/order',()=>{
  for(let seed=1;seed<=40;seed++){
    let x=seed;
    const next=()=>x=(Math.imul(x,1664525)+1013904223)>>>0;
    const slots:Slot[]=Array.from({length:5},(_,i)=>({id:'c'+i,district:i,shift:i%3+1,standard:16,accessible:8,scribe:8}));
    const candidates:Candidate[]=Array.from({length:35},(_,i)=>{
      const d=next()%5;
      return {id:'p'+i,appliedAt:next()%30,districts:[d,(d+1)%5,(d+3)%5],need:(['standard','accessible','scribe'] as const)[next()%3]!};
    });
    const output=allocate(candidates,slots);
    assert.deepEqual(output,allocate([...candidates].reverse(),[...slots].reverse()));
    const seen=new Set<string>();
    for(const a of output){
      const slot=slots.find(row=>row.id===a.slot&&row.shift===a.shift)!;
      assert.equal(a.kind,candidates.find(c=>c.id===a.candidate)!.need);
      assert.ok(a.seat<=slot[a.kind]);
      const unique=[a.slot,a.shift,a.kind,a.seat].join('/');
      assert.ok(!seen.has(unique));seen.add(unique);
    }
    assert.equal(seen.size,candidates.length);
  }
});
