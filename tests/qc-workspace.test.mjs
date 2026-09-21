import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {qcOperators,qcResultStatus,resolveQcTemplate,validateQcResults,validateQcScrap} from '../app/lib/qc-workspace.mjs';
import {validateQcVisits} from '../app/lib/qc-visits.mjs';
const template={id:'T',stage:'injection',isActive:1,ready:1,governanceStatus:'Official Controlled Current',catalogItemId:'C',items:[{id:'I'}]};
test('QC entity resolution is exact and fails closed for ambiguous or draft mappings',()=>{
  assert.equal(resolveQcTemplate([template],{stage:'injection',catalogItemId:'C'}).template.id,'T');
  assert.equal(resolveQcTemplate([template],{stage:'injection',catalogItemId:'OTHER'}).template,null);
  assert.equal(resolveQcTemplate([template,{...template,id:'T2'}],{stage:'injection',catalogItemId:'C'}).template,null);
  assert.equal(resolveQcTemplate([{...template,ready:0}],{stage:'injection',catalogItemId:'C'}).template,null);
  const moduleTemplate={...template,stage:'in_process',productId:'P',productFamily:'F',modulePattern:'ماژول ۱'};
  assert.equal(resolveQcTemplate([moduleTemplate],{stage:'in_process',productId:'P',productFamily:'F',moduleName:'ماژول 1'}).template.id,'T');
  assert.equal(resolveQcTemplate([moduleTemplate],{stage:'in_process',productId:'P',productFamily:'F',moduleName:'ماژول 10'}).template,null);
});
test('personnel job title filters are defaults, not authorization boundaries',()=>{
  const people=[{id:'a',jobTitle:'تزریق‌کار'},{id:'b',jobTitle:'مونتاژکار'},{id:'c',jobTitle:'سایر'}];
  assert.deepEqual(qcOperators(people,'injection').map(p=>p.id),['a']);
  assert.deepEqual(qcOperators(people,'in_process').map(p=>p.id),['b']);
  assert.equal(qcOperators(people,'injection',true).length,3);
});
test('each visit has its own required typed results; sample totals count visits once',()=>{
  const items=[{id:'N',criterion:'وزن',isRequired:1,resultType:'number',minValue:580,maxValue:620},{id:'B',criterion:'ظاهر',isRequired:1,resultType:'pass_fail'}];
  const rows=[0,1].flatMap(visitNo=>[{visitNo,templateItemId:'N',resultValue:visitNo===0?'610':'630',status:'pass'},{visitNo,templateItemId:'B',status:'pass'}]);
  assert.deepEqual(validateQcResults(items,rows,2).map(r=>r.status),['pass','pass','fail','pass']);
  assert.throws(()=>validateQcResults(items,rows.slice(0,-1),2));
  assert.throws(()=>validateQcResults(items,[...rows,rows[0]],2));
  assert.equal(qcResultStatus(items[0],'','pass'),'');
  assert.equal(qcResultStatus({resultType:'text'},'','pass'),'');
  assert.equal(validateQcVisits([0,1].map(i=>({inspectionDate:'1405/06/20',inspectionTime:`0${8+i}:00`,sampleSize:4})),100,0).sampleSize,8);
});
test('scrap uses linked BOM catalog identity and never fabricates percentages',()=>{
  const fields=[{label:'ضایعات شفت'}],parts=[{catalogItemId:'C',name:'شفت',quantity:2}];
  const result=validateQcScrap(fields,[{label:'ضایعات شفت',catalogItemId:'C',quantity:3}],parts);
  assert.equal(result[0].quantity,3);assert.equal('percentage' in result[0],false);
  assert.equal(validateQcScrap(fields,[{label:'ضایعات شفت',catalogItemId:'',quantity:0}],[])[0].quantity,0);
  assert.throws(()=>validateQcScrap(fields,[{label:'ضایعات شفت',catalogItemId:'',quantity:1}],[]));
  for(const quantity of [-1,1.2,NaN]) assert.throws(()=>validateQcScrap(fields,[{label:'ضایعات شفت',catalogItemId:'C',quantity}],parts));
  assert.throws(()=>validateQcScrap(fields,[{label:'ضایعات شفت',catalogItemId:'WRONG',quantity:0}],parts));
});
test('Excel source catalog retains provenance, typed tolerances and no filled inspection records',()=>{
  const sources=JSON.parse(readFileSync(new URL('../app/data/qc-source-templates.json',import.meta.url)));
  assert.equal(sources.length,147);assert.equal(sources.reduce((sum,t)=>sum+t.parameters.length,0),570);
  assert.equal(new Set(sources.map(s=>s.key)).size,sources.length);
  assert.ok(sources.every(s=>s.sampleMode==='visits' && /^[a-f0-9]{64}$/.test(s.source.sha256) && !s.source.archive.includes('نمونه')));
  const weights=sources.flatMap(s=>s.parameters).filter(p=>p.resultType==='number');
  assert.ok(weights.some(p=>p.minValue===580 && p.maxValue===620));
  assert.ok(weights.every(p=>p.specification.includes('±')));
});

test('source identities retain cell provenance and quarantine conflicting workbook headers',()=>{
 const sources=JSON.parse(readFileSync(new URL('../app/data/qc-source-templates.json',import.meta.url)));
 const connector=sources.find(s=>s.source.file.endsWith('/اتصال رابط فک فلزی.xlsx'));
 assert.equal(connector.entityCode,'ES022');assert.equal(connector.identitySourceCell,'A3');assert.equal(connector.importIssues.length,0);
 const tyvek=sources.find(s=>s.source.file==='اقلام ورودی بسته‌بندی/تایوک استپلر.xlsx');
 assert.equal(tyvek.entityCode,'ES029');
 assert.ok(sources.filter(s=>s.stage==='injection'&&s.entityCode==='ET015').every(s=>s.importIssues.length));
 assert.ok(sources.find(s=>s.stage==='injection'&&s.source.sheet.includes('حین تولید')).importIssues.length);
});
