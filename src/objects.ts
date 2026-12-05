import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,rename,rm} from 'node:fs/promises';
import {join,dirname} from 'node:path';

export interface Objects {
  put(key:string, bytes:Buffer):Promise<void>;
  get(key:string):Promise<Buffer>;
}
export const sha256=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
export class LocalObjects implements Objects {
  constructor(private readonly root:string){}
  private file(key:string){
    if(!key.split('/').every(x=>/^[a-z0-9_-]+$/i.test(x)))throw new Error('invalid object key');
    return join(this.root,...key.split('/'));
  }
  async put(key:string,bytes:Buffer){
    const path=this.file(key),temp=path+'.'+randomUUID();
    await mkdir(dirname(path),{recursive:true});
    try{await writeFile(temp,bytes,{flag:'wx'});await rename(temp,path);}
    finally{await rm(temp,{force:true});}
  }
  get(key:string){return readFile(this.file(key));}
}
