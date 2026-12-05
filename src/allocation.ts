import {createHash} from 'node:crypto';
export type Pool='standard'|'accessible'|'scribe';
export type Candidate={id:string;appliedAt:number;districts:readonly number[];need:Pool};
export type Slot={id:string;district:number;shift:number;standard:number;accessible:number;scribe:number};
export type Assignment={candidate:string;slot:string;shift:number;kind:Pool;seat:number;district:number;preference:number|null};
const kinds:Pool[]=['standard','accessible','scribe'];
const lexical=(a:string,b:string)=>a<b?-1:a>b?1:0;
export function allocate(candidates:readonly Candidate[],slots:readonly Slot[]):Assignment[]{
  // All quota buckets are disjoint; a scribe seat is always ground-floor.
  const sorted=[...slots].sort((a,b)=>a.district-b.district||a.shift-b.shift||lexical(a.id,b.id));
  const inventory=sorted.map(slot=>({slot,used:{standard:0,accessible:0,scribe:0}}));
  type Bucket=typeof inventory;
  type Cursor={items:Bucket;index:number};
  const districts:Record<Pool,Map<number,Cursor>>={standard:new Map(),accessible:new Map(),scribe:new Map()};
  const global:Record<Pool,Cursor>={standard:{items:[],index:0},accessible:{items:[],index:0},scribe:{items:[],index:0}};
  const capacity={standard:0,accessible:0,scribe:0};
  const seenSlots=new Set<string>();
  for(const item of inventory){
    const s=item.slot,key=s.id+':'+s.shift;
    if(!s.id||seenSlots.has(key)||!Number.isSafeInteger(s.district)||!Number.isSafeInteger(s.shift))throw new Error('invalid or duplicate slot');
    seenSlots.add(key);
    for(const kind of kinds){
      if(!Number.isSafeInteger(s[kind])||s[kind]<0) throw new Error('invalid capacity');
      capacity[kind]+=s[kind];
      if(!s[kind]) continue;
      const d=districts[kind].get(s.district)??{items:[],index:0};
      d.items.push(item);districts[kind].set(s.district,d);
      global[kind].items.push(item);
    }
  }
  const demand={standard:0,accessible:0,scribe:0};
  const seen=new Set<string>();
  const ordered=[...candidates].sort((a,b)=>a.appliedAt-b.appliedAt||lexical(a.id,b.id));
  for(const c of ordered){
    if(!c.id||seen.has(c.id)||!Number.isSafeInteger(c.appliedAt)||!kinds.includes(c.need)||
      c.districts.length!==3||!c.districts.every(Number.isSafeInteger)||new Set(c.districts).size!==3) throw new Error('invalid or duplicate candidate');
    seen.add(c.id);demand[c.need]++;
  }
  for(const kind of kinds) if(capacity[kind]<demand[kind]) throw new Error('infeasible capacity for '+kind);
  const output:Array<Assignment|undefined>=new Array(ordered.length);
  function assign(index:number, c:Candidate, cursor:Cursor|undefined, preference:number|null){
    if(!cursor) return;
    while(cursor.index<cursor.items.length){
      const item=cursor.items[cursor.index]!;
      if(item.used[c.need]>=item.slot[c.need]) {cursor.index++;continue;}
      output[index]={candidate:c.id,slot:item.slot.id,shift:item.slot.shift,kind:c.need,
        seat:++item.used[c.need],district:item.slot.district,preference};return;
    }
  }
  // Match preference rank across all candidates before considering the next rank;
  // within each pass the earliest applicant is considered first.
  for(let rank=0;rank<3;rank++){
    for(let i=0;i<ordered.length;i++){
      if(output[i]) continue;
      const c=ordered[i]!;
      assign(i,c,districts[c.need].get(c.districts[rank]!),rank+1);
    }
  }
  for(let i=0;i<ordered.length;i++){
    if(output[i]) continue;
    const c=ordered[i]!;
    assign(i,c,global[c.need],null);
    if(!output[i]) throw new Error('allocation inconsistent with preflight');
  }
  return output as Assignment[];
}

function seeded(seed:number){
  let state=seed>>>0;
  return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state;};
}
export function runAllocation(size=900_000,seed=42){
  if(!Number.isSafeInteger(size)||size<1||size>900_000) throw new Error('candidate size out of range');
  const rand=seeded(seed);
  const slots:Slot[]=Array.from({length:1350},(_,i)=>({
    id:'C'+Math.floor(i/3),shift:i%3+1,district:Math.floor(i/45),
    standard:730,accessible:30,scribe:10
  }));
  const candidates:Candidate[]=Array.from({length:size},(_,i)=>{
    const d=rand()%30;
    return {id:String(i),appliedAt:rand(),districts:[d,(d+1)%30,(d+7)%30],
      need:i%100===0?'scribe':i%25===0?'accessible':'standard'};
  });
  const cap=new Map(slots.map(s=>[s.id+':'+s.shift,s]));
  const start=performance.now();
  const digest=(rows:Assignment[])=>{
    const h=createHash('sha256');
    const counts={standard:0,accessible:0,scribe:0};
    const slotCounts=new Map<string,number>();
    const seen=new Uint8Array(size);
    for(const a of rows){
      const i=Number(a.candidate), s=cap.get(a.slot+':'+a.shift);
      if(i<0||i>=size||seen[i]||!s||s.district!==a.district||candidates[i]?.need!==a.kind) throw new Error('assignment invariant violated');
      seen[i]=1;
      const bucket=a.slot+':'+a.shift+':'+a.kind;
      const count=(slotCounts.get(bucket)??0)+1;
      if(count!==a.seat||count>s[a.kind]) throw new Error('seat uniqueness or capacity violated');
      slotCounts.set(bucket,count);counts[a.kind]++;
      h.update(a.candidate+'|'+bucket+'|'+a.seat+'\n');
    }
    if(rows.length!==size) throw new Error('candidate missing');
    return {digest:h.digest('hex'),counts};
  };
  const first=digest(allocate(candidates,slots));
  const second=digest(allocate(candidates.slice().reverse(),slots.slice().reverse()));
  if(first.digest!==second.digest) throw new Error('allocation digest differs');
  return {...first,candidates:size,seed,runs:2,ms:Math.round(performance.now()-start)};
}
