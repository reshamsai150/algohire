import assert from 'node:assert/strict';
import test from 'node:test';
import {feedback,failure,RequestError} from '../web/feedback.js';

test('candidate gets plain language and the next action for expected demo states',()=>{
  assert.match(feedback('payment',{status:'pending'}).hint??'',/Click Pay again/);
  assert.equal(feedback('payment',{status:'confirmed'}).headline,'Simulation payment confirmed');
  assert.match(failure('card',new RequestError(404,null)).hint??'',/Allocate demo seats/);
  assert.equal(failure('pdf',new RequestError(409,{})).tone,'warn');
  assert.equal(failure('payment',new RequestError(502,null)).tone,'error');
  assert.equal(feedback('payment',null).tone,'error');
});
