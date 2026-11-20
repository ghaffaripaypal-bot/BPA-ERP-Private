/* Push only: never intercept requests or cache authenticated pages/API responses. */
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
const allowedViews=new Set(['dashboard','purchase','nonconformities','injection-plan','work-orders','cleanroom-requests','injection-materials','transfer','chat','daily-reports']);
function destination(value){
 try{const url=new URL(String(value||''),self.location.origin);if(url.origin===self.location.origin&&url.pathname==='/'&&allowedViews.has(url.searchParams.get('view')))return url.href;}catch{ /* best-effort: failure is intentionally ignored */ }
 return self.location.origin+'/?view=dashboard';
}
self.addEventListener('push',event=>{
 let data;try{data=event.data?.json();}catch{ /* best-effort: failure is intentionally ignored */ }if(!data||typeof data.body!=='string')return;
 event.waitUntil(self.registration.showNotification('سامانه کارخانه',{
  body:data.body.slice(0,180),dir:'rtl',lang:'fa',tag:String(data.tag||'bpa-action').slice(0,100),
  icon:'/app-icon-192.png',badge:'/app-icon-192.png',data:{url:destination(data.url)},
 }));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const url=destination(event.notification.data?.url);
 event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const current=windows.find(client=>client.url===url);if(current)return current.focus();return self.clients.openWindow(url);})());
});
