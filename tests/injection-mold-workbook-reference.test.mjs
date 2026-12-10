import test from 'node:test';
import assert from 'node:assert/strict';
import {injectionMoldCatalog} from '../app/lib/injection-mold-catalog.mjs';
import {findInjectionWorkbookReference,injectionWorkbookSource} from '../app/lib/injection-mold-workbook-reference.mjs';

test('workbook reference uses the exact part and mold and preserves engineering units',()=>{
 assert.equal(injectionWorkbookSource.sourceSha256,'d1ac9a24181f9b2d711d496b2bd04f4c2cdca0a32e8540bbc2cbe84c585e57d8');
 assert.equal(injectionWorkbookSource.sourceSheet,'Sheet1');
 assert.equal(injectionWorkbookSource.unit,'g');
 const five=findInjectionWorkbookReference('ET014','TM01');
 const ten=findInjectionWorkbookReference('ET050','TM01');
 assert.equal(five.gramsPerPiece,5.19);
 assert.equal(five.sourceRow,4);
 assert.equal(ten.gramsPerPiece,5.35);
 assert.equal(ten.cavities,null);
 assert.equal(ten.runnerGramsPerShot,null);
 assert.equal(findInjectionWorkbookReference('ET015','TM01'),null);
 assert.equal(findInjectionWorkbookReference('EJ021','JM01'),null);
 assert.equal(findInjectionWorkbookReference('ET014','TM05'),null);
 const clip=findInjectionWorkbookReference('HPA-M','CM01');
 assert.equal(clip.cavities,4);
 assert.equal(clip.runnerPerCavityGrams,0.5);
 assert.equal(clip.runnerGramsPerShot,2);
 assert.equal(clip.gramsPerShot,3);
 assert.equal(findInjectionWorkbookReference('ETC003','CM10').runnerConflict,true);
 assert.equal(findInjectionWorkbookReference('ES011','SM04').gramsPerPiece,0.025);
 assert.equal(Object.isFrozen(clip),true);
 const rows=injectionMoldCatalog.flatMap(mold=>mold.catalogCodes.flatMap(code=>findInjectionWorkbookReference(code,mold.code)||[]));
 assert.equal(rows.length,65);
 assert.equal(rows.filter(row=>row.gramsPerPiece!==null).length,64);
 assert.equal(rows.filter(row=>row.cavities!==null).length,45);
});


test('clip cavity and weight evidence follows the stable same-size catalog part only',()=>{
 for(const [mold,oldCode,code,id,sourceRow] of [['CM01','HPA-M','EC001','CAT-6F8CE2D3-F',57],['CM04','HPA-L','EC002','CAT-1C49E196-B',60],['CM07','HPA-XL','EC003','CAT-34145F52-F',63]]){
  const old=findInjectionWorkbookReference(oldCode,mold,id);
  const current=findInjectionWorkbookReference(code,mold,id);
  assert.equal(current.cavities,4);
  assert.equal(current.sourceRow,sourceRow);
  assert.deepEqual(current,{...old,partCode:code});
  assert.equal(findInjectionWorkbookReference(oldCode,mold,'FINISHED'),null);
  assert.equal(findInjectionWorkbookReference(code,mold,'IMPOSTOR'),null);
  assert.equal(findInjectionWorkbookReference(code,'TM01',id),null);
 }
});
