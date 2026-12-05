import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {openDb} from '../src/db.js';
import {Evaluation} from '../src/evaluation.js';
import {evaluationApp} from '../src/services.js';
import {listen} from '../src/listen.js';
import {Ingestion} from '../src/ingestion.js';
import {LocalObjects} from '../src/objects.js';
import type {Sheet,Rule} from '../src/scoring.js';
process.env.DEMO_CANDIDATE_TOKEN='local-demo-candidate';
const dir=await mkdtemp(join(tmpdir(),'pariksha-load-'));
const db=await openDb('migrations/evaluation');
const evalService=new Evaluation(db);
let server:Awaited<ReturnType<typeof listen>>|undefined;
try{
  const objectsDir=join(dir,'objects');
  await mkdir(objectsDir);
  const sheets:Sheet[]=Array.from({length:18},(_,i)=>({id:'load-sheet-'+i,candidate:'demo-'+String(i+1).padStart(4,'0'),
    shift:i%3+1,dob:'2000-01-01',sha256:createHash('sha256').update(String(i)).digest('hex'),
    answers:Array.from({length:150},(_,q)=>q<i?'A':'B')}));
  const rules:Rule[]=Array.from({length:150},()=>({correct:['A']}));
  await evalService.enqueue('demo-exam',{sheets,key:{version:1,byShift:{1:rules,2:rules,3:rules}},normalization:1},new Date(Date.now()-1000).toISOString());
  await evalService.run('demo-exam',1);
  server=await listen(evaluationApp(evalService,new Ingestion(db,new LocalObjects(objectsDir))));
  const child=spawn(process.execPath,['scripts/load.mjs'],{stdio:'inherit',env:{...process.env,PARIKSHA_BASE_URL:server.url}});
  const [code]=await once(child,'close');
  process.exitCode=Number(code??1);
} finally {
  await server?.close();await db.close();await rm(dir,{recursive:true,force:true});
}
