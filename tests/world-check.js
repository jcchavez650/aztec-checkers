// Usage: THREE_DIR=<path to three package> node tests/world-check.js [--shots DIR] [--baseline]
// Optional: PNGJS_DIR (defaults to the scratchpad tools install).
const http=require('http'),fs=require('fs'),path=require('path');
const {chromium}=require('playwright');
const THREE_DIR=process.env.THREE_DIR;
const PNGJS_DIR=process.env.PNGJS_DIR||'/tmp/claude-0/s/175971053801/scratchpad/tools/node_modules/pngjs';
const {PNG}=require(PNGJS_DIR);
const ROOT=path.join(__dirname,'..');
const PORT=8765;
const args=process.argv.slice(2);
const shotsDir=args.includes('--shots')?args[args.indexOf('--shots')+1]:null;
const writeBaseline=args.includes('--baseline');
const BASE_FILE=path.join(__dirname,'baseline-v6.json');
const VIEWPORTS=[{width:1280,height:800},{width:412,height:860}];
const MIME={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.svg':'image/svg+xml','.css':'text/css','.webmanifest':'application/manifest+json'};

const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function setView(page,{th,ph,dist}){
  await page.evaluate(({th,ph,dist})=>{
    const c=window.__azc.cam;
    if(th!==undefined)c.th=c.tTh=th;
    if(ph!==undefined)c.ph=c.tPh=ph;
    if(dist!==undefined)c.dist=c.tDist=dist;
    c.user=true;
  },{th,ph,dist});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
}
async function stats(page){
  // render the scene directly once so info.render covers exactly one scene render (not the last post pass)
  return page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>{
    const z=window.__azc;z.renderer.render(z.scene,z.camera);
    const i=z.renderer.info.render;r({calls:i.calls,triangles:i.triangles});
  })));
}
async function boardLuma(page,viewport){
  const w=viewport.width,h=viewport.height;
  const clip={x:Math.round(w*0.3),y:Math.round(h*0.3),width:Math.round(w*0.4),height:Math.round(h*0.4)};
  const png=PNG.sync.read(await page.screenshot({clip}));
  let s=0;const n=png.width*png.height;
  for(let i=0;i<n;i++){const o=i*4;s+=0.2126*png.data[o]+0.7152*png.data[o+1]+0.0722*png.data[o+2];}
  return s/n;
}

const checks=[];
checks.push({name:'no console errors',fn:async(page,ctx)=>{
  if(ctx.errors.length)throw new Error(ctx.errors.join(' | '));
}});
checks.push({name:'camera range unchanged',fn:async page=>{
  const r=await page.evaluate(()=>{const c=window.__azc.camera;return [c.near,c.far];});
  if(!(r[0]===0.5&&r[1]===140))throw new Error('near/far = '+r);
}});
checks.push({name:'floor removed',fn:async page=>{
  const n=await page.evaluate(()=>{let k=0;window.__azc.scene.traverse(o=>{const g=o.geometry;if(o.isMesh&&g&&g.type==='PlaneGeometry'&&g.parameters.width===140&&g.parameters.height===140)k++;});return k;});
  if(n)throw new Error(n+' 140x140 plane mesh(es) still in scene');
}});
checks.push({name:'board brightness kept',fn:async(page,ctx)=>{
  if(!ctx.baseline)throw new Error('no baseline');
  const l=await ctx.boardLuma(),b=ctx.baseline.boardLuma;
  console.log(`  boardLuma ${l.toFixed(2)} vs baseline ${b} (${((l/b-1)*100).toFixed(1)}%)`);
  if(Math.abs(l/b-1)>0.15)throw new Error(`boardLuma ${l.toFixed(2)} vs ${b}`);
}});
// --- later tasks append checks above this line ---

function serve(){
  return new Promise(res=>{
    const s=http.createServer((req,rsp)=>{
      let p=decodeURIComponent(req.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';
      const f=path.join(ROOT,p);
      if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){rsp.writeHead(404);return rsp.end();}
      rsp.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});
      fs.createReadStream(f).pipe(rsp);
    }).listen(PORT,()=>res(s));
  });
}

(async()=>{
  if(!THREE_DIR){console.error('THREE_DIR is required');process.exit(2);}
  const server=await serve();
  const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const baseline=fs.existsSync(BASE_FILE)?JSON.parse(fs.readFileSync(BASE_FILE,'utf8')):null;
  const newBase={};
  let failed=0;
  for(const vp of VIEWPORTS){
    const key=vp.width+'x'+vp.height;
    const ctxB=await browser.newContext({viewport:vp,deviceScaleFactor:1});
    const page=await ctxB.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    const blocked=new Set(); // URLs this harness itself aborts; their load errors are expected
    page.on('console',m=>{
      if(m.type()!=='error'||/GL Driver Message/.test(m.text()))return;
      if(/Failed to load resource/.test(m.text())&&blocked.has(m.location().url))return;
      errors.push(m.text()+' '+m.location().url);
    });
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.hostname==='cdn.jsdelivr.net'){
        const m=u.pathname.match(/\/npm\/three@0\.128\.0\/(.*)$/);
        const f=m&&path.join(THREE_DIR,m[1]);
        if(f&&fs.existsSync(f))return route.fulfill({status:200,contentType:'text/javascript',body:fs.readFileSync(f)});
        blocked.add(route.request().url());return route.abort();
      }
      if(u.hostname!=='localhost'&&u.hostname!=='127.0.0.1'){blocked.add(route.request().url());return route.abort();}
      if(u.pathname.endsWith('/supabase.js'))return route.fulfill({status:200,contentType:'text/javascript',body:''});
      if(u.pathname.endsWith('/sw.js')){blocked.add(route.request().url());return route.abort();}
      return route.continue();
    });
    await page.goto(`http://localhost:${PORT}/index.html?test`);
    await page.waitForTimeout(1000);
    try{await page.click('#menu button');}catch(e){errors.push('menu click: '+e.message);}
    await page.waitForTimeout(1500);
    await page.waitForTimeout(2000);
    const ctx={viewport:vp,baseline:baseline&&baseline[key],errors,setView,stats,boardLuma:()=>boardLuma(page,vp)};
    if(writeBaseline){
      const st=await stats(page);
      newBase[key]={calls:st.calls,triangles:st.triangles,boardLuma:+(await boardLuma(page,vp)).toFixed(3)};
    }
    for(const c of checks){
      try{await c.fn(page,ctx);console.log(`PASS ${c.name} [${key}]`);}
      catch(e){failed++;console.log(`FAIL ${c.name} [${key}]: ${e.message.split('\n')[0]}`);}
    }
    if(shotsDir){fs.mkdirSync(shotsDir,{recursive:true});await page.screenshot({path:path.join(shotsDir,`default-${key}.png`)});}
    await ctxB.close();
  }
  if(writeBaseline){fs.writeFileSync(BASE_FILE,JSON.stringify(newBase,null,2)+'\n');console.log('wrote '+BASE_FILE+' '+JSON.stringify(newBase));}
  await browser.close();server.close();
  process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
