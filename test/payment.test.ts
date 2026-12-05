import test from 'node:test';
import {scenario1} from '../src/scenario-payment.js';

test('scenario 1: lost gateway response, persisted retry, delayed duplicate callback and one charge',async()=>{
  await scenario1(42);
});

test('scenario 1: a signed callback can be the first confirmation after the gateway drops its response',async()=>{
  const outcome=await scenario1(43,true);
  if(outcome.firstConfirmation!=='callback')throw new Error('not a callback-first run');
});
