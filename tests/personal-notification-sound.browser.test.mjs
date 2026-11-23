import test from 'node:test';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.BPA_SOUND_FIXTURE_ORIGIN||'http://127.0.0.1:4185';
test('profile sound stays opt-in, rings once across two tabs, honors background preference and reseeds on reconnect',async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});
 try{
  for(const width of [390,1440]){
   const ctx=await browser.newContext({viewport:{width,height:850}}),errors=[];
   const t=Date.now();let data={serverTime:t,events:[{id:'old',at:t-1000}]};
   await ctx.route('**/__personal-sound-fixture',route=>route.fulfill({json:data}));
   await ctx.addInitScript(()=>{
    const original=AudioBufferSourceNode.prototype.start;
    window.tones=0;window.played=[];AudioBufferSourceNode.prototype.start=function(...args){window.tones++;window.played.push(this.buffer.duration);return original.apply(this,args);};
   });
   const page=await ctx.newPage(),peer=await ctx.newPage();
   for(const p of [page,peer]){p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+'/tests/fixtures/personal-sound.html');}
   const checkbox=p=>p.getByRole('checkbox',{name:'پخش صدای اعلان شخصی'});
   const heard=async()=>await page.evaluate(()=>window.tones)+await peer.evaluate(()=>window.tones);
   const observed=async(p,at)=>p.waitForFunction(time=>document.body.dataset.observed===String(time),at);
   await checkbox(page).waitFor();assert.equal(await checkbox(page).isChecked(),false);
   const radio=(p,name)=>p.getByRole('radio',{name,exact:true});
   assert.equal(await page.getByRole('radio').count(),3);
   assert.equal(await radio(page,'زنگ شیشه‌ای').isChecked(),true);
   for(const [name,duration] of [['زنگ شیشه‌ای',1.42],['ماریمبا',1.29],['پیانوی آرام',1.72]]){
    const preview=page.getByRole('button',{name:'پیش‌شنوایی '+name,exact:true});
    const rect=await preview.boundingBox();assert.ok(rect.width>=44&&rect.height>=44);
    await preview.click();await page.waitForFunction(n=>window.played.at(-1)===n,duration);
    assert.equal(await checkbox(page).isChecked(),false);assert.equal(await radio(page,'زنگ شیشه‌ای').isChecked(),true);
   }
   await radio(page,'ماریمبا').check();await radio(page,'ماریمبا').focus();await page.keyboard.press('ArrowDown');
   assert.equal(await radio(page,'پیانوی آرام').isChecked(),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const previews=await heard();
   await checkbox(page).check();await peer.getByRole('button',{name:'ادامهٔ کار'}).click();
   for(const p of [page,peer])await observed(p,t);
   assert.equal(await heard(),previews+1);
   data={serverTime:t+2000,events:[{id:'one',at:t+1500}]};
   for(const p of [page,peer])await observed(p,t+2000);
   assert.equal(await heard(),previews+2);
   const durations=[...await page.evaluate(()=>window.played),...await peer.evaluate(()=>window.played)];assert.equal(durations.filter(n=>n===1.72).length,3);
   await page.reload();await observed(page,t+2000);assert.equal(await radio(page,'پیانوی آرام').isChecked(),true);
   await peer.bringToFront();await peer.evaluate(()=>Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'}));
   // This tab is the only one observing the next event.
   await page.goto('about:blank');
   const beforeBackground=await peer.evaluate(()=>window.tones);
   data={serverTime:t+4000,events:[{id:'background',at:t+3500}]};
   await observed(peer,t+4000);const backgroundTones=await peer.evaluate(()=>window.tones);assert.equal(backgroundTones,beforeBackground+1);
   await peer.evaluate(()=>window.dispatchEvent(new Event('offline')));
   data={serverTime:t+55000,events:[{id:'backlog',at:t+54000}]};
   await peer.evaluate(()=>window.dispatchEvent(new Event('online')));await observed(peer,t+55000);
   assert.equal(await peer.evaluate(()=>window.tones),backgroundTones);
   await peer.evaluate(()=>delete document.visibilityState);
   await peer.getByRole('button',{name:'پیش‌شنوایی ماریمبا'}).click();assert.equal(await peer.evaluate(()=>window.tones),backgroundTones+1);assert.equal(await radio(peer,'پیانوی آرام').isChecked(),true);
   await checkbox(peer).uncheck();data={serverTime:t+56000,events:[{id:'silent',at:t+56000}]};
   await peer.waitForTimeout(250);assert.equal(await peer.evaluate(()=>window.tones),backgroundTones+1);
   await page.goto(origin+'/tests/fixtures/personal-sound.html?user=different');assert.equal(await checkbox(page).isChecked(),false);
   await page.evaluate(()=>localStorage.setItem('bpa:notification-sound:legacy','on'));
   await page.goto(origin+'/tests/fixtures/personal-sound.html?user=legacy');await checkbox(page).waitFor();assert.equal(await checkbox(page).isChecked(),true);assert.equal(await radio(page,'زنگ شیشه‌ای').isChecked(),true);
   assert.deepEqual(errors,[]);await ctx.close();
  }
 }finally{await browser.close();}
});
