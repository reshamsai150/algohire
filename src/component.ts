import {createClient} from 'redis';
import {openDb} from './db.js';
import {brokerConnect,exitOnBrokerDisconnect,relayLoop,subscribe} from './broker.js';
import {objectsFromEnv} from './s3-objects.js';
import {Operations} from './ops.js';
import {Evaluation} from './evaluation.js';
import {Ingestion} from './ingestion.js';
import {listen} from './listen.js';
import {evaluationApp,operationsApp} from './services.js';

const name=process.env.COMPONENT;
const dbUrl=process.env.DATABASE_URL;
const brokerUrl=process.env.AMQP_URL;
if(!name||!dbUrl||!brokerUrl)throw new Error('missing service configuration');
const operations=['ops','admit-worker'].includes(name);
if(!operations&&!['evaluation','score-worker'].includes(name))throw new Error('unknown component');
const db=await openDb('migrations/'+(operations?'operations':'evaluation'),{url:dbUrl});
const {connection,channel}=await brokerConnect(brokerUrl);
exitOnBrokerDisconnect(connection);
if(operations){
  const objects=await objectsFromEnv('exam-operations');
  const ops=new Operations(db,objects,process.env.PUBLIC_BASE_URL);
  if(name==='ops'){
    if(process.env.REDIS_URL){
      const cache=createClient({url:process.env.REDIS_URL,disableOfflineQueue:true,socket:{connectTimeout:1000}});
      cache.on('error',e=>console.error('cache unavailable',e.message));
      void cache.connect().catch(e=>console.error('cache connection failed',e.message));
      await listen(operationsApp(ops,cache),3102,'0.0.0.0');
    }else await listen(operationsApp(ops),3102,'0.0.0.0');
    await subscribe(channel,'ApplicationSubmitted.v1',async event=>{
      const {exam,application,name:applicantName,districts,need,appliedAt}=event.payload;
      if(typeof exam!=='string'||typeof application!=='string'||typeof applicantName!=='string'||!Array.isArray(districts)||typeof need!=='string'||typeof appliedAt!=='number')throw new Error('invalid application event payload');
      await ops.registerApplicant(exam,application,applicantName,districts as number[],need,appliedAt);
    });
    await subscribe(channel,'PaymentConfirmed.v1',async event=>{
      const {exam,application}=event.payload;
      if(typeof exam!=='string'||typeof application!=='string')throw new Error('invalid fee event payload');
      await ops.payment(exam,application,event.id);
    });
    relayLoop(db,channel);
  }else await subscribe(channel,'AdmitRequested.v1',async event=>{
    const {exam,candidate,revision}=event.payload;
    if(typeof exam!=='string'||typeof candidate!=='string'||typeof revision!=='number')throw new Error('invalid admit event payload');
    await ops.generate(exam,candidate,revision);
  });
} else {
  const evalService=new Evaluation(db);
  if(name==='evaluation'){
    const objects=await objectsFromEnv('evaluation-objects');
    await listen(evaluationApp(evalService,new Ingestion(db,objects)),3103,'0.0.0.0');
    relayLoop(db,channel);
  }else await subscribe(channel,'ScoreRevisionRequested.v1',async event=>{
    const {exam,version}=event.payload;
    if(typeof exam!=='string'||typeof version!=='number')throw new Error('invalid scoring job payload');
    await evalService.run(exam,version);
  });
}
console.log(name+' ready');
