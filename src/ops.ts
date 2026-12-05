import {createHash,randomUUID} from 'node:crypto';
import {allocate,type Candidate,type Slot} from './allocation.js';
import {cardKey,ensureCard} from './admit.js';
import {Conflict,Missing} from './payments.js';
import type {Database,Queries} from './db.js';
import type {Objects} from './objects.js';
import {DEMO_CANDIDATE,DEMO_EXAM} from './demo-auth.js';

export async function outbox(q:Queries,kind:string,payload:Record<string,unknown>){
  await q.rows('INSERT INTO outbox (id,kind,payload) VALUES ($1,$2,$3)',[randomUUID(),kind,JSON.stringify(payload)]);
}
export const slug=(s:unknown):s is string=>typeof s==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(s);
export function examObjects(base:Objects,exam:string):Objects{
  if(!slug(exam))throw new Error('invalid exam id');
  return {put:(key,b)=>base.put('exams/'+exam+'/'+key,b),get:(key)=>base.get('exams/'+exam+'/'+key)};
}
type CardRow={candidate:string;slot:string;shift:number;revision:number;verify_code:string;object_key:string|null;decision:unknown};
export class Operations {
  constructor(readonly db:Database,readonly objects:Objects,readonly publicUrl='http://127.0.0.1:8080'){}
  async payment(exam:string,candidate:string,event:string){
    if(!slug(exam)||!slug(candidate))throw new Error('invalid payment event');
    await this.db.rows('INSERT INTO paid_admissions (exam,candidate,fee_event) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[exam,candidate,event]);
  }
  async registerApplicant(exam:string,candidate:string,name:string,districts:number[],need:string,appliedAt:number){
    if(!slug(exam)||!slug(candidate))throw new Error('invalid applicant event');
    await this.db.rows('INSERT INTO applicants (exam,candidate,name,districts,need,applied_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[
      exam,candidate,name,JSON.stringify(districts),need,appliedAt
    ]);
  }
  async demoPaid(candidate=DEMO_CANDIDATE){
    return !!(await this.db.rows('SELECT 1 FROM paid_admissions WHERE exam=$1 AND candidate=$2',[DEMO_EXAM,candidate]))[0];
  }
  async paidApplicants(exam:string):Promise<Candidate[]>{
    const rows=await this.db.rows<{candidate:string;districts:number[];need:Candidate['need'];applied_at:string|number}>(
      'SELECT a.candidate,a.districts,a.need,a.applied_at FROM paid_admissions p JOIN applicants a ON a.exam=p.exam AND a.candidate=p.candidate WHERE p.exam=$1 ORDER BY a.applied_at,a.candidate',[exam]
    );
    return rows.map(r=>({id:r.candidate,districts:r.districts,need:r.need,appliedAt:Number(r.applied_at)}));
  }
  async syncAllocation(exam:string,slots:Slot[]){
    const dynamic=await this.paidApplicants(exam);
    const seen=new Set(sampleCandidates.map(c=>c.id));
    const combined=[...sampleCandidates,...dynamic.filter(c=>!seen.has(c.id))];
    const existing=(await this.db.rows<{decision_count:number}>('SELECT decision_count FROM allocations WHERE exam=$1',[exam]))[0];
    if(!existing)return this.runAllocation(exam,combined,slots);
    const currentCards=await this.db.rows<{candidate:string;slot:string;shift:number;kind:Candidate['need']}>(
      'SELECT candidate,slot,shift,kind FROM cards WHERE exam=$1 AND revision=1',[exam]
    );
    const allocatedIds=new Set(currentCards.map(c=>c.candidate));
    const pending=combined.filter(c=>!allocatedIds.has(c.id));
    if(!pending.length)return {exam,allocated:existing.decision_count,digest:'existing'};
    const used=new Map<string,number>();
    for(const c of currentCards){
      const k=`${c.slot}:${c.shift}:${c.kind}`;
      used.set(k,(used.get(k)??0)+1);
    }
    const remainingSlots=slots.map(s=>({
      ...s,
      standard:Math.max(0,s.standard-(used.get(`${s.id}:${s.shift}:standard`)??0)),
      accessible:Math.max(0,s.accessible-(used.get(`${s.id}:${s.shift}:accessible`)??0)),
      scribe:Math.max(0,s.scribe-(used.get(`${s.id}:${s.shift}:scribe`)??0))
    }));
    const assigned=allocate(pending,remainingSlots);
    return this.db.tx(async q=>{
      for(const a of assigned){
        await q.rows('INSERT INTO cards (exam,candidate,revision,slot,shift,kind,seat,decision) VALUES($1,$2,1,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',[
          exam,a.candidate,a.slot,a.shift,a.kind,a.seat,JSON.stringify(a)
        ]);
        await outbox(q,'AdmitRequested.v1',{exam,candidate:a.candidate,revision:1});
      }
      const total=(await q.rows<{c:string}>('SELECT COUNT(*)::text AS c FROM cards WHERE exam=$1 AND revision=1',[exam]))[0]!;
      const count=Number(total.c);
      await q.rows('UPDATE allocations SET decision_count=$2 WHERE exam=$1',[exam,count]);
      return {exam,allocated:count,newlyAllocated:assigned.length};
    });
  }
  async runAllocation(exam:string,candidates:Candidate[],slots:Slot[]){
    if(!slug(exam)||!Array.isArray(candidates)||!Array.isArray(slots)||!candidates.length||candidates.length>5000||slots.length>2000||
       !candidates.every(c=>c&&slug(c.id)&&Array.isArray(c.districts))||!slots.every(s=>s&&slug(s.id)))throw new Error('invalid demo allocation inputs');
    const assigned=allocate(candidates,slots);
    const digest=createHash('sha256').update(JSON.stringify(assigned)).digest('hex');
    return this.db.tx(async q=>{
      const first=await q.rows('INSERT INTO allocations (exam,input_hash,decision_count) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING exam',[exam,digest,assigned.length]);
      const [{input_hash,decision_count}]=await q.rows<{input_hash:string;decision_count:number}>('SELECT input_hash,decision_count FROM allocations WHERE exam=$1 FOR UPDATE',[exam]);
      if(input_hash!==digest)throw new Conflict('different allocation already committed for this exam');
      if(first.length){
        for(const a of assigned){
          await q.rows('INSERT INTO cards (exam,candidate,revision,slot,shift,kind,seat,decision) VALUES($1,$2,1,$3,$4,$5,$6,$7)',[exam,a.candidate,a.slot,a.shift,a.kind,a.seat,JSON.stringify(a)]);
          await outbox(q,'AdmitRequested.v1',{exam,candidate:a.candidate,revision:1});
        }
      }
      return {exam,allocated:decision_count,digest};
    });
  }
  async card(exam:string,candidate:string){
    const row=(await this.db.rows<CardRow>('SELECT candidate,slot,shift,revision,verify_code,object_key,decision FROM cards WHERE exam=$1 AND candidate=$2 ORDER BY revision DESC LIMIT 1',[exam,candidate]))[0];
    if(!row)throw new Missing('no allocation');
    return row;
  }
  async verify(code:string){
    const result=await this.db.rows<{valid:boolean}>(`SELECT c.object_key IS NOT NULL AND c.revision=(
      SELECT MAX(m.revision) FROM cards m WHERE m.exam=c.exam AND m.candidate=c.candidate
      ) AS valid FROM cards c WHERE c.verify_code=$1`,[code]);
    return result[0]?.valid===true;
  }
  async generate(exam:string,candidate:string,revision:number){
    if(!slug(exam)||!slug(candidate)||revision!==1)throw new Error('invalid admit request');
    const row=await this.card(exam,candidate);
    if(row.revision!==revision) return;
    if(row.object_key) return;
    const card={candidate,slot:row.slot+' / Shift '+row.shift,revision,verificationUrl:new URL('/v1/ops/verify/'+row.verify_code,this.publicUrl).toString()};
    await ensureCard(examObjects(this.objects,exam),card);
    await this.db.rows('UPDATE cards SET object_key=$4,ready_at=now() WHERE exam=$1 AND candidate=$2 AND revision=$3 AND object_key IS NULL',
      [exam,candidate,revision,cardKey(card)]);
  }
  async pdf(exam:string,candidate:string){
    const row=await this.card(exam,candidate);
    if(!row.object_key)throw new Conflict('admit card is generating');
    return examObjects(this.objects,exam).get(row.object_key);
  }
}
export const sampleCandidates:Candidate[]=[
  {id:DEMO_CANDIDATE,appliedAt:1,districts:[1,2,3],need:'standard'},
  {id:'demo-0002',appliedAt:2,districts:[1,2,3],need:'accessible'},
  {id:'demo-0003',appliedAt:3,districts:[1,3,2],need:'scribe'}
];
export const sampleSlots:Slot[]=[
  {id:'Centre-101',district:1,shift:1,standard:4,accessible:2,scribe:1},
  {id:'Centre-201',district:2,shift:2,standard:4,accessible:2,scribe:1},
  {id:'Centre-301',district:3,shift:3,standard:4,accessible:2,scribe:1}
];
