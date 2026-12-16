// Usage: THREE_DIR=<path to three package> node tests/mygames-check.js
// Checks the "My games" list with a fake game server (the real Supabase host is not reachable from tests).
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require('playwright');
const THREE_DIR=process.env.THREE_DIR,ROOT=path.join(__dirname,'..'),PORT=8766;
const MIME={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.glb':'model/gltf-binary','.webmanifest':'application/manifest+json'};

// fake supabase-js: games live in localStorage so they survive reloads
const FAKE=`window.supabase={createClient(){
  const db=()=>JSON.parse(localStorage.getItem('fakedb')||'{}'),save=d=>localStorage.setItem('fakedb',JSON.stringify(d));
  const codes=['MATEO2','DIEGO3','EXTRA4'];
  const q=()=>{let f=null;const o={select(){return o;},eq(k,v){f=[v];return o;},in(k,v){f=v;return o;},
    maybeSingle(){return Promise.resolve({data:db()[f[0]]||null,error:null});},
    then(res,rej){return Promise.resolve({data:f.map(c=>db()[c]).filter(Boolean),error:null}).then(res,rej);}};return o;};
  return {from:q,removeChannel(){},channel(){const c={on(){return c;},subscribe(){return c;}};return c;},
    rpc:async(fn,a)=>{const d=db();
      if(fn==='azc_create'){const code=codes.find(c=>!d[c]);d[code]={code,state:a.p_state,n:0,turn:0,over:false,seat0:a.p_side===0,seat1:a.p_side===1};save(d);return {data:code,error:null};}
      return {data:null,error:null};}};}};`;

(async()=>{
  const srv=http.createServer((req,res)=>{const f=path.join(ROOT,decodeURIComponent(req.url.split('?')[0].split('#')[0]));
    fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end();return;}res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'});res.end(d);});}).listen(PORT);
  const browser=await chromium.launch();let fails=0;
  const check=(name,ok,info='')=>{console.log((ok?'PASS ':'FAIL ')+name+(info?'  ('+info+')':''));if(!ok)fails++;};
  try{
    const page=await browser.newPage({viewport:{width:412,height:860},deviceScaleFactor:2});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    const answers=[];page.on('dialog',d=>d.accept(d.type()==='prompt'?(answers.shift()??''):undefined));
    await page.route('**/*',route=>{const u=new URL(route.request().url());
      if(u.pathname.endsWith('/supabase.js'))return route.fulfill({status:200,contentType:'text/javascript',body:FAKE});
      if(u.hostname==='cdn.jsdelivr.net'){const m=u.pathname.match(/\/npm\/three@0\.128\.0\/(.*)$/);const f=m&&path.join(THREE_DIR,m[1]);
        if(f&&fs.existsSync(f))return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(f)});return route.abort();}
      if(u.hostname!=='localhost')return route.abort();
      if(u.pathname.endsWith('/sw.js'))return route.abort();
      return route.continue();});
    await page.goto(`http://localhost:${PORT}/index.html?test`);await page.waitForTimeout(3000);
    const openPanel=async()=>{await page.evaluate(()=>document.querySelector('#bOnline').click());await page.waitForTimeout(800);};
    const rows=()=>page.$$eval('#myGames .mg',r=>r.map(x=>({name:x.querySelector('b').textContent,st:x.querySelector('span').textContent,cls:x.className})));

    // dad starts a game with each son
    await openPanel();answers.push('Mateo');await page.click('#onl [data-side="0"]');await page.waitForTimeout(3500);
    await openPanel();answers.push('Diego');await page.click('#onl [data-side="0"]');await page.waitForTimeout(3500);
    await openPanel();
    let r=await rows();
    check('two games listed',r.length===2,JSON.stringify(r));
    check('named after each son',r.some(x=>/^Mateo · Aztecs/.test(x.name))&&r.some(x=>/^Diego · Aztecs/.test(x.name)));
    check('newest game marked current',r[0]&&/Diego/.test(r[0].name)&&/cur/.test(r[0].cls));
    check('not joined yet shown',r.every(x=>/join/.test(x.st)),r.map(x=>x.st).join(' / '));

    // both sons join; Mateo's game is waiting on Mateo, Diego's is dad's move
    await page.evaluate(()=>{const d=JSON.parse(localStorage.getItem('fakedb'));d.MATEO2.seat1=true;d.MATEO2.state.t=1;d.MATEO2.turn=1;d.DIEGO3.seat1=true;localStorage.setItem('fakedb',JSON.stringify(d));});
    await page.evaluate(()=>{document.querySelector('#onl').classList.add('hide');document.querySelector('#menu').classList.remove('hide');});
    await openPanel();
    r=await rows();
    const m=r.find(x=>/Mateo/.test(x.name)),dg=r.find(x=>/Diego/.test(x.name));
    check('their move shown',m&&/Their move/.test(m.st),m&&m.st);
    check('your move shown',dg&&/Your move/.test(dg.st)&&/yours/.test(dg.cls),dg&&dg.st);
    await page.screenshot({path:(process.env.SHOT||'/tmp/mygames.png').replace(/\.png$/,'-two.png')});

    // Diego's game: switch while in Mateo's game, then menu button says whose move
    await page.click('#myGames .mg:has-text("Mateo") .go');await page.waitForTimeout(2500);
    check('tap opens that game',await page.evaluate(()=>location.hash==='#g=MATEO2'&&document.querySelector('#onl').classList.contains('hide')),await page.evaluate(()=>location.hash));
    const menuTxt=await page.$eval('#bOnline span',e=>e.textContent);
    check('menu points to the other game',/your move in your game with Diego/.test(menuTxt),menuTxt);

    // Back from inside an online game returns to the online screen with the games list
    await page.click('#bBack');await page.waitForTimeout(1200);
    check('back from online game',await page.evaluate(()=>!document.querySelector('#onl').classList.contains('hide')&&document.querySelectorAll('#myGames .mg').length===2));
    await page.click('#bOnBack');await page.waitForTimeout(300);
    // Back from a game on one screen shows the menu with a way back into that game
    await page.click('#menu [data-mode="2p"]');await page.waitForTimeout(2500);
    await page.click('#bBack');await page.waitForTimeout(400);
    check('back shows menu with return',await page.evaluate(()=>!document.querySelector('#menu').classList.contains('hide')&&!document.querySelector('#bResume').hidden));
    await page.screenshot({path:(process.env.SHOT||'/tmp/mygames.png').replace(/\.png$/,'-menu.png')});
    await page.click('#bResume');await page.waitForTimeout(400);
    check('return to game',await page.evaluate(()=>document.querySelector('#menu').classList.contains('hide')&&window.__azc.G.mode==='2p'));
    await page.screenshot({path:(process.env.SHOT||'/tmp/mygames.png').replace(/\.png$/,'-bar.png')});
    await page.evaluate(()=>document.querySelector('#bOnline').click());await page.waitForTimeout(800);
    // rename and remove
    await openPanel();answers.push('Mateo C');await page.click('#myGames .mg:has-text("Mateo") .ic:has-text("✎")');await page.waitForTimeout(300);
    r=await rows();check('rename',r.some(x=>/^Mateo C · /.test(x.name)),JSON.stringify(r.map(x=>x.name)));
    await page.click('#myGames .mg:has-text("Diego") .ic:has-text("✕")');await page.waitForTimeout(300);
    r=await rows();check('remove from list',r.length===1&&/Mateo/.test(r[0].name));

    // list survives a reload
    await page.reload();await page.waitForTimeout(3000);await openPanel();
    r=await rows();check('remembered after reload',r.length===1&&/Mateo C/.test(r[0].name),JSON.stringify(r));
    check('no page errors',!errors.length,errors.join(' | '));
    await page.screenshot({path:process.env.SHOT||'/tmp/mygames.png'});
  }finally{await browser.close();srv.close();}
  console.log(fails?fails+' FAILED':'ALL PASS');process.exit(fails?1:0);
})();
