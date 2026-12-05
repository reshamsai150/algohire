import {scenario1} from './scenario-payment.js';
import {runAllocation} from './allocation.js';
import {scenario10} from './scenario-scoring.js';
import {scenario4,scenario7} from './scenario-io.js';
const [scenario,seedArg,sizeArg]=process.argv.slice(2);
const seed=seedArg===undefined?42:Number(seedArg);
if(!Number.isSafeInteger(seed)||!['1','2','4','7','10'].includes(scenario??'')){
  console.error('Usage: npm run scenario -- <1|2|4|7|10> [integer-seed] [scenario-2-size]');process.exitCode=2;
} else if(scenario==='1'){
  console.log(JSON.stringify({scenario:1,mode:'embedded PostgreSQL + real HTTP',...await scenario1(seed,sizeArg==='callback-first')},null,2));
} else if(scenario==='2'){
  console.log(JSON.stringify({scenario:2,mode:'allocation engine only',...runAllocation(sizeArg===undefined?900_000:Number(sizeArg),seed)},null,2));
} else if(scenario==='4'){
  console.log(JSON.stringify({scenario:4,mode:'local filesystem and subprocess',...await scenario4(seed)},null,2));
} else if(scenario==='7'){
  console.log(JSON.stringify({scenario:7,mode:'embedded PostgreSQL + local object adapter',...await scenario7(seed)},null,2));
} else {
  console.log(JSON.stringify({scenario:10,mode:'scoring engine only',...scenario10(seed)},null,2));
}
