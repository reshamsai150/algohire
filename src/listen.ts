import type {AddressInfo} from 'node:net';
import {createServer} from 'node:http';
import type {Express} from 'express';
export async function listen(app:Express,port=0,host='127.0.0.1'){
  const server=createServer(app);
  await new Promise<void>((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,host,()=>{server.off('error',reject);resolve();});
  });
  const address=server.address() as AddressInfo;
  return {url:'http://'+(host==='0.0.0.0'?'127.0.0.1':host)+':'+address.port,close:()=>new Promise<void>((resolve,reject)=>{
    server.close(e=>e?reject(e):resolve());
    server.closeAllConnections();
  })};
}
