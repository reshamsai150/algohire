import {defineConfig} from 'drizzle-kit';
export default defineConfig({dialect:'postgresql', schema:'./schema/operations.ts', out:'./migrations/operations'});
