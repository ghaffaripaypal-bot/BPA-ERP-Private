import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {createServer as createNetServer} from 'node:net';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer as createViteServer} from 'vite';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const chromePath='C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
async function reservePort(){const server=createNetServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});const port=server.address().port;await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));return port;}
async function eventually(read,label){const deadline=Date.now()+12000;while(Date.now()<deadline){if(await read())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error(`Timed out waiting for ${label}`);}
function connect(url){const socket=new WebSocket(url),pending=new Map();let sequence=0;socket.addEventListener('message',event=>{const data=JSON.parse(event.data),callback=pending.get(data.id);if(!callback)return;pending.delete(data.id);data.error?callback.reject(Error(data.error.message)):callback.resolve(data.result)});return{ready:new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true})}),send(method,params={}){const id=++sequence;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})},close(){socket.close()}};}
async function evaluate(client,expression){const result=await client.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||'Browser evaluation failed');return result.result.value;}

test('attendance renders small pages and searches all received rows in desktop and phone widths',async t=>{
 let chrome,client,profileDirectory;
 const vite=await createViteServer({root,configFile:false,appType:'spa',logLevel:'error',server:{host:'127.0.0.1',port:0}});
 t.after(async()=>{client?.close();if(chrome?.exitCode===null){const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill();await exited;}if(profileDirectory){const resolved=path.resolve(profileDirectory);if(path.dirname(resolved)!==path.resolve(tmpdir())||!path.basename(resolved).startsWith('bpa-payroll-attendance-'))throw Error('Unsafe profile cleanup path');await rm(resolved,{recursive:true,force:true});}await vite.close()});
 await vite.listen();const vitePort=vite.httpServer.address().port;
 profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-payroll-attendance-'));const chromePort=await reservePort();
 chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${chromePort}`,`--user-data-dir=${profileDirectory}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--window-size=1280,900',`http://127.0.0.1:${vitePort}/tests/fixtures/payroll-attendance.html`],{stdio:'ignore',windowsHide:true});
 let target;await eventually(async()=>{try{target=(await(await fetch(`http://127.0.0.1:${chromePort}/json/list`)).json()).find(row=>row.type==='page');return Boolean(target)}catch{return false}},'Chrome target');
 client=connect(target.webSocketDebuggerUrl);await client.ready;await client.send('Runtime.enable');
 for(const width of [1280,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
  await evaluate(client,'location.reload()');
  const pageSize=width===390?20:100;
  await eventually(()=>evaluate(client,`document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===${pageSize}`),`initial ${pageSize} rows`);
  assert.equal(await evaluate(client,"document.body.innerText.includes('۱٬۵۱۹ رکورد دریافت‌شده')"),true);
  assert.equal(await evaluate(client,"document.documentElement.scrollWidth<=innerWidth"),true);
  assert.equal(await evaluate(client,"document.documentElement.scrollHeight<50000"),true);
  assert.equal(await evaluate(client,"[...document.querySelectorAll('.payroll-page [role=tab]')].every(tab=>tab.getBoundingClientRect().height>=44)"),true);
  assert.equal(await evaluate(client,"document.querySelector('.warehouse-stock-pagination button').getBoundingClientRect().height>=44"),true);
  await evaluate(client,"document.querySelector('.warehouse-stock-pagination button').click()");
  await eventually(()=>evaluate(client,`document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===${pageSize*2}`),'second page');
  await evaluate(client,"(()=>{const input=document.querySelector('input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'کاربر قدیمی قابل جست‌وجو');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,"document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===1 && document.querySelector('.payroll-page .responsive-table tbody').textContent.includes('کاربر قدیمی قابل جست‌وجو')"),'searching row 1519');
  await evaluate(client,"(()=>{const input=document.querySelector('input[type=search]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await eventually(()=>evaluate(client,`document.querySelectorAll('.payroll-page .responsive-table tbody tr').length===${pageSize}`),'search reset');
 }
 await evaluate(client,"location.href='/tests/fixtures/payroll-attendance.html?tab=leaves'");
 await eventually(()=>evaluate(client,"document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes('مرخصی')"),'direct leave tab');
 await evaluate(client,"[...document.querySelectorAll('[role=tab]')].find(tab=>tab.textContent.includes('ثبت غیبت')).click()");
 await eventually(()=>evaluate(client,"location.search==='?tab=absences' && document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes('ثبت غیبت')"),'tab URL update');
 await evaluate(client,'location.reload()');
 await eventually(()=>evaluate(client,"document.querySelector('[role=tab][aria-selected=true]')?.textContent.includes('ثبت غیبت')"),'tab restored after reload');
});
