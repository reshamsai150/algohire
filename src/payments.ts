import {randomUUID} from 'node:crypto';
import type {Database} from './db.js';

export const FEE_PAISE=50000;
export const isUuid=(s:unknown):s is string => typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
export class Conflict extends Error {}
export class Missing extends Error {}
export class TransportUnknown extends Error {}
export type Fee = {exam:string;application:string;intent:string;status:'pending'|'confirmed';amount:number;charge:string|null};
export type Charge = {intent:string;charge:string;amount:number;currency:'INR'};
export type Callback = Charge & {eventId:string;status:'success'|'failed';occurredAt:string};
export interface Gateway {
  charge(intent:string,amount:number):Promise<Charge>;
}

export type ApplicationInput={name:string;identity:string;dob:string;districts:number[];need:'standard'|'accessible'|'scribe';waiver?:boolean};
export type ApplicationRecord={exam:string;application:string;identity:string;dob:string;name:string;districts:number[];need:'standard'|'accessible'|'scribe';waiver:boolean;appliedAt:number;existing?:boolean};

export class Applications {
  constructor(readonly db:Database,readonly clock:()=>number=Date.now){}
  async submit(exam:string,input:ApplicationInput):Promise<ApplicationRecord>{
    const name=typeof input?.name==='string'?input.name.trim():'';
    const identity=typeof input?.identity==='string'?input.identity.trim().toLowerCase():'';
    const dob=typeof input?.dob==='string'?input.dob.trim():'';
    const districts=Array.isArray(input?.districts)?input.districts.map(Number):[];
    const need=input?.need;
    const waiver=Boolean(input?.waiver);
    if(!name||name.length>120)throw new Conflict('invalid candidate name');
    if(!identity||identity.length>120)throw new Conflict('invalid identity (email, phone, or govt ID required)');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(dob)||!Number.isFinite(Date.parse(dob)))throw new Conflict('invalid date of birth (YYYY-MM-DD)');
    if(districts.length!==3||new Set(districts).size!==3||districts.some(d=>!Number.isInteger(d)||d<1||d>30))throw new Conflict('choose 3 distinct districts (1-30)');
    if(need!=='standard'&&need!=='accessible'&&need!=='scribe')throw new Conflict('invalid accessibility need');
    const application='app-'+randomUUID().slice(0,8);
    const appliedAt=this.clock();
    const now=new Date(appliedAt).toISOString();
    return this.db.tx(async t=>{
      const inserted=await t.rows<{exam:string;application:string;identity:string;dob:string;name:string;districts:number[];need:'standard'|'accessible'|'scribe';waiver:boolean;applied_at:string|number}>(
        'INSERT INTO applications(exam,application,identity,dob,name,districts,need,waiver,applied_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(exam,identity) DO NOTHING RETURNING exam,application,identity,dob,name,districts,need,waiver,applied_at',
        [exam,application,identity,dob,name,JSON.stringify(districts),need,waiver,appliedAt]
      );
      if(!inserted.length){
        const prior=(await t.rows<{exam:string;application:string;identity:string;dob:string;name:string;districts:number[];need:'standard'|'accessible'|'scribe';waiver:boolean;applied_at:string|number}>(
          'SELECT exam,application,identity,dob,name,districts,need,waiver,applied_at FROM applications WHERE exam=$1 AND identity=$2',[exam,identity]
        ))[0]!;
        return {exam:prior.exam,application:prior.application,identity:prior.identity,dob:prior.dob,name:prior.name,districts:prior.districts,need:prior.need,waiver:prior.waiver,appliedAt:Number(prior.applied_at),existing:true};
      }
      await t.rows('INSERT INTO outbox(id,kind,intent,payload) VALUES($1,$2,$3,$4)',[
        randomUUID(),'ApplicationSubmitted.v1',randomUUID(),JSON.stringify({exam,application,identity,dob,name,districts,need,waiver,appliedAt})
      ]);
      if(waiver){
        await t.rows('INSERT INTO outbox(id,kind,intent,payload) VALUES($1,$2,$3,$4)',[
          randomUUID(),'PaymentConfirmed.v1',randomUUID(),JSON.stringify({exam,application,charge:null,waiver:true,confirmedAt:now})
        ]);
      }
      return {exam,application,identity,dob,name,districts,need,waiver,appliedAt,existing:false};
    });
  }
  async find(exam:string,application:string):Promise<ApplicationRecord|undefined>{
    const row=(await this.db.rows<{exam:string;application:string;identity:string;dob:string;name:string;districts:number[];need:'standard'|'accessible'|'scribe';waiver:boolean;applied_at:string|number}>(
      'SELECT exam,application,identity,dob,name,districts,need,waiver,applied_at FROM applications WHERE exam=$1 AND application=$2',[exam,application]
    ))[0];
    if(!row)return undefined;
    return {exam:row.exam,application:row.application,identity:row.identity,dob:row.dob,name:row.name,districts:row.districts,need:row.need,waiver:row.waiver,appliedAt:Number(row.applied_at)};
  }
}

export class Fees {
  constructor(readonly db:Database,readonly gateway:Gateway,readonly clock:()=>number=Date.now){}
  private async waivedFee(exam:string,application:string):Promise<Fee|undefined>{
    const app=(await this.db.rows<{waiver:boolean}>('SELECT waiver FROM applications WHERE exam=$1 AND application=$2',[exam,application]))[0];
    if(!app?.waiver)return undefined;
    return {exam,application,intent:'00000000-0000-0000-0000-000000000000',status:'confirmed',amount:0,charge:null};
  }
  async find(exam:string,application:string) {
    return (await this.waivedFee(exam,application))??(await this.db.rows<Fee>('SELECT * FROM fees WHERE exam=$1 AND application=$2',[exam,application]))[0];
  }
  async begin(exam:string,application:string):Promise<Fee>{
    const waived=await this.waivedFee(exam,application);
    if(waived)return waived;
    // Commit the opaque key before calling the simulator. Races converge on the same key.
    const fee=await this.db.tx(async t=>{
      await t.rows('INSERT INTO fees(exam,application,intent,amount) VALUES($1,$2,$3,$4) ON CONFLICT(exam,application) DO NOTHING',[exam,application,randomUUID(),FEE_PAISE]);
      return (await t.rows<Fee>('SELECT * FROM fees WHERE exam=$1 AND application=$2',[exam,application]))[0]!;
    });
    if (fee.status==='confirmed') return fee;
    try {
      const charge=await this.gateway.charge(fee.intent,fee.amount);
      if (charge.intent!==fee.intent) throw new Conflict('gateway intent mismatch');
      return await this.reconcile(charge);
    } catch(e){
      if (!(e instanceof TransportUnknown)) throw e;
      return (await this.find(exam,application))!;
    }
  }
  async reconcile(charge:Charge,callback?:Callback):Promise<Fee>{
    return this.db.tx(async t=>{
      const fee=(await t.rows<Fee>('SELECT * FROM fees WHERE intent=$1 FOR UPDATE',[charge.intent]))[0];
      if(!fee) throw new Missing('unknown intent');
      if(charge.amount!==fee.amount||charge.currency!=='INR') throw new Conflict('charge terms mismatch');
      if(fee.charge&&fee.charge!==charge.charge) throw new Conflict('different charge on confirmed intent');
      if(callback) {
        await t.rows('INSERT INTO gateway_callbacks (id,intent) VALUES ($1,$2) ON CONFLICT DO NOTHING',[callback.eventId,fee.intent]);
        const receipt=(await t.rows<{intent:string}>('SELECT intent FROM gateway_callbacks WHERE id=$1',[callback.eventId]))[0];
        if(receipt?.intent!==fee.intent) throw new Conflict('callback event ID already used for another intent');
      }
      if(callback?.status==='failed'||fee.status==='confirmed') return fee;
      const now=new Date(this.clock()).toISOString();
      const confirmed=(await t.rows<Fee>("UPDATE fees SET status='confirmed', charge=$2, confirmed_at=$3 WHERE intent=$1 RETURNING *",[fee.intent,charge.charge,now]))[0]!;
      await t.rows('INSERT INTO outbox (id,kind,intent,payload) VALUES($1,$2,$3,$4)',[
        randomUUID(),'PaymentConfirmed.v1',fee.intent,JSON.stringify({exam:fee.exam,application:fee.application,charge:charge.charge,confirmedAt:now})
      ]);
      return confirmed;
    });
  }
}
export class SimulatorLedger {
  constructor(readonly db:Database){}
  async charge(intent:string,amount:number):Promise<Charge>{
    return this.db.tx(async t=>{
      await t.rows("INSERT INTO gateway_ledger(intent,charge,amount,currency) VALUES($1,$2,$3,'INR') ON CONFLICT(intent) DO NOTHING",[intent,randomUUID(),amount]);
      const row=(await t.rows<Charge>('SELECT intent,charge,amount,currency FROM gateway_ledger WHERE intent=$1',[intent]))[0]!;
      if(row.amount!==amount) throw new Conflict('idempotency key already used with another amount');
      return row;
    });
  }
  async read(intent:string) {
    return (await this.db.rows<Charge>('SELECT intent,charge,amount,currency FROM gateway_ledger WHERE intent=$1',[intent]))[0];
  }
}
