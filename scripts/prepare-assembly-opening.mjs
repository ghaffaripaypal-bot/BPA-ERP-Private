import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import XLSX from 'xlsx';
import {extractAssemblySource} from './lib/assembly-opening-source.mjs';

const [directory,output]=process.argv.slice(2);
if(!directory||!output)throw Error('Usage: node scripts/prepare-assembly-opening.mjs <source-directory> <private-output-json>');
const sources=[];
for(const [family,fileName] of [['stapler','استپلر 07.05.xlsx'],['clips','کلیپس07.05.xlsx'],['trocar','تروکار 07.05  (1).xlsx']]){
 const bytes=await fs.readFile(path.join(directory,fileName));
 sources.push(extractAssemblySource(XLSX.read(bytes,{type:'buffer',cellFormula:true}),{family,fileName,sha256:createHash('sha256').update(bytes).digest('hex')}));
}
const rows=sources.flatMap(s=>s.rows),recipes=sources.flatMap(s=>s.recipes);
const manifest={schema:1,cutoff:'1405/07/29',policy:'owner-approved-provisional-negative-to-zero',daneshStaplerQuantity:0,liveApplied:false,sources:sources.map(({family,fileName,sha256})=>({family,fileName,sha256})),rows,recipes};
await fs.writeFile(output,JSON.stringify(manifest,null,2),{mode:0o600});
console.log(JSON.stringify({rows:rows.length,negativeToZero:rows.filter(r=>r.rawQuantity<0).length,recipes:recipes.length,liveApplied:false}));
