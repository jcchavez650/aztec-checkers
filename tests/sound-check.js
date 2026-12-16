// Usage: THREE_DIR=<path to three package> node tests/sound-check.js
// The Sound button must silence everything (effects, drums, drone) and be remembered; Drums toggles only the drums.
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright');
const THREE_DIR=process.env.THREE_DIR,ROOT=path.join(__dirname,'..'),PORT=8767;
(async()=>{
  const srv=http.createServer((q,r)=>{const f=path.join(ROOT,decodeURIComponent(q.url.split('?')[0]));fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();return;}r.end(d);});}).listen(PORT);
  const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});let fails=0;
  const check=(n,ok,i='')=>{console.log((ok?'PASS ':'FAIL ')+n+(i?'  ('+i+')':''));if(!ok)fails++;};
  try{
    const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.route('**/*',rt=>{const u=new URL(rt.request().url());
      if(u.hostname==='cdn.jsdelivr.net'){const m=u.pathname.match(/\/npm\/three@0\.128\.0\/(.*)$/);const f=m&&path.join(THREE_DIR,m[1]);if(f&&fs.existsSync(f))return rt.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(f)});return rt.abort();}
      if(u.pathname.endsWith('/supabase.js'))return rt.fulfill({status:200,contentType:'text/javascript',body:''});
      if(u.hostname!=='localhost'||u.pathname.endsWith('/sw.js'))return rt.abort();return rt.continue();});
    await page.goto(`http://localhost:${PORT}/index.html?test`);await page.waitForTimeout(3000);
    await page.click('#menu [data-mode="2p"]');await page.waitForTimeout(1500);
    const st=()=>page.evaluate(()=>{const a=window.__azc.AU;return {sfx:a.sfx,music:a.music,out:a.out?a.out.gain.value:null,mus:a.musG?a.musG.gain.value:null,
      sTxt:document.querySelector('#bSfx').textContent,mTxt:document.querySelector('#bMus').textContent,mDis:document.querySelector('#bMus').disabled};});
    await page.click('#bSfx');await page.waitForTimeout(600);let s=await st();
    check('sound off mutes everything',s.sfx===false&&s.out!==null&&s.out<0.01,JSON.stringify(s));
    check('button says off',s.sTxt==='Sound off'&&s.mDis,s.sTxt);
    await page.reload();await page.waitForTimeout(3000);await page.click('#menu [data-mode="2p"]');await page.waitForTimeout(800);
    await page.evaluate(()=>document.body.click());s=await st();
    check('remembered after reload',s.sfx===false&&s.sTxt==='Sound off',JSON.stringify(s));
    await page.click('#bSfx');await page.waitForTimeout(600);s=await st();
    check('sound back on',s.sfx&&s.out>0.8,JSON.stringify(s));
    await page.click('#bMus');await page.waitForTimeout(1200);s=await st();
    check('drums off keeps sound',!s.music&&s.mus<0.02&&s.out>0.8&&s.mTxt==='Drums off',JSON.stringify(s));
    check('no page errors',!errors.length,errors.join(' | '));
  }finally{await browser.close();srv.close();}
  console.log(fails?fails+' FAILED':'ALL PASS');process.exit(fails?1:0);})();
