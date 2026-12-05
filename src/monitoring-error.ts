export class RequestError extends Error {
  constructor(readonly code:number,message:string){super(message);}
}
