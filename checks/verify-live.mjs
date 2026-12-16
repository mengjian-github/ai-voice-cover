import {chromium,webkit} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const url=process.env.SHIPSITE_URL, chrome=process.env.SHIPSITE_BROWSER==='chromium';
const browser=await (chrome?chromium:webkit).launch(chrome?{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']}:{});
const report={controls:[],downloads:[],realInput:[],overflow:[],consoleErrors:[],failedRequests:[]};
const check=(name,ok,detail='')=>{report.controls.push({name,ok:!!ok,detail});assert.ok(ok,name+' '+detail)};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
function sample(seconds,f=220){
 const n=seconds*44100,b=Buffer.alloc(44+n*2);
 b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(44100,24);b.writeUInt32LE(88200,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++){const t=i/44100,phase=2*Math.PI*f*t+Math.sin(t*26);b.writeInt16LE(Math.round((9000*Math.sin(phase)+3600*Math.sin(phase*2))*(.65+.3*Math.sin(t*8))),44+2*i)}
 return {name:`take-${f}.wav`,mimeType:'audio/wav',buffer:b}
}
async function test(phone){
 const p=await browser.newPage({viewport:phone?{width:390,height:844}:{width:1440,height:900},isMobile:phone,hasTouch:phone,acceptDownloads:true});
 if(phone)await p.addInitScript(()=>{delete Navigator.prototype.gpu});
 p.on('console',m=>{if(m.type()==='error'&&!/report.only|\[Report Only\]/i.test(m.text()))report.consoleErrors.push(m.text().slice(0,250))});p.on('pageerror',e=>report.consoleErrors.push(e.message));
 const own=r=>r.url().startsWith(new URL(url).origin+'/');
 p.on('requestfailed',r=>{if(own(r))report.failedRequests.push(r.url()+' '+r.failure()?.errorText)});
 p.on('response',r=>{if(own(r)&&r.status()>=400)report.failedRequests.push(r.url()+' '+r.status())});
 const el=s=>p.locator(s),btn=name=>p.getByRole('button',{name,exact:true});
 async function width(){const [w,v]=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);if(w>v)report.overflow.push([p.url(),w,v])}
 async function settle(){if(p.url()!=="about:blank"){await wait(1500);await p.waitForLoadState("networkidle")}}
 async function visit(path){await settle();await p.goto(new URL(path,url).href,{waitUntil:'networkidle'});await width()}
 await visit('/');
 const start=async()=>{await el('[data-tool-primary]').click();await p.waitForSelector('.listen,[data-capability] [role=alert]',{timeout:480000});check('render',await el('.listen').isVisible(),(await el('[data-capability] [role=alert]').allTextContents()).join(''));await width()};
 async function save(duration){const [d]=await Promise.all([p.waitForEvent('download'),el('.export').click()]);const data=fs.readFileSync(await d.path());const type=data.toString('ascii',0,4)+'/'+data.toString('ascii',8,12), seconds=(data.length-44)/data.readUInt32LE(28);const ok=type==='RIFF/WAVE'&&data.length>44000&&Math.abs(seconds-duration)<1&&data.subarray(44).some(x=>x!==0);report.downloads.push({name:d.suggestedFilename(),ok,type,bytes:data.length});assert.ok(ok,`duration ${seconds} expected ${duration}`);return seconds}
 if(chrome&&!phone&&process.env.SHIPSITE_FIXTURES){
 const manifest=JSON.parse(fs.readFileSync(process.env.SHIPSITE_FIXTURES,'utf8'));const id=manifest.assignments.find(a=>a.tool==='vocal-edit'&&a.input==='back').fixture,f=manifest.fixtures[id],file=path.join(process.cwd(),manifest.dir,f.file);const then=Date.now();const entry={tool:'vocal-edit',fixtures:[id],ok:false,finished:false,seconds:0,detail:''};report.realInput.push(entry);
 await el('#file').setInputFiles(sample(165));await el('#back').setInputFiles(file);await start();const seconds=await save(Math.max(165,Number(f.truth?.seconds)||165));Object.assign(entry,{ok:true,finished:true,seconds:Math.round((Date.now()-then)/1000),detail:`WAV ${seconds.toFixed(1)}s with ${f.file}`});await btn('Start over').click()
 }
 const n=phone?30:10;
 await el('#file').setInputFiles([sample(n),sample(n,110)]);await btn('Swap tracks').click();check('swap',(await el('.tracks span').first().innerText()).includes('110'));await btn('Swap tracks').click();
 await btn('Remove backing').click();check('remove',await el('.tracks span').count()===1);await el('#back').setInputFiles(sample(n,120));await el('#back').setInputFiles(sample(n,130));check('replace backing',(await el('.tracks').innerText()).includes('130'));
 await el('#file').setInputFiles(sample(n,330));check('replace vocal',(await el('.tracks').innerText()).includes('330'));
 await el('.ss-tool-more summary').click();for(const [key,pitch,form] of [['neutral',0,0],['velvet',0,-2],['lift',2,1]]){await el('#effect').selectOption(key);check(key,+await el('#pitch').inputValue()===pitch&&+await el('#form').inputValue()===form)}
 for(const key of ['pitch','form','vocal','level','delay']){const s=el('#'+key),old=+await s.inputValue();await s.press('ArrowRight');check(key,+await s.inputValue()===old+1&&(await s.locator('..').innerText()).includes(String(old+1)))}
 await start();await wait(400);
 if(!phone)for(const selector of ['.tracks','#effect','[data-tool-primary]','.listen','.export','#mode','#seek']){const r=await el(selector).boundingBox();check('screen '+selector,r&&r.y>=-1&&r.y+r.height<=901,JSON.stringify(r))}
 await btn('Play').click();await btn('Pause').waitFor();await p.waitForFunction(()=>document.querySelectorAll('audio')[1].currentTime>.2);await el('#mode').selectOption('original');await p.waitForFunction(()=>!document.querySelector('audio').paused&&document.querySelector('audio').currentTime>.2);check('compare',await el('audio').last().evaluate(a=>a.paused));await btn('Pause').click();await btn('Play').waitFor();check('pause',await el('audio').first().evaluate(a=>a.paused));
 await el('#seek').click({position:{x:90,y:8}});const t=await el('audio').first().evaluate(a=>a.currentTime);check('seek',t>.5,String(t));await el('#mode').selectOption('processed');check('position',Math.abs(await el('audio').last().evaluate(a=>a.currentTime)-t)<.1);await save(n);
 await el('#effect').selectOption('neutral');check('invalidate',!await el('.listen').isVisible());await start();await btn('Start over').click();check('reset',await el('.ss-file').isVisible());
 if(chrome&&!phone){await btn('Record vocal').click();await p.getByText(/Stop recording/).waitFor();await wait(1500);await p.getByText(/Stop recording/).click();check('recording',await p.getByText('Microphone take').isVisible({timeout:5000})||await p.getByText('Microphone take').waitFor().then(()=>true));await btn('Start over').click()}
 for(const slug of ['about','terms','pricing','refund','cookies','privacy','contact'])await visit('/'+slug+'/');
 if(!phone){await el('[name=email]').fill('verification@example.org');await el('[name=message]').fill('Preview QA: testing delivery of a vocal editor support request. No reply needed.');await btn('Send message').click();await p.waitForFunction(()=>document.querySelector('[data-shipsite-status]').textContent);check('contact',(await el('[data-shipsite-status]').innerText()).includes('saved. Thank'))}
 await settle();await p.close()
}
try{await test(false);if(chrome)await test(true)}catch(e){report.controls.push({name:'flow',ok:false,detail:String(e).slice(0,400)});process.exitCode=1}finally{await browser.close();if(report.overflow.length||report.consoleErrors.length||report.failedRequests.length)process.exitCode=1;console.log('VERIFY_LIVE '+JSON.stringify(report))}
