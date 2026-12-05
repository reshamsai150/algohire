import {timingSafeEqual} from 'node:crypto';
export type Role='admin'|'candidate'|'hub';
export const DEMO_EXAM='demo-exam';
export const DEMO_CANDIDATE='demo-0001';
export function authorized(token:string|undefined,role:Role):boolean{
  const expected=process.env['DEMO_'+role.toUpperCase()+'_TOKEN'];
  if(!expected||!token?.startsWith('Bearer '))return false;
  const provided=Buffer.from(token.slice(7)), secret=Buffer.from(expected);
  return provided.length===secret.length&&timingSafeEqual(provided,secret);
}
