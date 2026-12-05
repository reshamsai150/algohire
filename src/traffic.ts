import type {Express} from 'express';
export function monitorTraffic(app:Express,service:string,clock=Date.now){
  const startedAt=new Date(clock()).toISOString();
  let requests=0,clientErrors=0,serverErrors=0;
  const buckets:Array<{second:number;count:number}>=Array.from({length:60},()=>({second:-1,count:0}));
  const snapshot=()=>{
    const second=Math.floor(clock()/1000);
    return {service,startedAt,requests,clientErrors,serverErrors,lastMinute:buckets.reduce((sum,b)=>sum+(b.second>second-60?b.count:0),0)};
  };
  app.get('/internal/demo/traffic',(_req,res)=>res.json(snapshot()));
  app.use((req,res,next)=>{
    if(req.path.startsWith('/v1/')&&!req.path.startsWith('/v1/ops/monitoring')){
      res.on('finish',()=>{
        requests++;
        if(res.statusCode>=500)serverErrors++;
        else if(res.statusCode>=400)clientErrors++;
        const second=Math.floor(clock()/1000), bucket=buckets[second%60]!;
        if(bucket.second!==second){bucket.second=second;bucket.count=0;}
        bucket.count++;
      });
    }
    next();
  });
  return snapshot;
}
