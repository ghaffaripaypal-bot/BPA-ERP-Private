import {useState} from 'react';import {createRoot} from 'react-dom/client';
import {Login} from '../../app/page';import {SecondFactorSettings} from '../../app/components/SecondFactor';
import '../../app/globals.css';import '../../app/release-theme.css';
if(!['127.0.0.1','localhost'].includes(location.hostname))throw Error('Local fixture only');
let enabled=false,method='totp';const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
window.fetch=async(input,init)=>{const path=new URL(String(input),location.origin).pathname;const p=init?.body?JSON.parse(String(init.body)):{};
 if(path==='/api/profile/mfa'){if(!init?.method)return Response.json({enabled,method:enabled?method:'none',totpAvailable:true,recoveryRemaining:8});
 if(String(p.action).startsWith('begin')){method=p.method;return Response.json({token:'local-fixture-token',method,secret:method==='totp'&&!enabled?secret:undefined,uri:method==='totp'&&!enabled?`otpauth://totp/BPA%20ERP:local?secret=${secret}&issuer=BPA%20ERP`:undefined,message:'فقط شبیه‌سازی محلی؛ پیامکی ارسال نشده است.'});}
 if(p.code!=='123456')return Response.json({error:'کد نادرست است؛ فعال‌سازی انجام نشد.'},{status:400});enabled=p.action==='confirm-enroll';return Response.json({enabled,method:enabled?method:'none',totpAvailable:true,recoveryRemaining:8,recoveryCodes:enabled?Array.from({length:8},(_,i)=>'LOCALRECOVERYCODE000'+i):[]});}
 if(path==='/api/auth/mfa')return p.code==='123456'?Response.json({user:{id:'LOCAL'}}):Response.json({error:'کد نادرست است؛ دوباره بررسی کنید.'},{status:400});
 if(path==='/api/auth/sms-login')return Response.json({challengeId:'LOCAL',message:'فقط شبیه‌سازی محلی'});
 throw Error('Unexpected local path '+path);
};
function Harness(){const [entered,setEntered]=useState(false);return location.search.includes('profile')?<main dir="rtl" style={{maxWidth:900,padding:16,margin:'auto'}}><SecondFactorSettings/></main>:entered?<h1>ورود آزمایشی موفق</h1>:<Login onLogin={async()=>({secondFactorRequired:true,method:'totp'})} onSmsLogin={()=>setEntered(true)}/>;}
createRoot(document.getElementById('root')!).render(<Harness/>);
