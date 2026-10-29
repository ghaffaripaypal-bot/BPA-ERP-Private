import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const root=path.dirname(fileURLToPath(import.meta.url));
const require=createRequire(import.meta.url);
// The packaged container installs exactly this direct dependency. Local tests
// use the identical version already installed by the locked Wrangler package.
let miniflare;
try { miniflare=require('miniflare'); }
catch { miniflare=require(require.resolve('miniflare',{paths:[path.dirname(require.resolve('wrangler/package.json'))]})); }
const {Miniflare}=miniflare;
const mime={'.js':'application/javascript','.css':'text/css','.ttf':'font/ttf','.png':'image/png','.json':'application/json','.html':'text/html; charset=utf-8'};
export function assetService(base) {
  return async request=>{
    if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed',{status:405});
    let pathname;try{pathname=decodeURIComponent(new URL(request.url).pathname);}catch{return new Response('Bad path',{status:400});}
    const file=path.resolve(base,'.'+(pathname==='/'?'/index.html':pathname));
    if (!file.startsWith(path.resolve(base)+path.sep)||pathname.includes('\\')||pathname.split('/').some(p=>p.startsWith('.'))) return new Response('Not found',{status:404});
    try {
      const body=await fs.readFile(file);
      return new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':mime[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'}});
    } catch {return new Response('Not found',{status:404});}
  };
}
export async function startTrial({directory=root,host=process.env.TRIAL_HOST||'0.0.0.0',port=Number(process.env.PORT||3000),data=process.env.TRIAL_DATA_DIR||path.join(directory,'trial-data')}={}) {
  const manifest=JSON.parse(await fs.readFile(path.join(directory,'manifest.json'),'utf8'));
  if (manifest.environment!=='liara-trial'||manifest.productionData!==false) throw Error('Refusing non-trial artifact');
  await fs.mkdir(data,{recursive:true});
  const mf=new Miniflare({
    host,port,modules:[{type:'ESModule',path:path.join(directory,'server/worker.js')}],modulesRoot:path.join(directory,'server'),
    compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat'],
    bindings:{BPA_ENVIRONMENT:'liara-trial',TRIAL_VERSION:manifest.version},
    d1Databases:{DB:'bpa-liara-trial'},d1Persist:path.join(data,'db'),
    r2Buckets:['BPA_FILES'],r2Persist:path.join(data,'files'),
    serviceBindings:{ASSETS:assetService(path.join(directory,'public'))},
    // No calls to Cloudflare, the SMS provider, a relay or any other remote API.
    outboundService:()=>new Response('External services disabled in isolated trial',{status:503}),
    logRequests:false,
  });
  try {
    const db=await mf.getD1Database('DB');
    await db.prepare('CREATE TABLE IF NOT EXISTS liara_trial_bootstrap (id TEXT PRIMARY KEY, initialized_at TEXT NOT NULL)').run();
    if (!await db.prepare("SELECT id FROM liara_trial_bootstrap WHERE id='v1'").first()) {
      const bootstrap=JSON.parse(await fs.readFile(path.join(directory,'bootstrap.json'),'utf8'));
      // Apply schema statements individually, retry interrupted local bootstraps,
      // and mark initialization only after every statement succeeds.
      const statements=[
        ...bootstrap.ddl.map(sql=>{
          // The legacy D1 emulator restricts flat compound SELECTs. Group this
          // seven-way set union without changing its rows or deduplication.
          const prefix='CREATE VIEW bom_revision_usage AS\n';
          if(sql.startsWith(prefix)){
            const parts=sql.slice(prefix.length).split('\nUNION '),groups=[];
            for(let i=0;i<parts.length;i+=3)groups.push('SELECT * FROM ('+parts.slice(i,i+3).join(' UNION ')+')');
            sql=prefix+groups.join(' UNION ');
          }
          return sql.replace(/^CREATE (UNIQUE )?(TABLE|INDEX|VIEW|TRIGGER) (?!IF NOT EXISTS)/i,'CREATE $1$2 IF NOT EXISTS ');
        }),
        ...bootstrap.rows.map(sql=>sql.replace(/^INSERT INTO /i,'INSERT OR IGNORE INTO ')),
      ];
      for(let offset=0;offset<statements.length;offset++){
        try{await db.prepare(statements[offset]).run();}
        catch(error){throw new Error('Isolated trial bootstrap statement '+offset+': '+statements[offset].slice(0,110),{cause:error});}
      }
      await db.prepare("INSERT INTO liara_trial_bootstrap VALUES ('v1',?)").bind(new Date().toISOString()).run();
    }
    await mf.ready;
    return mf;
  } catch(e){await mf.dispose();throw e;}
}
if (process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const mf=await startTrial();
  console.log('Isolated Liara trial ready on configured HTTP port. No production bindings or SMS.');
  for(const signal of ['SIGTERM','SIGINT'])process.once(signal,async()=>{await mf.dispose();process.exit(0);});
}
