import {mkdir} from 'node:fs/promises';
import {openDb} from './db.js';
import {GatewayClient,listen,paymentApp,simulatorApp} from './http.js';
import {Applications,Fees,SimulatorLedger} from './payments.js';
import {brokerConnect,exitOnBrokerDisconnect,relayLoop} from './broker.js';

const mode=process.env.COMPONENT??'both';
const bind=process.env.BIND??'127.0.0.1';
const close:Array<()=>Promise<void>>=[];
if(mode==='both') await mkdir('.data',{recursive:true});
let gatewayUrl=process.env.GATEWAY_URL;
if(mode==='gateway'||mode==='both'){
  const db=await openDb('migrations/gateway',{url:process.env.GATEWAY_DATABASE_URL,file:'.data/gateway'});
  let drop=process.env.DROP_FIRST_GATEWAY_RESPONSE==='1';
  const server=await listen(simulatorApp(new SimulatorLedger(db),()=>{const before=drop;drop=false;return before;}),Number(process.env.GATEWAY_PORT??3101),bind);
  gatewayUrl??=server.url;
  close.push(server.close,db.close);
  console.log('Fake gateway ready:',server.url);
}
if(mode==='payments'||mode==='both'){
  const db=await openDb('migrations/payments',{url:process.env.PAYMENTS_DATABASE_URL,file:'.data/payments'});
  const secret=process.env.CALLBACK_SECRET;
  const demoToken=process.env.DEMO_CANDIDATE_TOKEN;
  if(!gatewayUrl||((!secret||!demoToken)&&bind!=='127.0.0.1')) throw new Error('missing gateway URL or nonlocal credentials');
  const api=paymentApp(new Fees(db,new GatewayClient(gatewayUrl)),secret??'local-only-callback-signing',
    (token,exam)=>token==='Bearer '+(demoToken??'local-demo-candidate')&&exam==='demo-exam',
    new Applications(db));
  const server=await listen(api,Number(process.env.PAYMENTS_PORT??3100),bind);
  close.push(server.close,db.close);
  console.log('Applications service ready:',server.url);
  if(process.env.AMQP_URL){
    const {channel,connection}=await brokerConnect(process.env.AMQP_URL);
    exitOnBrokerDisconnect(connection);
    close.unshift(relayLoop(db,channel));
  }
}
let stopping=false;
const stop=async()=>{
  if(stopping)return;
  stopping=true;
  for(const fn of close) await fn();
};
process.on('SIGINT',stop);
process.on('SIGTERM',stop);
