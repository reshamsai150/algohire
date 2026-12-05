export type Answer='A'|'B'|'C'|'D';
export type Rule={correct:readonly Answer[];dropped?:boolean};
export type Key={version:number;byShift:Record<number,readonly Rule[]>};
export type Sheet={id:string;sha256:string;candidate:string;shift:number;dob:string;answers:readonly (Answer|null)[]};
type Raw={quarters:number;wrong:number;perQuestion:number[]};
const stringSort=(a:string,b:string)=>a<b?-1:a>b?1:0;
const validAnswer=(a:unknown):a is Answer=>a==='A'||a==='B'||a==='C'||a==='D';
export const round=(x:number)=>Number(x.toFixed(2));
export function rawScore(sheet:Sheet,rules:readonly Rule[]):Raw {
  if(rules.length!==150||sheet.answers.length!==150) throw new Error('expected 150 questions');
  let wrong=0,quarters=0;
  const perQuestion=rules.map((q,i)=>{
    const answer=sheet.answers[i];
    if(answer!==null&&!validAnswer(answer))throw new Error('invalid answer');
    if(!q.dropped&&(!q.correct.length||!q.correct.every(validAnswer)))throw new Error('invalid correct answers');
    const points=q.dropped?4:answer===null?0:q.correct.includes(answer)?4:-1;
    if(points===-1) wrong++;
    quarters+=points;
    return points;
  });
  return {quarters,wrong,perQuestion};
}
class Stats {
  n=0;mean=0;diffSquared=0;
  add(x:number){
    const diff=x-this.mean;
    this.mean+=diff/++this.n;
    this.diffSquared+=diff*(x-this.mean);
  }
  get std(){return this.n===0?0:Math.sqrt(Math.max(this.diffSquared,0)/this.n);}
}
export function scoreRevision(sheets:readonly Sheet[],key:Key,normVersion:number){
  if(!sheets.length||!Number.isSafeInteger(key.version)||!Number.isSafeInteger(normVersion)||key.version<1||normVersion<1)throw new Error('invalid scoring revision');
  const all=new Stats();
  const shifts=new Map<number,Stats>();
  const ids=new Set<string>(),people=new Set<string>();
  const scored=[...sheets].sort((a,b)=>stringSort(a.id,b.id)).map(sheet=>{
    if(ids.has(sheet.id)||people.has(sheet.candidate)||!/^[a-f0-9]{64}$/i.test(sheet.sha256)||!/^\d{4}-\d{2}-\d{2}$/.test(sheet.dob))throw new Error('invalid or duplicate sheet');
    const rules=key.byShift[sheet.shift];
    if(!rules)throw new Error('missing key for shift');
    ids.add(sheet.id);people.add(sheet.candidate);
    const raw=rawScore(sheet,rules);
    const shift=shifts.get(sheet.shift)??new Stats();
    shift.add(raw.quarters/4);shifts.set(sheet.shift,shift);all.add(raw.quarters/4);
    return {sheet,...raw};
  });
  return scored.map(x=>{
    const raw=x.quarters/4, st=shifts.get(x.sheet.shift)!;
    const normalized=round(st.std===0?all.mean:(raw-st.mean)/st.std*all.std+all.mean);
    return {candidate:x.sheet.candidate,dob:x.sheet.dob,shift:x.sheet.shift,sheetId:x.sheet.id,sheetSha256:x.sheet.sha256,
      raw,normalized,wrong:x.wrong,keyVersion:key.version,normVersion,perQuestion:x.perQuestion};
  }).sort((a,b)=>b.normalized-a.normalized||a.wrong-b.wrong||stringSort(a.dob,b.dob)||stringSort(a.candidate,b.candidate))
    .map((row,i)=>({...row,rank:i+1}));
}
type Score=ReturnType<typeof scoreRevision>[number];
export function explainRevision(prior:Score,next:Score){
  if(prior.candidate!==next.candidate||prior.sheetId!==next.sheetId||prior.sheetSha256!==next.sheetSha256)throw new Error('not the same answer sheet');
  return {
    previous:{raw:prior.raw,normalized:prior.normalized,key:prior.keyVersion,normalization:prior.normVersion,rank:prior.rank},
    current:{raw:next.raw,normalized:next.normalized,key:next.keyVersion,normalization:next.normVersion,rank:next.rank},
    changedQuestions:next.perQuestion.flatMap((credit,i)=>credit===prior.perQuestion[i]?[]:[
      {question:i+1,before:prior.perQuestion[i]!/4,after:credit/4}]),
    note:'Normalised marks use the latest distribution across every shift, even when your own raw marks did not change.'
  };
}
