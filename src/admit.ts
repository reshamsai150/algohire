import QRCode from 'qrcode';
import type {Objects} from './objects.js';
export type Card={candidate:string;slot:string;revision:number;verificationUrl?:string};
export const cardKey=(c:Card)=>{
  if(!/^[a-z0-9-]+$/i.test(c.candidate)||!Number.isSafeInteger(c.revision)||c.revision<1)throw new Error('invalid card');
  return 'cards/'+c.candidate+'/v'+c.revision;
};
export function renderCard(c:Card){
  const escape=(x:string)=>x.replace(/[^ -~]/g,'?').replace(/[()\\]/g,'\\$&');
  const lines=['ParikshaHub - Sample Admit Card','Candidate: '+c.candidate,'Centre / shift: '+c.slot,'Card revision: '+c.revision,'Synthetic data - not valid for an exam'];
  const qr=c.verificationUrl?QRCode.create(c.verificationUrl,{errorCorrectionLevel:'M'}).modules:undefined;
  let graphics='q 0.94 0.96 0.96 rg 410 610 105 140 re f 0.27 0.43 0.44 rg 430 631 65 46 re f 447 689 30 30 re f Q\n';
  if(qr){
    graphics+='q 1 1 1 rg 48 468 '+(qr.size+8)*3+' '+(qr.size+8)*3+' re f 0 0 0 rg\n';
    for(let row=0;row<qr.size;row++)for(let col=0;col<qr.size;col++){
      if(qr.get(row,col))graphics+=(60+col*3)+' '+(480+(qr.size-row-1)*3)+' 3 3 re f\n';
    }
    graphics+='Q\n';
  }
  const stream=graphics+'BT /F1 16 Tf 60 740 Td '+lines.map((x,i)=>(i?'0 -32 Td ':'')+'('+escape(x)+') Tj').join(' ')+' ET\n';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'endstream'
  ];
  let pdf='%PDF-1.4\n';
  const offsets=[0];
  for(const obj of objects){offsets.push(Buffer.byteLength(pdf));pdf+=offsets.length-1+' 0 obj\n'+obj+'\nendobj\n';}
  const x=Buffer.byteLength(pdf);
  pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')
      +'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n';
  return Buffer.from(pdf);
}
export async function ensureCard(store:Objects,card:Card){
  const key=cardKey(card),expected=renderCard(card);
  try{
    const existing=await store.get(key);
    if(!existing.equals(expected))throw new Error('conflicting data on the same card revision');
    return false;
  }catch(e){
    if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;
    await store.put(key,expected);
    return true;
  }
}
export const demoCard=(i:number,seed:number):Card=>({candidate:'demo-'+seed+'-'+i,slot:'Centre '+((i+seed)%450+1)+' / Shift '+(i%3+1),revision:1});
