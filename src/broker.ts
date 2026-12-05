import amqp,{type ChannelModel,type ConfirmChannel,type ConsumeMessage} from 'amqplib';
import type {Database} from './db.js';
const exchange='pariksha.v1';
const routes={
  'ApplicationSubmitted.v1':'ops.applications',
  'PaymentConfirmed.v1':'ops.fees',
  'AdmitRequested.v1':'ops.admit',
  'ScoreRevisionRequested.v1':'evaluation.score'
} as const;
export type EventKind=keyof typeof routes;
export type Envelope={id:string;kind:EventKind;payload:Record<string,unknown>;createdAt:string};
const delays=[1000,5000,30000];
const eventKeys=Object.keys(routes);
export async function brokerConnect(url:string){
  const connection=await amqp.connect(url);
  const channel=await connection.createConfirmChannel();
  await channel.assertExchange(exchange,'direct',{durable:true});
  for(const queue of Object.values(routes)){
    await channel.assertQueue(queue,{durable:true});
    await channel.bindQueue(queue,exchange,queue);
    await channel.assertQueue(queue+'.dead',{durable:true});
    for(const [i,ms] of delays.entries()){
      await channel.assertQueue(queue+'.retry.'+i,{durable:true,arguments:{
        'x-message-ttl':ms,'x-dead-letter-exchange':exchange,'x-dead-letter-routing-key':queue
      }});
    }
  }
  return {connection,channel};
}
export const validKind=(k:unknown):k is EventKind=>typeof k==='string'&&eventKeys.includes(k);
async function confirm(ch:ConfirmChannel,ex:string,route:string,buf:Buffer,headers:Record<string,unknown>,id?:string){
  await new Promise<void>((resolve,reject)=>{
    ch.publish(ex,route,buf,{persistent:true,contentType:'application/json',messageId:id,headers},error=>error?reject(error):resolve());
  });
}
export async function relayOnce(db:Database,ch:ConfirmChannel){
  return db.tx(async tx=>{
    const rows=await tx.rows<{id:string;kind:string;payload:Record<string,unknown>;created_at:Date}>(
      'SELECT id,kind,payload,created_at FROM outbox WHERE published_at IS NULL ORDER BY created_at,id LIMIT 20 FOR UPDATE SKIP LOCKED'
    );
    for(const row of rows){
      if(!validKind(row.kind)) throw new Error('unroutable outbox event '+row.kind);
      const msg:Envelope={id:row.id,kind:row.kind,payload:row.payload,createdAt:new Date(row.created_at).toISOString()};
      await confirm(ch,exchange,routes[msg.kind],Buffer.from(JSON.stringify(msg)),{},msg.id);
      await tx.rows('UPDATE outbox SET published_at=now() WHERE id=$1',[row.id]);
    }
    return rows.length;
  });
}
export async function subscribe(ch:ConfirmChannel,kind:EventKind,handle:(msg:Envelope)=>Promise<void>){
  const queue=routes[kind];
  await ch.prefetch(8);
  await ch.consume(queue,async(msg:ConsumeMessage|null)=>{
    if(!msg)return;
    const hops=Math.max(0,Number(msg.properties.headers?.['x-pariksha-retries']??0)||0);
    try{
      const data=JSON.parse(msg.content.toString()) as Envelope;
      if(data.kind!==kind||typeof data.id!=='string'||!data.payload||typeof data.payload!=='object')throw new Error('bad event envelope');
      await handle(data);
      ch.ack(msg);
    }catch(error){
      console.error('event-handler-failed',{queue,id:msg.properties.messageId,hops,error:String(error)});
      try {
        await confirm(ch,'',hops<delays.length?queue+'.retry.'+hops:queue+'.dead',msg.content,{'x-pariksha-retries':hops+1},msg.properties.messageId);
        ch.ack(msg);
      } catch (reportError){
        console.error('retry-publish-failed',reportError);
        // Do not acknowledge a job unless the retry or dead-letter copy was confirmed.
        ch.nack(msg,false,true);
      }
    }
  },{noAck:false});
}
export function relayLoop(db:Database,channel:ConfirmChannel){
  let running=true;
  const done=(async()=>{
    while(running){
      try{
        const n=await relayOnce(db,channel);
        if(!n)await new Promise(resolve=>setTimeout(resolve,300));
      }catch(error){console.error('outbox-relay-error',String(error));await new Promise(resolve=>setTimeout(resolve,1500));}
    }
  })();
  return async()=>{running=false;await done;};
}
export function exitOnBrokerDisconnect(connection:ChannelModel){
  connection.on('error',e=>console.error('broker connection error',e.message));
  connection.on('close',()=>process.exit(1));
}
