import fs from 'node:fs';import path from 'node:path';import {DatabaseSync} from 'node:sqlite';
import {createPurchaseMigrationDryRun,applyPurchaseMigration} from './lib/purchase-legacy-migration.mjs';

// Explicit operator tool only. Never imported by application startup or releases.
// Options JSON: {migrationId,cutoff,roundingApprovals:[{requestId,index,from,to}]}.
// First: --dry-run --database COPY.sqlite --options options.json --output plan.private.json
// Then:  --apply --database COPY.sqlite --plan plan.private.json --actor usr-milad-zamani --output result.json
const args=process.argv.slice(2),value=key=>{const i=args.indexOf(key);return i<0?null:args[i+1]},dry=args.includes('--dry-run'),apply=args.includes('--apply');
if(dry===apply)throw Error('Choose exactly --dry-run or --apply');
const database=value('--database'),output=value('--output'),input=value(dry?'--options':'--plan');
if(!database||!output||!input||!fs.existsSync(database))throw Error('Explicit existing database, input and new output paths required');
const dbPath=path.resolve(database),outPath=path.resolve(output),inputPath=path.resolve(input);
if(outPath===dbPath||outPath===inputPath||fs.existsSync(outPath))throw Error('Output must be a new file, separate from database and input');
const db=new DatabaseSync(dbPath,{readOnly:dry,enableForeignKeyConstraints:true});
try{
 const document=JSON.parse(fs.readFileSync(inputPath,'utf8'));
 const result=dry?createPurchaseMigrationDryRun(db,document):applyPurchaseMigration(db,document,{actorId:value('--actor')});
 fs.writeFileSync(outPath,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify(dry?{dryRun:true,digest:result.digest,...result.plan.summary}:{applied:true,...result,afterProof:undefined}));
}finally{db.close();}
