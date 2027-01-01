import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { collections, readArchive, seal, type Archive } from '../server/archive';
import { importEmpty, readState, writeState, Conflict } from '../server/postgres';

async function main(){
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('hex');
  const a:Archive={store:{...Object.fromEntries(collections.map(n=>[n,[]])),usage:{aiRequestsCount:1},
    users:[{id:'u1',email:'test@example.org',passwordHash:'test',passwordSalt:'test'}],
    workspaces:[{id:'w1',members:[],activity:[],invitations:[]}],
    datasets:[{id:'ds',workspaceId:'w1',columns:[],rows:[{x:1},{x:null}],originalRows:[{x:'1'}]}]},
    sessions:[{userId:'u1',tokenHash:'test',createdAt:Date.now()}]};
  const raw=JSON.stringify(seal(a));
  assert.deepEqual(readArchive(raw),a);
  assert.throws(()=>readArchive('{}','[]'));
  assert.throws(()=>readArchive(JSON.stringify({...JSON.parse(raw),ciphertext:'invalid'})));
  assert.throws(()=>readArchive(JSON.stringify(a.store)));
  assert.deepEqual(readArchive(JSON.stringify(a.store),JSON.stringify(a.sessions)),a);
  const pg=new PGlite();
  try {
    await pg.exec(fs.readFileSync('supabase/migrations/001_datara.sql','utf8'));
    await assert.rejects(readState(pg));
    await pg.transaction(db=>importEmpty(db,a));
    assert.equal(await pg.transaction(db=>importEmpty(db,a)),'Already verified');
    const before=await readState(pg);
    assert.deepEqual(before.archive,a);
    const changed=structuredClone(a);
    changed.store.reports.push({id:'r',title:'Report'});
    changed.sessions=[];
    await pg.transaction(db=>writeState(db,changed,before));
    await assert.rejects(pg.transaction(db=>writeState(db,a,before)),Conflict);
    await assert.rejects(pg.transaction(db=>importEmpty(db,a)),/overwrite/);
    await assert.rejects(pg.transaction(async db=>{
      await writeState(db,a,await readState(db));
      throw Error('rollback test');
    }),/rollback test/);
    assert.deepEqual((await readState(pg)).archive,changed);
    const reordered = structuredClone(changed);
    reordered.store.reports.unshift({id:'first',title:'New report'});
    await pg.transaction(async db=>writeState(db,reordered,await readState(db)));
    assert.deepEqual((await readState(pg)).archive,reordered);
    console.log('Archive, PostgreSQL import, verification, rollback and conflict tests passed.');
  } finally {await pg.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
