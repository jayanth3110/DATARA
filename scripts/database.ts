import 'dotenv/config';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { collections, readArchive, seal, type Archive } from '../server/archive';
import { connect, transaction, importEmpty, readState } from '../server/postgres';

function report(a: Archive) {
  console.table(Object.fromEntries(collections.map(k => [k,a.store[k].length])));
  console.log('Sessions:', a.sessions.length, 'Current rows:',a.store.datasets.reduce((t:number,d:any)=>t+d.rows.length,0),
    'Original rows:',a.store.datasets.reduce((t:number,d:any)=>t+d.originalRows.length,0));
}

async function main() {
  const [command, file, sessions] = process.argv.slice(2);
  if (!file || !['inspect','import','verify','export','restore-json'].includes(command))
    throw Error('Usage: npm run db -- inspect|import|verify|export|restore-json FILE [SESSIONS|--without-sessions]');
  const source = command === 'export' ? undefined : readArchive(fs.readFileSync(file,'utf8'),
    sessions === '--without-sessions' ? '[]' : sessions ? fs.readFileSync(sessions,'utf8') : undefined);
  if (source) {
    report(source);
    if (command === 'inspect') return;
    if (command === 'restore-json') {
      const dir = process.env.DATARA_RECOVERY_DIR;
      if (!dir) throw Error('Set DATARA_RECOVERY_DIR to a new directory.');
      const {encryptStringAtRest,getEncryptionKeyInfo} = await import('../server/security');
      const key = getEncryptionKeyInfo().key;
      if (!key) throw Error('Set DATA_ENCRYPTION_KEY for recovery.');
      fs.mkdirSync(dir,{mode:0o700});
      const files = [dir+'/datara-store.json',dir+'/datara-sessions.json'];
      [source.store,source.sessions].forEach((data,i)=>fs.writeFileSync(files[i],
        JSON.stringify(encryptStringAtRest(JSON.stringify(data),key)),{flag:'wx',mode:0o600}));
      if (!isDeepStrictEqual(source, readArchive(fs.readFileSync(files[0],'utf8'),fs.readFileSync(files[1],'utf8'))))
        throw Error('Recovery verification failed.');
      console.log('Verified new encrypted recovery directory.');
      return;
    }
  }
  const pool = connect();
  try {
    if (command === 'import' && source) {
      console.log(await transaction(pool,db=>importEmpty(db,source)));
      return;
    }
    const {archive} = await transaction(pool,readState);
    if (command === 'verify') {
      if (!isDeepStrictEqual(source,archive)) throw Error('Database differs from source.');
      console.log('All records match.');
    } else {
      const raw = JSON.stringify(seal(archive));
      if (!isDeepStrictEqual(archive,readArchive(raw))) throw Error('Export verification failed.');
      fs.writeFileSync(file,raw,{flag:'wx',mode:0o600});
      report(archive);
    }
  } finally { await pool.end(); }
}
main().catch(err=>{
  console.error('Operation failed:',err.code || (err instanceof SyntaxError ? 'Invalid JSON' : err.message));
  process.exitCode = 1;
});
