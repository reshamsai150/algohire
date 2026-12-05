import {listen} from './listen.js';
import {VendorSimulator,vendorsApp} from './vendor-sim.js';
const app=vendorsApp(new VendorSimulator(),process.env.SIM_CONTROLS_KEY??'local-sim-controls-only',
  process.env.SIM_DEPARTMENT_KEY??'simulation-only',process.env.SIM_DEPARTMENT_DOWN==='1');
const s=await listen(app,3104,process.env.BIND??'127.0.0.1');
console.log('Fake vendors and department simulator ready',s.url);
