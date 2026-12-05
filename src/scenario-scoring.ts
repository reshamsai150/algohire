import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {scoreRevision,explainRevision,type Rule,type Sheet,type Answer,type Key} from './scoring.js';
export function scenario10(seed=42){
  const baseline:Rule[]=Array.from({length:150},()=>({correct:['A']}));
  const changed:Rule[]=baseline.map((rule,i)=>i===0?{correct:['B']}:i===1?{correct:['C']}:i===2?{correct:['C','D']}:i===3?{correct:[],dropped:true}:rule);
  const before:Key={version:1,byShift:{1:baseline,2:baseline,3:baseline}};
  const revised:Key={version:2,byShift:{1:changed,2:baseline,3:baseline}};
  const sheets:Sheet[]=Array.from({length:18},(_,i)=>{
    const answers=Array.from({length:150},(_,q):Answer|null=>{
      if(i===0&&q<4)return (['B','C','D',null] as const)[q]!;
      const v=((q*(i+3)+i+(seed>>>0))%13);
      return v<=i%6?'A':v<6?'B':v<8?'C':v===12?null:'D';
    });
    return {id:'sheet-'+String(i).padStart(2,'0'),candidate:'candidate-'+i,shift:1+i%3,dob:'2000-01-'+String(i+1).padStart(2,'0'),
      sha256:createHash('sha256').update(JSON.stringify(answers)).digest('hex'),answers};
  });
  const provisional=scoreRevision(sheets,before,1), final=scoreRevision(sheets,revised,2);
  assert.equal(final.length,sheets.length);
  assert.ok(final.every(r=>r.keyVersion===2&&r.normVersion===2));
  const byPerson=new Map(provisional.map(r=>[r.candidate,r]));
  const explanations=final.map(row=>({candidate:row.candidate,shift:row.shift,...explainRevision(byPerson.get(row.candidate)!,row)}));
  const candidate=explanations.find(x=>x.candidate==='candidate-0')!;
  assert.deepEqual(candidate.changedQuestions.map(q=>q.question),[1,2,3,4]);
  assert.equal(candidate.current.raw-candidate.previous.raw,4.75);
  const unaffected=explanations.filter(r=>r.shift!==1);
  assert.ok(unaffected.every(r=>r.current.raw===r.previous.raw));
  assert.ok(unaffected.some(r=>r.current.normalized!==r.previous.normalized));
  return {seed,scored:sheets.length,renormalizedShifts:[...new Set(final.map(row=>row.shift))].sort(),candidate};
}
