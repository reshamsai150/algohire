import {ensureCard,demoCard} from './admit.js';
import {LocalObjects} from './objects.js';
const [dir,n,s,stop]=process.argv.slice(2);
if(!dir||!n||!s)throw new Error('arguments: directory count seed [pause-after]');
const total=Number(n),seed=Number(s);
const store=new LocalObjects(dir);
let created=0;
for(let i=0;i<total;i++){
  if(await ensureCard(store,demoCard(i,seed))) created++;
  if(stop&&i+1===Number(stop)){
    process.stdout.write('halfway\n');
    await new Promise(resolve=>setTimeout(resolve,60_000));
  }
}
console.log(JSON.stringify({created}));
