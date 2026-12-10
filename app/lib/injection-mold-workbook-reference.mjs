import source from '../data/injection-mold-weights-reviewed.json' with {type:'json'};

import {injectionClipByCode,injectionClipByMold,matchesInjectionClip} from './injection-clip-identities.mjs';

const {sourceName,sourceSha256,sourceSheet,unit}=source;
export const injectionWorkbookSource=Object.freeze({sourceName,sourceSha256,sourceSheet,unit});

const identity=(partCode,moldCode)=>JSON.stringify([partCode,moldCode]);
const byIdentity=new Map(source.rows.map(row=>[identity(row.partCode,row.moldCode),Object.freeze(row)]));

// Worksheet values are source observations in grams. Keep per-piece, per-cavity
// runner, per-shot runner, and total per-shot masses distinct. Held exact keys
// are absent, and the workbook never supplies a material identity or shot count.
export function findInjectionWorkbookReference(partCode,moldCode,catalogItemId){
 if(typeof partCode!=='string'||typeof moldCode!=='string')return null;
 const clip=injectionClipByCode(partCode);
 if(clip&&catalogItemId!==undefined){
  if(clip!==injectionClipByMold(moldCode)||!matchesInjectionClip(clip,{id:catalogItemId,code:partCode}))return null;
  const reference=byIdentity.get(identity(clip.legacyCode,moldCode));
  return reference&&partCode!==clip.legacyCode?Object.freeze({...reference,partCode}):reference||null;
 }
 return byIdentity.get(identity(partCode,moldCode))||null;
}
