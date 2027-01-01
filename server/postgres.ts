import { Pool } from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { collections, validateArchive, type Archive } from './archive';

export type Sql = { query: (sql: string, params?: any[]) => Promise<{rows: any[]}> };
const names = [...collections, 'sessions'] as const;
type Name = typeof names[number];
const rows = (a: Archive, n: Name): any[] => n === 'sessions' ? a.sessions : a.store[n];
const id = (n: Name, v: any) => n === 'sessions' ? v.tokenHash : v.id;
const settings = (a: Archive) => Object.fromEntries(Object.entries(a.store).filter(([k]) => !collections.some(n => n === k)));

export function connect() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw Error('DATABASE_URL required for PostgreSQL.');
  const url = new URL(connectionString);
  if (Array.from(url.searchParams.keys()).some(k => k.startsWith('ssl'))) throw Error('Configure TLS using DATARA_DB_CA, not URL parameters.');
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  const pool = new Pool({connectionString, max:5, connectionTimeoutMillis:10000,
    ssl: local ? false : {rejectUnauthorized:true, ca: process.env.DATARA_DB_CA?.replace(/\\n/g,'\n')}});
  pool.on('error', () => console.error('PostgreSQL idle connection error.'));
  return pool;
}

export async function transaction<T>(pool: Pool, run: (db: Sql) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const result = await run(db);
    await db.query('COMMIT');
    return result;
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally { db.release(); }
}

// All identifiers come from the fixed archive schema. Read one consistent snapshot.
const snapshotSql = [
  "select -1 as bucket, -1 as position, revision::text as revision, settings as payload from datara.state",
  ...names.map((name, i) => `select ${i}, position, null::text, payload from datara."${name}"`)
].join(' union all ') + ' order by bucket, position';

export async function readState(db: Sql) {
  const result = (await db.query(snapshotSql)).rows;
  const state = result[0];
  if (state?.bucket !== -1) throw Error('Database not initialized. Import a verified archive first.');
  const a: Archive = {store:state.payload, sessions:[]};
  for (const n of collections) a.store[n] = [];
  for (let i=1; i<result.length; i++) {
    const row = result[i];
    rows(a,names[row.bucket]).push(row.payload);
  }
  return {revision:String(state.revision), archive:validateArchive(a)};
}

export class Conflict extends Error {}
export async function writeState(db: Sql, a: Archive, previous?: Awaited<ReturnType<typeof readState>>) {
  validateArchive(a);
  if (!previous) {
    await db.query('insert into datara.state(settings) values ($1::jsonb)',[JSON.stringify(settings(a))]);
  } else {
    const result = await db.query('update datara.state set settings=$1::jsonb, revision=revision+1 where revision=$2 returning revision',
      [JSON.stringify(settings(a)),previous.revision]);
    if (!result.rows.length) throw new Conflict();
  }
  for (const n of names) {
    const table = 'datara."' + n + '"';
    const old = new Map((previous ? rows(previous.archive,n) : []).map((v,i) => [id(n,v),{v,i}]));
    const current = rows(a,n);
    const moved: string[] = [], positions: number[] = [];
    for (let i=0;i<current.length;i++) {
      const v = current[i], key = id(n,v), before = old.get(key);
      old.delete(key);
      if (before && isDeepStrictEqual(before.v,v)) {
        if (before.i !== i) { moved.push(key); positions.push(i); }
        continue;
      }
      await db.query('insert into '+table+'(id,position,payload) values ($1,$2,$3::jsonb)' +
        (previous ? ' on conflict(id) do update set position=excluded.position,payload=excluded.payload' : ''),
        [key,i,JSON.stringify(v)]);
    }
    if (moved.length) await db.query('update '+table+' as t set position=m.pos from ' +
      'unnest($1::text[], $2::integer[]) as m(id,pos) where t.id=m.id',[moved,positions]);
    if (old.size) await db.query('delete from '+table+' where id=any($1::text[])',[[...old.keys()]]);
  }
}

export async function importEmpty(db: Sql, a: Archive) {
  if ((await db.query('select 1 from datara.state')).rows.length) {
    if (isDeepStrictEqual((await readState(db)).archive,a)) return 'Already verified';
    throw Error('Target is populated. Refusing to overwrite.');
  }
  await writeState(db,a);
  if (!isDeepStrictEqual((await readState(db)).archive,a)) throw Error('Read-back verification failed.');
  return 'Imported and verified';
}
