import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {injectionMoldCatalog,injectionEligibility} from '../app/lib/injection-mold-catalog.mjs';

const text=readFileSync(new URL('../app/data/factory-source-data.ts',import.meta.url),'utf8');
const source=await import('data:text/javascript;base64,'+Buffer.from(ts.transpileModule(text,{compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText).toString('base64'));
const definitions=source.authoritativeInjectionMolds.map(m=>({...m,id:m.code,category:'mold',isActive:1}));
const clipIds={'HPA-M':'CAT-6F8CE2D3-F','HPA-L':'CAT-1C49E196-B','HPA-XL':'CAT-34145F52-F'};
const item=code=>({id:clipIds[code]||code,code,baseUnit:'عدد',isActive:1});

test('all reconciled molds retain their authoritative identity, never invented codes',()=>{
 const codes=[];
 for(const row of injectionMoldCatalog){
  assert.ok(definitions.some(d=>d.code===row.code&&d.name===row.name),row.code);
  for(const code of row.catalogCodes){codes.push(code);assert.deepEqual(injectionEligibility(item(code),definitions).molds.map(m=>m.code),[row.code]);}
 }
 assert.equal(codes.length,new Set(codes).size,'no dual-source or conflicting mold assignment');
});

test('PC shaft and pin use TM21 while steel, packing and merely similar names stay out',()=>{
 for(const code of ['ET051','ET052','ET053'])assert.equal(injectionEligibility(item(code),definitions).molds[0].code,'TM21');
 for(const code of ['ET004','ET005','ET018','EP023','EP029','EP031','EP036','ES-B031','UNKNOWN']){
  const result=injectionEligibility({...item(code),name:'آپرکپ'},definitions);assert.equal(result.molds.length,0);assert.equal(result.status,'unmapped');
 }
});

test('inactive, renamed or duplicated mold and invalid base unit cannot be selected',()=>{
 const valid=definitions.find(m=>m.code==='TM01');
 for(const defs of [[],[{...valid,isActive:0}],[{...valid,name:'قالب دیگر'}],[valid,{...valid,id:'duplicate'}]])assert.equal(injectionEligibility(item('ET014'),defs).status,'unavailable');
 assert.equal(injectionEligibility({...item('ET014'),isActive:0},definitions).molds.length,0);
 assert.equal(injectionEligibility({...item('ET014'),baseUnit:'رول'},definitions).molds.length,0);
});

test('owner-confirmed covers and mold outputs are eligible while unresolved masters remain held',()=>{
 const approved={CM03:['EC007'],CM06:['EC008'],CM09:['EC009'],CM13:['ETC004'],CM15:['ETC005'],SM07:['ES025'],SM08:['ES024'],TM10:['ET039','ET040','ET041'],TM11:['ET035'],TM20:['ET046','ET047','ET048'],TOM01:['EOT003']};
 for(const [mold,codes]of Object.entries(approved))for(const code of codes){
  const result=injectionEligibility(item(code),definitions);assert.equal(result.status,'eligible',code);assert.deepEqual(result.molds.map(x=>x.code),[mold]);
 }
 assert.equal(injectionMoldCatalog.some(x=>['CM11','JM07'].includes(x.code)),false,'unregistered cover S and deferred JNJ conflict remain held');
 for(const code of ['ES008','EO603'])assert.equal(injectionEligibility(item(code),definitions).status,'unmapped','lock and oil are not the confirmed protector or counted part');
 for(const mold of ['TM10','TM20'])assert.equal(Object.hasOwn(injectionMoldCatalog.find(x=>x.code===mold)||{},'yieldRatio'),false,'multiple outputs do not imply output ratios');
});
