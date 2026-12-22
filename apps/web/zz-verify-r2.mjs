import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
const S='/private/tmp/claude-501/s/371075795554/scratchpad',PW=readFileSync(S+'/test-password','utf8').trim(),A='http://localhost:24930',O='http://other.localhost:24930'
const b=await chromium.launch({headless:true})
const as=async who=>{const pwd=who==='Administrator'?'admin':PW,c=await b.newContext({viewport:{width:1280,height:800}});c.setDefaultTimeout(12000);const p=await c.newPage();p.on('pageerror',e=>console.log('PAGEERROR',e.message));p.dels=[];p.on('response',r=>{if(r.request().method()==='DELETE')p.dels.push(r.status())})
 await c.request.post(O+'/api/login',{data:{usr:who,pwd}});await p.goto(A+'/featherbase/login');await p.waitForLoadState('networkidle');await p.getByRole('textbox').first().fill(who);await p.locator('input[type=password]').fill(pwd);await p.keyboard.press('Enter')
 await p.waitForURL(u=>!u.pathname.includes('login')).catch(async e=>{console.log('LOGIN STUCK',who,p.url(),(await p.innerText('body')).slice(0,400));await p.screenshot({path:S+'/shots/v2-login.png'});throw e});return{c,p}}
const app=async p=>{await p.goto(O+'/other/?task=TASK-2');await p.waitForLoadState('networkidle');await p.getByTestId('attachments-panel').waitFor()}
const admin=async p=>{await p.goto(A+'/featherbase/admin/table/other.task/row/TASK-2');await p.waitForLoadState('networkidle');await p.getByRole('tab',{name:'Activity'}).click();await p.getByTestId('attachments-panel').waitFor();await p.waitForTimeout(500)}
const txt=async p=>(await p.getByTestId('attachments-panel').innerText()).replace(/\n+/g,' | ')+` {attach ${await p.getByTestId('attach-file').count()} x ${await p.getByTestId('attachment-delete').count()} err ${await p.getByTestId('attach-error').count()}}`
const T=x=>({name:x,mimeType:'text/plain',buffer:Buffer.from('body')})
const link=(p,n)=>p.getByRole('link',{name:n,exact:true})
const up=async(p,n)=>{await p.getByTestId('attach-file-input').setInputFiles(T(n));await link(p,n).waitFor()}
const open=async(x,n)=>{const [q]=await Promise.all([x.c.waitForEvent('page'),link(x.p,n).click()]);await q.waitForLoadState();const r=q.url().slice(0,60)+' '+JSON.stringify(await q.innerText('body'));await q.close();return r}
const ad=await as('Administrator'),ed=await as('editor@example.com'),rm=await as('remover@example.com'),rd=await as('reader@example.com')
for(const [n,h,go,other] of [['app',O,app,admin],['admin',A,admin,app]]){console.log('==',n)
 const f=`e-${n}.txt`;await go(ed.p);await up(ed.p,f);await other(ad.p);console.log('e add',await txt(ed.p),'| other side',await link(ad.p,f).count())
 const l=await (await ad.c.request.get(h+'/api/view_as/people?q=editor')).json();const s=await ad.c.request.post(h+'/api/view_as/start',{data:{person:(l.people??l)[0].person}})
 await go(ad.p);console.log('a acting',s.status(),await txt(ad.p),await open(ad,f));await ad.p.screenshot({path:`${S}/shots/v2-acting-${n}.png`})
 console.log('a exit',(await ad.c.request.post(h+'/api/view_as/exit')).status());await go(ad.p);console.log('a admin own',await txt(ad.p));await go(ed.p);console.log('a editor own',await txt(ed.p))
 const d=`dbl-${n}.txt`;await up(ad.p,d);ad.p.dels.length=0;await ad.p.getByRole('button',{name:'Remove '+d}).dblclick();await ad.p.waitForTimeout(1200);console.log('b',await txt(ad.p),'DELETEs',ad.p.dels)
 const g=`gone-${n}.txt`;await up(ad.p,g);await go(rm.p);await ad.p.getByRole('button',{name:'Remove '+g}).click();await link(ad.p,g).waitFor({state:'detached'});console.log('c stale row present',await link(rm.p,g).count());await rm.p.getByRole('button',{name:'Remove '+g}).click();await rm.p.waitForTimeout(1200);console.log('c',await txt(rm.p));await rm.p.screenshot({path:`${S}/shots/v2-gone-${n}.png`})
 const L=(n==='app'?'P':'Q').repeat(130)+'.txt';await go(ed.p);await up(ed.p,L);console.log('d err',await ed.p.getByTestId('attach-error').count(),await open(ed,L));await ed.p.screenshot({path:`${S}/shots/v2-long-${n}.png`})
 await go(rm.p);const u=await link(rm.p,f).getAttribute('href');await rm.p.getByRole('button',{name:'Remove '+f}).click();await link(rm.p,f).waitFor({state:'detached'});await other(rd.p);console.log('e remove: other side',await link(rd.p,f).count(),(await rd.c.request.get(A+u)).status(),(await rd.c.request.get(O+u)).status())
}
for(const f of (await (await ad.c.request.get(A+'/api/files/other.task/TASK-2')).json()).files)if(f.file_name!=='photo.png')await ad.c.request.delete(A+'/api/table/File/'+f.row_id)
await app(ad.p);console.log('left',await txt(ad.p));await b.close()
