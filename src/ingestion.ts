import {randomUUID} from 'node:crypto';
import type {Database,Queries} from './db.js';
import {sha256,type Objects} from './objects.js';
import {Conflict,Missing} from './payments.js';
type Upload={id:string;hub:string;exam:string;client_key:string;expected_bytes:number;expected_parts:number;expected_sha:string;sheet:string|null};
type Part={part:number;size:number;digest:string;object_key:string};
type Sheet={id:string;exam:string;digest:string;object_key:string;size:number};
export const MAX_UPLOAD=10*1024*1024;
export class Ingestion{
  constructor(readonly db:Database,readonly objects:Objects){}
  private async owned(q:Queries,hub:string,id:string,lock=false){
    const row=(await q.rows<Upload>('SELECT * FROM uploads WHERE id=$1 AND hub=$2'+(lock?' FOR UPDATE':''),[id,hub]))[0];
    if(!row)throw new Missing('unknown upload');
    return row;
  }
  async create(input:{hub:string;exam:string;clientKey:string;parts:number;bytes:number;hash:string}){
    const {hub,exam,clientKey,parts,bytes,hash}=input;
    if(![hub,exam,clientKey].every(x=>/^[a-zA-Z0-9_-]{1,100}$/.test(x))||
      !Number.isSafeInteger(parts)||parts<1||parts>100||
      !Number.isSafeInteger(bytes)||bytes<parts||bytes>MAX_UPLOAD||!/^[a-f0-9]{64}$/.test(hash))throw new Error('invalid upload expectations');
    return this.db.tx(async q=>{
      await q.rows('INSERT INTO uploads (id,hub,exam,client_key,expected_bytes,expected_parts,expected_sha) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (hub,exam,client_key) DO NOTHING',[randomUUID(),hub,exam,clientKey,bytes,parts,hash]);
      const row=(await q.rows<Upload>('SELECT * FROM uploads WHERE hub=$1 AND exam=$2 AND client_key=$3',[hub,exam,clientKey]))[0]!;
      if(row.expected_bytes!==bytes||row.expected_parts!==parts||row.expected_sha!==hash)throw new Conflict('client key reused for a different upload');
      return row.id;
    });
  }
  async status(hub:string,id:string){
    const row=await this.owned(this.db,hub,id);
    const parts=await this.db.rows<Part>('SELECT * FROM upload_parts WHERE upload=$1 ORDER BY part',[id]);
    return {parts:parts.map(x=>({part:x.part,bytes:x.size,sha256:x.digest})),expectedParts:row.expected_parts,sheet:row.sheet};
  }
  async part(hub:string,id:string,index:number,bytes:Buffer){
    const exists=await this.owned(this.db,hub,id);
    if(!Number.isSafeInteger(index)||index<1||index>exists.expected_parts||!bytes.length||bytes.length>exists.expected_bytes)throw new Error('invalid part');
    const digest=sha256(bytes),key='parts/'+id+'/'+index+'/'+digest;
    await this.objects.put(key,bytes);
    await this.db.tx(async q=>{
      const row=await this.owned(q,hub,id,true);
      const previous=(await q.rows<Part>('SELECT * FROM upload_parts WHERE upload=$1 AND part=$2',[id,index]))[0];
      if(previous){
        if(previous.digest===digest)return;
        throw new Conflict('part already has different bytes');
      }
      if(row.sheet)throw new Conflict('upload already completed');
      const total=Number((await q.rows<{total:string}>('SELECT COALESCE(SUM(size),0) AS total FROM upload_parts WHERE upload=$1',[id]))[0]!.total);
      if(total+bytes.length>row.expected_bytes)throw new Conflict('declared upload size exceeded');
      await q.rows('INSERT INTO upload_parts (upload,part,digest,size,object_key) VALUES ($1,$2,$3,$4,$5)',[id,index,digest,bytes.length,key]);
    });
    return {part:index,sha256:digest};
  }
  async finish(hub:string,id:string){
    return this.db.tx(async q=>{
      const row=await this.owned(q,hub,id,true);
      if(row.sheet)return row.sheet;
      const parts=await q.rows<Part>('SELECT * FROM upload_parts WHERE upload=$1 ORDER BY part',[id]);
      if(parts.length!==row.expected_parts)throw new Conflict('some parts are still missing');
      const buffers=[];
      for(const part of parts){
        const buffer=await this.objects.get(part.object_key);
        if(buffer.length!==part.size||sha256(buffer)!==part.digest)throw new Conflict('stored part verification failed');
        buffers.push(buffer);
      }
      const assembled=Buffer.concat(buffers);
      if(assembled.length!==row.expected_bytes||sha256(assembled)!==row.expected_sha)throw new Conflict('whole-sheet verification failed');
      const key='sheets/'+row.exam+'/'+row.expected_sha;
      await this.objects.put(key,assembled);
      await q.rows('INSERT INTO sheets (id,exam,digest,object_key,size) VALUES ($1,$2,$3,$4,$5) ON CONFLICT(exam,digest) DO NOTHING',[randomUUID(),row.exam,row.expected_sha,key,assembled.length]);
      const sheet=(await q.rows<Sheet>('SELECT * FROM sheets WHERE exam=$1 AND digest=$2',[row.exam,row.expected_sha]))[0]!;
      await q.rows('UPDATE uploads SET sheet=$2 WHERE id=$1',[id,sheet.id]);
      return sheet.id;
    });
  }
}
