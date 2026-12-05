import {createHash} from 'node:crypto';
import type {Database} from './db.js';
import {scoreRevision,explainRevision,type Key,type Sheet} from './scoring.js';
import {Conflict,Missing} from './payments.js';
import {outbox,slug} from './ops.js';
type Input={sheets:Sheet[];key:Key;normalization:number};
type Revision={exam:string;version:number;input:Input;status:'queued'|'ready';publish_at:Date|null};
type Result=ReturnType<typeof scoreRevision>[number];

export class Evaluation{
  constructor(readonly db:Database,readonly clock=Date.now){}
  async enqueue(exam:string,data:Input,publishAt:string|null){
    if(!slug(exam)||!Array.isArray(data.sheets)||!data.sheets.length||data.sheets.length>5000||
       !data.key||!Number.isSafeInteger(data.key.version)||data.key.version<1||
       !Number.isSafeInteger(data.normalization)||data.normalization<1||
       (publishAt!==null&&!Number.isFinite(Date.parse(publishAt))))throw new Error('invalid scoring request');
    const hash=createHash('sha256').update(JSON.stringify({data,publishAt})).digest('hex');
    const version=data.key.version;
    return this.db.tx(async q=>{
      const row=await q.rows('INSERT INTO revisions(exam,version,digest,input,publish_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING exam',[exam,version,hash,JSON.stringify(data),publishAt]);
      const [{digest,status}]=await q.rows<{digest:string;status:string}>('SELECT digest,status FROM revisions WHERE exam=$1 AND version=$2',[exam,version]);
      if(digest!==hash)throw new Conflict('revision already exists with different inputs');
      if(row.length)await outbox(q,'ScoreRevisionRequested.v1',{exam,version});
      return {exam,version,status};
    });
  }
  async run(exam:string,version:number){
    if(!slug(exam)||!Number.isSafeInteger(version)||version<1)throw new Error('invalid scoring event');
    await this.db.tx(async q=>{
      const r=(await q.rows<Revision>('SELECT exam,version,input,status,publish_at FROM revisions WHERE exam=$1 AND version=$2 FOR UPDATE',[exam,version]))[0];
      if(!r)throw new Missing('revision not found');
      if(r.status==='ready')return;
      // Compute all scores from the same immutable run input; publish visibility
      // cannot change until the full result set and revision state commit.
      const res=scoreRevision(r.input.sheets,r.input.key,r.input.normalization);
      await q.rows('INSERT INTO marks (exam,version,candidate,data) SELECT $1,$2,x.candidate,x.data FROM jsonb_to_recordset($3::jsonb) x(candidate text,data jsonb)',[exam,version,JSON.stringify(res.map(data=>({candidate:data.candidate,data})))]);
      await q.rows("UPDATE revisions SET status='ready',done_at=now() WHERE exam=$1 AND version=$2",[exam,version]);
    });
  }
  async status(exam:string,version:number){
    const row=(await this.db.rows<{status:string;publish_at:Date|null}>('SELECT status,publish_at FROM revisions WHERE exam=$1 AND version=$2',[exam,version]))[0];
    if(!row)throw new Missing('revision not found');
    return row;
  }
  async score(exam:string,candidate:string){
    const rows=await this.db.rows<{data:Result}>(`SELECT m.data FROM marks m JOIN revisions r ON r.exam=m.exam AND r.version=m.version
      WHERE m.exam=$1 AND m.candidate=$2 AND r.status='ready' AND r.publish_at IS NOT NULL AND r.publish_at<=$3
      ORDER BY r.version DESC LIMIT 2`,[exam,candidate,new Date(this.clock()).toISOString()]);
    if(!rows.length)throw new Missing('no published score');
    const [{data:score},prior]=rows;
    const {perQuestion:_markEvidence,dob:_birth,...candidateScore}=score;
    return {score:candidateScore,changes:prior?explainRevision(prior.data,score):null};
  }
}
