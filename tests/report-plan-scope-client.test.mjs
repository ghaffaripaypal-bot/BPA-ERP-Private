import test from 'node:test';import assert from 'node:assert/strict';
import {scopeQuery,scopeLocation,scopeSheets,scopeMatches,validScopedKpiResponse} from '../app/lib/report-plan-scope-client.mjs';
const scope={period:'1405/08',include_overdue:true,product_id:'ID'};
test('shared canonical links preserve all three scope fields across real views without documentary date filters',()=>{
 const q=scopeQuery(scope);assert.equal(q,'period=1405%2F08&include_overdue=true&product_id=ID');
 for(const view of ['reports','ppc','progress']){const url=new URL(scopeLocation(view,scope),'https://local');assert.equal(url.searchParams.get('period'),'1405/08');assert.equal(url.searchParams.get('include_overdue'),'true');assert.equal(url.searchParams.get('product_id'),'ID');assert.equal(url.searchParams.has('from'),false);}
 assert.equal(scopeMatches(scope,{...scope}),true);assert.equal(scopeMatches(scope,{...scope,include_overdue:false}),false);
});
test('workbook sheets use full loaded cohort, preserve numeric quantities, partial state and API definitions',()=>{
 const report={scope,complete:false,cohort_complete:false,totals_basis:'known_selected_plans',plan_count:205,target:205,produced:13,produced_in_period:5,overdue:{plan_count:1},plans:Array.from({length:205},(_,i)=>({id:'P'+i,plan_code:'AP'+i,product_name:'محصول',period:'1405/08',overdue:i===0,target:1,produced:0,produced_in_period:0})),issues:[{plan_id:'X',reason:'invalid_plan_month'}],definitions:{produced:'تعریف واقعی API'}};
 const sheets=scopeSheets(report);assert.equal(sheets[0].rows.length,206);assert.equal(sheets[0].rows[1][5],1);const text=JSON.stringify(sheets);assert.match(text,/1405\/08/);assert.match(text,/تعریف واقعی API/);assert.match(text,/invalid_plan_month/);assert.match(text,/جزئی/);const problem=sheets.find(s=>s.name==='مسائل منبع').rows[1];assert.match(problem[2],/ماه برنامه معتبر نیست/);assert.equal(problem[3],'invalid_plan_month');
});
test('client rejects incomplete totals and duplicate plan IDs instead of rendering NaN or false zero',()=>{
 const plan={id:'P',plan_code:'AP',product_name:'محصول',period:'1405/08',target:1,produced:0,produced_in_period:0,scrap:0,today_produced:0};
 const r={scope,as_of_date:'1405/08/01',complete:true,cohort_complete:true,plan_count:1,target:1,produced:0,produced_in_period:0,overdue:{plan_count:0},plans:[plan],product_options:[],issues:[],definitions:{target:'هدف'}};
 assert.equal(validScopedKpiResponse(r,scope),true);assert.equal(validScopedKpiResponse({...r,target:undefined},scope),false);assert.equal(validScopedKpiResponse({...r,plans:[plan,plan],plan_count:2},scope),false);assert.equal(validScopedKpiResponse({...r,plan_count:2},scope),false);assert.equal(validScopedKpiResponse({...r,produced:'0'},scope),false);
});
test('default workbook order is newer plan month then stable natural plan code, independent of API row order',()=>{
 const plans=[{id:'OLD',plan_code:'AP5',period:'1405/07'},{id:'NEW10',plan_code:'AP10',period:'1405/08'},{id:'NEW2',plan_code:'AP2',period:'1405/08'}].map(p=>({...p,target:1,produced:0,produced_in_period:0}));
 const sheets=scopeSheets({scope,plans,complete:true,cohort_complete:true,plan_count:3,overdue:{plan_count:1},issues:[],definitions:{}});assert.deepEqual(sheets[0].rows.slice(1).map(r=>r[0]),['NEW2','NEW10','OLD']);assert.equal(plans[0].id,'OLD','export ordering must not mutate source response');
});

test('workbook completeness covers the exported plan data even when the independent period section is partial',()=>{
 const report={scope,plans:[],complete:false,cohort_complete:true,plan_count:0,overdue:{plan_count:0},issues:[],definitions:{},unlinked_period_production:{complete:false}};
 const rows=scopeSheets(report).find(sheet=>sheet.name==='دامنه و تعریف').rows;
 assert.deepEqual(rows.find(([label])=>label==='کامل بودن داده'),['کامل بودن داده','کامل']);
});

test('workspace scope cannot be satisfied by an unfiltered or differently labeled response',()=>{
 const selection={period:'1405/08',include_overdue:false,product_id:'',product_name:'محصول ویژه'};
 const plan={id:'P',product_id:'P1',product_lineage:{consistent:true},product_name:selection.product_name,period:selection.period,target:1,produced:0,produced_in_period:0,scrap:0,today_produced:0};
 const report={scope:selection,as_of_date:'1405/08/01',complete:true,cohort_complete:true,plan_count:1,target:1,produced:0,produced_in_period:0,overdue:{plan_count:0},plans:[plan],product_options:[],issues:[],definitions:{target:'هدف'}};
 assert.ok(validScopedKpiResponse(report,selection));
 assert.equal(validScopedKpiResponse({...report,scope:{...selection,product_name:undefined}},selection),false);
 assert.equal(validScopedKpiResponse({...report,plans:[{...plan,product_name:'محصول دیگر'}]},selection),false);
 assert.equal(validScopedKpiResponse({...report,plans:[{...plan,product_id:null}]},selection),false);
 assert.equal(validScopedKpiResponse({...report,plans:[{...plan,product_lineage:{consistent:false}}]},selection),false);
 assert.equal(validScopedKpiResponse({...report,plan_count:2,plans:[plan,{...plan,id:'P2',product_id:'P2'}]},selection),false);
 const unknown={...report,plans:[],plan_count:0,complete:false,cohort_complete:false};
 assert.equal(validScopedKpiResponse({...unknown,target:0,produced:0,produced_in_period:0},selection),false);
 assert.equal(validScopedKpiResponse({...unknown,target:null,produced:null,produced_in_period:null},selection),true);
 assert.equal(new URL(scopeLocation('reports',selection),'https://local').searchParams.get('product_name'),selection.product_name);
});
