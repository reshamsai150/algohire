export type Action='apply'|'payment'|'card'|'pdf'|'result'|'receipt'|'allocation'|'upload';
export type Feedback={headline:string;hint?:string;tone?:'good'|'warn'|'error'};
export class RequestError extends Error {
  constructor(readonly code:number,readonly detail:unknown) {super('HTTP '+code);}
}
const row=(x:unknown)=>(x!==null&&typeof x==='object'?x:{}) as Record<string,unknown>;
const real=(x:unknown)=>(typeof x==='number'&&Number.isFinite(x))?x:null;
export function feedback(action:Action,data:unknown):Feedback {
  const x=row(data);
  switch(action){
  case 'apply':
    if(typeof x.application==='string'){
      if(x.existing)return {headline:'Application already exists for this candidate ('+x.application+')',hint:'Duplicate application prevented. Reusing existing ID '+x.application+'.',tone:'warn'};
      return {headline:'Application saved ('+x.application+')',hint:x.waiver?'Fee waiver recorded (₹0). Admin can now allocate your seat.':'Proceed to Pay ₹500 (simulation) using this ID.',tone:'good'};
    }
    break;
  case 'payment':
    if(x.status==='confirmed')return {headline:'Simulation payment confirmed',hint:x.amount===0?'Fee waiver (₹0) confirmed. No payment needed.':'The ₹500 exam fee was recorded once. No real money moved.',tone:'good'};
    if(x.status==='pending')return {headline:'Gateway response interrupted',hint:'Click Pay again. It reuses the same payment reference and won’t create another charge.',tone:'warn'};
    break;
  case 'card':
    if(x.status==='ready'){
      const decision=row(x.decision);
      return {headline:'Your admit card is ready',hint:typeof decision.slot==='string'?'Centre: '+decision.slot+'. Choose Download PDF.':'Choose Download PDF.',tone:'good'};
    }
    if(x.status==='queued')return {headline:'Your seat is allocated',hint:'The background worker is preparing the PDF. Check Admit card status shortly.',tone:'warn'};
    break;
  case 'pdf':
    return {headline:'Admit card downloaded',hint:'Look for demo-admit-card.pdf in your Downloads folder.',tone:'good'};
  case 'result': {
    const score=row(x.score);
    const raw=real(score.raw), normalized=real(score.normalized);
    if(raw!==null&&normalized!==null){
      const previous=real(row(row(x.changes).previous).normalized);
      return {headline:'Your result is published',
        hint:'Raw: '+raw+' · Normalized: '+normalized+(previous===null?'':' · Previous normalized score: '+previous)+'.',tone:'good'};
    }
    break;
  }
  case 'receipt':
    if(x.received===true)return {headline:'Exam Operations received the fee event',hint:'The application service and queue delivered the simulation confirmation.',tone:'good'};
    if(x.received===false)return {headline:'No fee event yet',hint:'Complete the simulated Candidate payment, then check here again.',tone:'warn'};
    break;
  case 'allocation': {
    const count=real(x.allocated);
    if(count!==null)return {headline:count+' demo seats allocated',hint:'The PDFs are queued. Switch to Candidate and check Admit card status.',tone:'good'};
    break;
  }
  case 'upload':
    if(typeof x.sheetId==='string')return {headline:'Synthetic sheet saved',hint:'Uploading identical data again will reuse the existing sheet.',tone:'good'};
    break;
  }
  return {headline:'The service returned an unexpected response',hint:'Try again once, or ask the demo administrator to check the service.',tone:'error'};
}
export function failure(action:Action,error:unknown):Feedback {
  const code=error instanceof RequestError?error.code:null;
  if(code===404) {
    if(action==='payment')return {headline:'No simulation payment yet',hint:'Click Pay ₹500 (simulation) to start.',tone:'warn'};
    if(action==='card'||action==='pdf')return {headline:'No seat allocated yet',hint:'Choose Admin, Use demo login, then Allocate demo seats.',tone:'warn'};
    if(action==='result')return {headline:'No published result yet',hint:'Run the reviewer smoke test to create and publish synthetic results.',tone:'warn'};
  }
  if(code===409&&action==='pdf')return {headline:'Your PDF is still being prepared',hint:'Check Admit card status after a few seconds.',tone:'warn'};
  if(code===409&&action==='apply'){
    const msg=row(error instanceof RequestError?error.detail:null).error;
    return {headline:typeof msg==='string'?msg:'Invalid application details',hint:'Check name, unique Email/Govt ID, DOB, and 3 distinct districts.',tone:'warn'};
  }
  if(code===403)return {headline:'That action needs the correct demo login',hint:'Choose the right role, then click Use demo login.',tone:'warn'};
  if(code===502||code===503||code===504)return {headline:'A backend service isn’t ready',hint:'Wait briefly, then retry once. If it repeats, check docker compose ps and the service logs.',tone:'error'};
  if(error instanceof Error&&action==='upload'&&error.message.startsWith('Choose a small'))return {headline:error.message,tone:'warn'};
  return {headline:'The demo couldn’t complete that action',hint:'Try again once, or ask the demo administrator to check the service.',tone:'error'};
}
