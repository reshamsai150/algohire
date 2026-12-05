import {PGlite} from '@electric-sql/pglite';
import {Pool} from 'pg';
import {drizzle as pgDrizzle} from 'drizzle-orm/node-postgres';
import {drizzle as liteDrizzle} from 'drizzle-orm/pglite';
import {migrate as pgMigrate} from 'drizzle-orm/node-postgres/migrator';
import {migrate as liteMigrate} from 'drizzle-orm/pglite/migrator';

export interface Queries {
  rows<T extends Record<string,unknown>>(sql:string, args?:unknown[]):Promise<T[]>;
}
export interface Database extends Queries {
  tx<T>(work:(q:Queries)=>Promise<T>):Promise<T>;
  close():Promise<void>;
}
export async function openDb(migrationsFolder:string, opts:{url?:string; file?:string}={}):Promise<Database> {
  if (opts.url) {
    const pool = new Pool({connectionString:opts.url});
    const init=await pool.connect();
    try {
      await init.query('SELECT pg_advisory_lock(625182612)');
      await pgMigrate(pgDrizzle(init),{migrationsFolder});
    } catch (error) {
      init.release(true);await pool.end();throw error;
    }
    await init.query('SELECT pg_advisory_unlock(625182612)');
    init.release();
    return {
      rows:async <T extends Record<string,unknown>>(sql:string,args:unknown[]=[]) => (await pool.query<T>(sql,args)).rows,
      tx:async work=>{
        const client=await pool.connect();
        try {
          await client.query('BEGIN');
          const result=await work({rows:async (sql,args=[]) => (await client.query(sql,args)).rows});
          await client.query('COMMIT');
          return result;
        } catch(e) {
          await client.query('ROLLBACK'); throw e;
        } finally {client.release();}
      },
      close:()=>pool.end()
    };
  }
  const embedded=new PGlite(opts.file);
  try { await liteMigrate(liteDrizzle(embedded),{migrationsFolder}); }
  catch (error) { await embedded.close(); throw error; }
  return {
    rows:async <T extends Record<string,unknown>>(sql:string,args:unknown[]=[]) => (await embedded.query<T>(sql,args)).rows,
    tx:work=>embedded.transaction(t=>work({rows:async <T extends Record<string,unknown>>(sql:string,args:unknown[]=[]) => (await t.query<T>(sql,args)).rows})),
    close:()=>embedded.close()
  };
}
