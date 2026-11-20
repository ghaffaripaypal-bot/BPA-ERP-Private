import {createRoot} from 'react-dom/client';
import Home from '../../app/page';
import {QA_ROLE_TITLE} from '../../app/lib/qa-role.mjs';
import '../../app/globals.css';import '../../app/release-theme.css';import '../../app/appearance.css';
import {scopeFromLocation} from '../../app/lib/report-plan-scope-client.mjs';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
const params=new URLSearchParams(location.search),calls=new Map<string,number>();
// A failed source stays offline until the real retry click reaches the document.
// Capture delegation survives React replacing the retry button during startup.
if(params.has('manual-retry')){
 (window as any).__releaseFixtureOnline=false;
 document.addEventListener('click',event=>{
  const button=event.target instanceof Element?event.target.closest('button'):null;
  if(event.isTrusted&&button?.textContent?.trim()==='تلاش دوباره')(window as any).__releaseFixtureOnline=true;
 },{capture:true});
}
const user={id:'usr-milad-zamani',username:'local.test',displayName:'آزمون محلی',roleTitle:QA_ROLE_TITLE,email:'',mobile:'09120000000',isActive:1,mustChangePin:0,permissions:['dashboard','profile','plan','plan:monthly','progress','module','ppc','work-orders','material-needs','system-alerts','purchase','warehouse','daily-reports','injection-plan'].map(viewId=>({roleTitle:QA_ROLE_TITLE,viewId,canView:1,canRecord:1,canEdit:1,canApprove:1}))};
if(params.has('injection-denied'))Object.assign(user,{id:'usr-abdoli',displayName:'عبدلی آزمون محلی',roleTitle:'مسئول برنامه‌ریزی'});
const plan={id:'PLAN',planCode:'TEST-PLAN',planMonth:'مهر ۱۴۰۵',productName:'محصول محلی',targetCount:100,status:'active',startDate:'1405/07/01',dueDate:'1405/07/30',lotNumber:'LOCAL-LOT'};
const product={id:'PRODUCT',code:'LOCAL-PRODUCT',name:'محصول محلی',family:'محلی',isActive:1,bomStatus:'ready'};
const revision={id:'REVISION',productId:product.id,status:'active',revisionNo:1};
window.fetch=async(input,init={})=>{
 const url=new URL(String(input),location.origin),path=url.pathname,count=(calls.get(path)||0)+1;calls.set(path,count);document.body.dataset.calls=JSON.stringify([...calls]);
 if(init.method&&init.method!=='GET'){
  if(path==='/api/auth/activity')return Response.json({active:true});
  if(path==='/api/auth/logout')return Response.json({loggedOut:true});
  if(path==='/api/profile/login-methods'){
   const p=JSON.parse(String(init.body));return Response.json(p.action==='request'?{challengeId:'local-challenge',message:'کد تأیید شماره ارسال شد؛ برای فعال‌سازی وارد کنید.'}:{smsEnabled:p.action==='enable'});
  }
  throw Error('Unexpected write '+path);
 }
 if(path==='/api/auth/me')return Response.json({user});
 if(path==='/api/injection-weekly-plans'&&params.has('injection-denied'))return Response.json({error:'مجوز مشاهده برنامه تزریق ندارید.'},{status:403});
 await new Promise(r=>setTimeout(r,params.has('slow')?1200:30));
 if(path===(window as any).__releaseFixtureForbidden){(window as any).__releaseFixtureForbiddenResponses=((window as any).__releaseFixtureForbiddenResponses||0)+1;return Response.json({error:'دسترسی منبع آزمایشی فعال نیست.'},{status:403});}
 if(params.get('fail')===path && (params.has('manual-retry') ? !(window as any).__releaseFixtureOnline : count<=(path==='/api/production-progress'?2:1)))return Response.json({error:'خطای محلی دریافت داده؛ تلاش مجدد کنید.'},{status:500});
 if(path==='/api/production-kpis'){const scope=scopeFromLocation(url.search);return Response.json({scope,as_of_date:'1405/08/05',complete:true,cohort_complete:true,totals_basis:'known_selected_plans',plan_count:1,target:100,produced:32,produced_in_period:32,overdue:{plan_count:0},plans:[{id:'PLAN',plan_code:plan.planCode,product_name:plan.productName,product_id:product.id,period:scope.period,target:100,produced:32,produced_in_period:32,today_produced:2,scrap:0,overdue:false}],product_options:[{id:product.id,name:product.name}],issues:[],definitions:{target:'هدف',produced:'خروج تجمعی',produced_in_period:'تولید ماه',today_produced:'امروز',scrap:'ضایعات'}});}
 switch(path){
 case '/api/appearance':return Response.json({preferences:{theme:'light',backgroundKey:''}});
 case '/api/production-plans':return Response.json({plans:[plan]});
 case '/api/production-orders':return Response.json({orders:[{id:'ORDER',orderCode:'LOCAL-ORDER',planId:'PLAN',planCode:'TEST-PLAN',productName:plan.productName,workDate:'1405/07/01',targetCount:100,status:'released',responsibleName:'آزمون محلی',executorUserId:user.id}],executors:[user]});
 case '/api/workflow-records':return Response.json({records:[],nextCursor:null});
 case '/api/production-progress':return Response.json({planTotals:[{planId:'PLAN',completed:32,scrap:0,todayCompleted:2}]});
 case '/api/catalog':return Response.json({products:[product],revisions:[revision],lines:[{id:'BAD-UNIT',bomRevisionId:'REVISION',itemName:'پلاستیک نیازمند بررسی',catalogItemId:'PC',quantity:'68.06 گرم',unit:'کیلوگرم'},{id:'PARTIAL-PC',bomRevisionId:'REVISION',itemName:'پلاستیک از ردیف دیگر',catalogItemId:'PC',quantity:'1',unit:'کیلوگرم'}]});
 case '/api/warehouses':return Response.json({items:[],catalogItems:[{id:'PC',name:'پلاستیک محلی',code:'LOCAL-PC',baseUnit:'کیلوگرم'}],warehouses:[],movements:[]});
 case '/api/purchase-requests':return Response.json({requests:[{id:'PURCHASE',requestNo:'LOCAL-BUY',title:'خرید آزمایشی',status:'pending'}]});
 case '/api/quality-releases':return Response.json({releases:[{id:'QC',status:'pending_qc',productName:'محصول محلی'}],nextCursor:null});
 case '/api/injection-weekly-plans':return Response.json({plans:[],nextCursor:null});
 case '/api/cleanroom-material-requests':return Response.json({requests:[],history:[],nextCursor:null});
 case '/api/push':return Response.json({preferences:{action:true,purchase:true,ncr:true,approval:true},devices:[],configured:false,publicKey:''});
 case '/api/profile/sessions':return Response.json({sessions:[]});
 case '/api/profile/mfa':return Response.json({enabled:false,method:'',totpAvailable:false,recoveryRemaining:0});
 case '/api/profile':return Response.json({user,apiTokens:[],passwordPolicy:{minLength:6}});
 case '/api/profile/login-methods':return Response.json({smsEnabled:false,passwordEnabled:true});
 case '/api/daily-reports':return Response.json({userId:user.id,isManager:true,date:'2026-10-16',today:'2026-10-16',mine:null,dutyStatus:'not-required',reports:[],nextOffset:null,users:[],roster:[]});
 default:return Response.json({});
 }
};
createRoot(document.getElementById('root')!).render(<Home/>);
