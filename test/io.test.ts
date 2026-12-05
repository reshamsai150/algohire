import test from 'node:test';
import {scenario4,scenario7} from '../src/scenario-io.js';
test('scenario 4 core: a killed PDF process restarts with no gaps or extra PDFs',async()=>{await scenario4();});
test('scenario 7 core: retain parts across DB reopen and dedupe across two hubs',async()=>{await scenario7();});
