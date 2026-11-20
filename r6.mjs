import fs from 'node:fs';
const f='tests/purchase-receipts-api.test.mjs';let s=fs.readFileSync(f,'utf8');
const a="export const permissionsForUser=async u=>u.id==='usr-milad-zamani'?[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}]:[];";
const b="export const permissionsForUser=async u=>globalThis.__shortagePurchase.stageRows(u.id);";
if(!s.includes(a))throw Error('a');s=s.replace(a,b);
const c="globalThis.__shortagePurchase={adapter,get actor(){";
if(!s.includes(c))throw Error('c');
s=s.replace(c,"globalThis.__shortagePurchase={adapter,stageRows:id=>id==='usr-milad-zamani'?[{viewId:'purchase',canView:1},{viewId:'purchase:decision',canView:1}]:fixtureStages.has(id)?[{viewId:'purchase:'+fixtureStages.get(id),canView:1}]:[],get actor(){");
fs.writeFileSync(f,s);
