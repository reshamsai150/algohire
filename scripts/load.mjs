import assert from 'node:assert/strict';
const base=process.env.PARIKSHA_BASE_URL??'http://127.0.0.1:8080';
const max=Number(process.env.LOAD_REQUESTS??240);
const auth={authorization:'Bearer local-demo-candidate'};
const lookup=()=>fetch(base+'/v1/evaluation/result',{headers:auth,signal:AbortSignal.timeout(5000)});
if(!Number.isSafeInteger(max)||max<1||max>3000)throw new Error('Use a bounded local request count (1-3000)');
assert.equal((new URL(base)).hostname,'127.0.0.1','Load test only this local demo, never a public/shared service');
const ready=await lookup();assert.equal(ready.status,200,'Run live smoke first so result is seeded');
await ready.arrayBuffer();
for(const concurrency of [1,4,8,16]){
  let cursor=0,errors=0;
  const times=[];
  const started=performance.now();
  await Promise.all(Array.from({length:concurrency},async()=>{
    while(cursor++<max){
      const t=performance.now();
      try{const response=await lookup();if(!response.ok)errors++;await response.arrayBuffer();}catch{errors++;}
      times.push(performance.now()-t);
    }
  }));
  const seconds=(performance.now()-started)/1000;
  times.sort((a,b)=>a-b);
  const pct=p=>Math.round(times[Math.ceil(p*times.length)-1]);
  console.log(JSON.stringify({concurrency,requests:max,errors,rps:Math.round(max/seconds),p50Ms:pct(.50),p95Ms:pct(.95),p99Ms:pct(.99)}));
  if(errors)process.exitCode=1;
}
