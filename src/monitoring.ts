import {RequestError} from './monitoring-error.js';
export class Monitoring{
  constructor(readonly endpoints:{payments?:string;evaluation?:string;vendor?:string;secret?:string},readonly local:()=>unknown){}
  private async fetchJson(url:string,options:RequestInit={}){
    const res=await fetch(url,{...options,signal:AbortSignal.timeout(2500)});
    const data=await res.json().catch(()=>null);
    if(!res.ok)throw new RequestError(res.status,typeof data?.error==='string'?data.error:'Simulator is not ready');
    return data;
  }
  private headers(){return {'Content-Type':'application/json','x-sim-key':this.endpoints.secret??''};}
  private vendorPath(path:string){
    if(!this.endpoints.vendor)throw new RequestError(503,'Message simulator is unavailable.');
    return this.endpoints.vendor+'/internal/demo/messages'+path;
  }
  async overview(){
    const entries=[
      ['applications',this.endpoints.payments],['evaluation',this.endpoints.evaluation]
    ] as const;
    const services=await Promise.all(entries.map(async ([service,url])=>{
      if(!url)return {service,available:false};
      try{return {...await this.fetchJson(url+'/internal/demo/traffic'),available:true};}
      catch{return {service,available:false};}
    }));
    let messages=null;
    try{messages=await this.fetchJson(this.vendorPath(''),{headers:this.headers()});}catch{}
    return {services:[services[0],{...(this.local() as object),available:true},services[1]],messages,measuredAt:new Date().toISOString()};
  }
  async settings(body:unknown){
    return this.fetchJson(this.vendorPath('/settings'),{method:'PUT',headers:this.headers(),body:JSON.stringify(body)});
  }
  async send(body:unknown){
    return this.fetchJson(this.vendorPath('/burst'),{method:'POST',headers:this.headers(),body:JSON.stringify(body)});
  }
}
