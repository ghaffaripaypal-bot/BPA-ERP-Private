import test from 'node:test';
import assert from 'node:assert/strict';
import {managerAttentionItems,managerAttentionIsEmpty,projectManagerOverview} from '../app/lib/manager-overview-data.mjs';
import {scopeAchievement} from '../app/lib/report-plan-scope-client.mjs';

const baseOptions={period:'1405/08',productId:'',userId:'SAMPLE-MANAGER',capabilities:{production:true,materials:true,tasks:true}};
const plan=overrides=>({id:'PLAN-A',code:'SAMPLE-1405-001',productName:'محصول نمونهٔ الف',productId:'P-A',period:'1405/08',target:1200,produced:760,producedInPeriod:640,remaining:440,achievement:63.3,declarationIds:['R1'],issues:[],...overrides});
const material=overrides=>({id:'["ITEM","عدد"]',catalogItemId:'ITEM',code:'ITEM-1',name:'قطعهٔ نمونه',unit:'عدد',required:200,allocated:160,shortage:40,unknown:false,orderIds:['O1'],orderCodes:['ORD-1'],products:['محصول نمونهٔ الف'],reason:null,responsible:null,dueDate:null,...overrides});
const task=overrides=>({id:'TASK-1',groupId:'g',label:'پیگیری اصلاح نمونه',detail:'',status:'rework_assigned',targetView:'nonconformities',section:'',targetRecordType:'ncr',createdAt:'2026-11-16T08:00:00Z',dueDate:'1405/08/27',deadlineAt:'2026-11-18T08:00:00Z',overdue:true,responsible:null,reason:null,...overrides});
const overview=parts=>({
 scope:{period:'1405/08',productId:''},userId:'SAMPLE-MANAGER',generatedAt:'2026-11-19T08:00:00Z',
 production:{status:'ready',message:'',rows:[],products:[],stats:{planCount:0,target:0,produced:0,remaining:0,achievement:null},definitions:{},issues:[],...parts.production},
 materials:{status:'ready',message:'',rows:[],stats:{shortageRows:0,unknownRows:0},...parts.materials},
 tasks:{status:'ready',message:'',rows:[],stats:{open:0,overdue:0,noDeadline:0},today:'1405/08/28',...parts.tasks},
});

test('attention lists concrete behind-plan, shortage and overdue items and hides zero-count summaries',()=>{
 const items=managerAttentionItems(overview({
  production:{status:'ready',rows:[plan(),plan({id:'PLAN-DONE',code:'DONE',productName:'تکمیل‌شده',remaining:0,achievement:100,produced:100,target:100})]},
  materials:{status:'ready',rows:[material(),material({id:'zero',shortage:0,name:'بدون کسری'})]},
  tasks:{status:'ready',rows:[task(),task({id:'open',overdue:false,label:'کار باز بدون تأخیر'})]},
 }));
 assert.deepEqual(items.map(item=>[item.kind,item.title||item.count]),[
  ['production','محصول نمونهٔ الف'],
  ['material','قطعهٔ نمونه'],
  ['task','پیگیری اصلاح نمونه'],
 ]);
 assert.equal(items.some(item=>item.title==='تکمیل‌شده'||item.title==='بدون کسری'||item.title==='کار باز بدون تأخیر'),false);
 assert.equal(managerAttentionIsEmpty(overview({production:{status:'ready',rows:[plan({remaining:0,achievement:100})]}})),true);
});

test('attention stays empty of fabricated zeros when a section errors, and unknown rows stay explicit',()=>{
 const failed=overview({
  production:{status:'error',message:'دریافت انجام نشد',rows:[],stats:{planCount:null,target:null,produced:null,remaining:null,achievement:null}},
  materials:{status:'ready',rows:[]},
  tasks:{status:'ready',rows:[]},
 });
 assert.deepEqual(managerAttentionItems(failed),[]);
 assert.equal(managerAttentionIsEmpty(failed),false);
 const unknown=overview({materials:{status:'partial',rows:[material({unknown:true,shortage:null,name:'قلم نامشخص'})],stats:{shortageRows:null,unknownRows:1}}});
 const items=managerAttentionItems(unknown);
 assert.equal(items.length,1);
 assert.equal(items[0].kind,'unknown');
 assert.equal(items[0].title,'قلم نامشخص');
});

test('attention caps each kind at three items and points to the source report for the remainder',()=>{
 const items=managerAttentionItems(overview({
  production:{status:'ready',rows:Array.from({length:5},(_,i)=>plan({id:'P'+i,productName:'برنامه '+i}))},
 }));
 assert.equal(items.filter(item=>item.kind==='production').length,3);
 const more=items.find(item=>item.kind==='more');
 assert.equal(more.count,2);
 assert.equal(more.reportMode,'production');
 assert.equal(more.filter,'remaining');
});

test('overall achievement is declared output over target and stays null when a part is missing or the cohort is incomplete',()=>{
 assert.equal(scopeAchievement(2400,1400),58.3);
 assert.equal(scopeAchievement(2400,null),null);
 assert.equal(scopeAchievement(null,1400),null);
 assert.equal(scopeAchievement(0,0),null);
 assert.equal(scopeAchievement(2400,1400,false),null);
 const failed=projectManagerOverview({productionError:Object.assign(new Error('قطع ارتباط'),{status:503})},baseOptions);
 assert.equal(failed.production.status,'error');
 assert.equal(failed.production.stats.achievement,null);
 assert.equal(failed.production.stats.produced,null);
});

test('attention does not claim all-clear when a section is only partial or incomplete',()=>{
 const partial=overview({
  production:{status:'partial',message:'اطلاعات منبع ناقص است',rows:[],stats:{planCount:null,target:null,produced:null,remaining:null,achievement:null}},
  materials:{status:'partial',rows:[],stats:{shortageRows:null,unknownRows:null}},
  tasks:{status:'ready',rows:[]},
 });
 assert.deepEqual(managerAttentionItems(partial),[]);
 assert.equal(managerAttentionIsEmpty(partial),false);
});
