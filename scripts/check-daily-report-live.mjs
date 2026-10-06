const bases=['https://kavkanabadi.site','https://bpa-erp.ghaffaripaypal.workers.dev'];
const results=[];
for(const base of bases){
 for(const method of ['GET','POST']){
  const response=await fetch(base+'/api/daily-reports',{method,headers:{'Cache-Control':'no-cache',...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify({action:'submit'})}:{})});
  const data=await response.json();results.push({base,method,status:response.status,protected:response.status===401&&typeof data.error==='string'&&!data.reports&&!data.users});
 }
}
console.log(JSON.stringify({ok:results.every(r=>r.protected),results},null,2));
if(results.some(r=>!r.protected))process.exit(1);
