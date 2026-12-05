import {S3Client,CreateBucketCommand,GetObjectCommand,HeadBucketCommand,PutObjectCommand} from '@aws-sdk/client-s3';
import type {Objects} from './objects.js';

export class S3Objects implements Objects {
  constructor(readonly client:S3Client, readonly bucket:string){}
  async ready(){
    try{await this.client.send(new HeadBucketCommand({Bucket:this.bucket}));}
    catch(e){
      if((e as {$metadata?:{httpStatusCode?:number}}).$metadata?.httpStatusCode!==404)throw e;
      try{await this.client.send(new CreateBucketCommand({Bucket:this.bucket}));}
      catch(error){if(!['BucketAlreadyOwnedByYou','BucketAlreadyExists'].includes((error as Error).name))throw error;}
    }
  }
  async put(key:string, bytes:Buffer){
    await this.client.send(new PutObjectCommand({Bucket:this.bucket,Key:key,Body:bytes,ContentType:key.startsWith('cards/')?'application/pdf':'application/octet-stream'}));
  }
  async get(key:string){
    try{
      const response=await this.client.send(new GetObjectCommand({Bucket:this.bucket,Key:key}));
      if(!response.Body)throw new Error('object store returned no bytes');
      return Buffer.from(await response.Body.transformToByteArray());
    }catch(e){
      if((e as Error).name==='NoSuchKey'){
        const miss=new Error('object missing') as NodeJS.ErrnoException;miss.code='ENOENT';throw miss;
      }
      throw e;
    }
  }
}
export async function objectsFromEnv(bucket:string){
  const {S3_ENDPOINT,S3_ACCESS_KEY,S3_SECRET_KEY}=process.env;
  if(!S3_ENDPOINT||!S3_ACCESS_KEY||!S3_SECRET_KEY)throw new Error('missing object storage configuration');
  const client=new S3Client({endpoint:S3_ENDPOINT,region:'us-east-1',forcePathStyle:true,credentials:{accessKeyId:S3_ACCESS_KEY,secretAccessKey:S3_SECRET_KEY},maxAttempts:3,requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED'});
  const objects=new S3Objects(client,bucket);
  await objects.ready();
  return objects;
}
