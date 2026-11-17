// Local-only manifest preparation. This script never connects to ERP or writes
// factory data. Review the preview returned by the owner-only API before apply.
import {readFile,writeFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {createHash} from 'node:crypto';
import * as XLSX from 'xlsx';
import {weightManifestFromWorkbook} from '../app/lib/injection-weight-workbook.mjs';

const [sourcePath,outputPath,effectiveDate,reason,...extra]=process.argv.slice(2);
if(!sourcePath||!outputPath||!effectiveDate||!reason||extra.length){
 console.error('Usage: node scripts/prepare-injection-weight-xlsx.mjs <completed.xlsx> <new-preview.json> <YYYY/MM/DD> <reason>');
 process.exitCode=2;
}else{
 try{
  const bytes=await readFile(sourcePath),sourceSha256=createHash('sha256').update(bytes).digest('hex');
  const wb=XLSX.read(bytes,{type:'buffer',cellFormula:true});
  const manifest=weightManifestFromWorkbook(wb,{operationId:'IWS-'+sourceSha256,sourceName:basename(sourcePath),sourceSha256,effectiveDate,reason});
  const payload={action:'preview',sourceName:basename(sourcePath),workbookBase64:bytes.toString('base64'),effectiveDate,reason};
  await writeFile(outputPath,JSON.stringify(payload,null,2)+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
  console.log(`Prepared ${manifest.rows.length} rows for owner preview. No ERP data was changed.`);
 }catch(error){console.error(error instanceof Error?error.message:'Failed to prepare workbook');process.exitCode=1;}
}
