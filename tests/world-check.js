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
checks.push({name:'world within reach',fn:async page=>{
  const r=await page.evaluate(()=>{const W=window.__azc.WORLD;return W?W.radius:null;});
  if(typeof r!=='number')throw new Error('WORLD.radius missing');
  console.log(`  WORLD.radius ${r.toFixed(2)}`);
  if(!(r<=88))throw new Error('WORLD.radius '+r);
}});
checks.push({name:'no world shadows',fn:async page=>{
  const r=await page.evaluate(()=>{const W=window.__azc.WORLD;if(!W)return null;let n=0,bad=0;
    W.group.traverse(o=>{if(o.isMesh||o.isPoints){n++;if(o.castShadow!==false)bad++;}});return {n,bad};});
  if(!r)throw new Error('WORLD missing');
  if(!r.n)throw new Error('WORLD.group has no meshes');
  if(r.bad)throw new Error(r.bad+' of '+r.n+' world meshes cast shadows');
}});
checks.push({name:'budget',fn:async(page,ctx)=>{
  if(!ctx.baseline)throw new Error('no baseline');
  const s=await ctx.stats(page),dc=s.calls-ctx.baseline.calls,dt=s.triangles-ctx.baseline.triangles;
  console.log(`  calls ${s.calls} (${dc>=0?'+':''}${dc}), triangles ${s.triangles} (${dt>=0?'+':''}${dt})`);
  if(dc>25||dt>100000)throw new Error(`+${dc} calls, +${dt} triangles over Version 6`);
}});
// Top-down at max zoom-out: render the scene straight to the screen with a magenta background and read
// a 20x20 grid of pixels back (raw render, so the vignette/bloom of the post passes can't hide a gap).
checks.push({name:'top-down covered',fn:async(page,ctx)=>{
  const prev=await page.evaluate(()=>{const c=window.__azc.cam;return {th:c.th,ph:c.ph,dist:c.dist,tTh:c.tTh,tPh:c.tPh,tDist:c.tDist,user:c.user};});
  const bad=[];
  try{
    for(const th of [0,Math.PI/2,Math.PI,3*Math.PI/2]){
      await ctx.setView(page,{th,ph:0.2,dist:48});
      const n=await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>{
        const z=window.__azc,bg=z.scene.background;z.scene.background=new THREE.Color(0xff00ff);
        try{z.renderer.setRenderTarget(null);z.renderer.render(z.scene,z.camera);
          const gl=z.renderer.getContext(),W=gl.drawingBufferWidth,H=gl.drawingBufferHeight,px=new Uint8Array(4);let k=0;
          for(let i=0;i<20;i++)for(let j=0;j<20;j++){
            gl.readPixels(Math.floor((i+0.5)*W/20),Math.floor((j+0.5)*H/20),1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
            if(Math.abs(px[0]-255)<=10&&px[1]<=10&&Math.abs(px[2]-255)<=10)k++;}
          r(k);}
        finally{z.scene.background=bg;}})));
      if(n)bad.push(`th=${th.toFixed(2)}: ${n}/400 sky samples`);
    }
  }finally{
    await page.evaluate(p=>Object.assign(window.__azc.cam,p),prev);
    await page.waitForTimeout(300);
  }
  if(bad.length)throw new Error(bad.join('; '));
}});
// Low tilt from 8 sides: render raw with a magenta background; the bottom 60% of the frame must be all world
// (water, shore, horizon ring): any magenta sample is a gap where the sky shows through below the horizon.
checks.push({name:'low view filled',fn:async(page,ctx)=>{
  const prev=await page.evaluate(()=>{const c=window.__azc.cam;return {th:c.th,ph:c.ph,dist:c.dist,tTh:c.tTh,tPh:c.tPh,tDist:c.tDist,user:c.user};});
  const bad=[];
  try{
    for(let s=0;s<8;s++){const th=s*Math.PI/4;
      await ctx.setView(page,{th,ph:1.3});
      const n=await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>{
        const z=window.__azc,bg=z.scene.background;z.scene.background=new THREE.Color(0xff00ff);
        try{z.renderer.setRenderTarget(null);z.renderer.render(z.scene,z.camera);
          const gl=z.renderer.getContext(),W=gl.drawingBufferWidth,H=gl.drawingBufferHeight,px=new Uint8Array(4);let k=0;
          for(let i=0;i<20;i++)for(let j=0;j<20;j++){ // GL rows count from the bottom: j covers the bottom 60%
            gl.readPixels(Math.floor((i+0.5)*W/20),Math.floor((j+0.5)*0.6*H/20),1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);
            if(Math.abs(px[0]-255)<=10&&px[1]<=10&&Math.abs(px[2]-255)<=10)k++;}
          r(k);}
        finally{z.scene.background=bg;}})));
      if(n)bad.push(`th=${th.toFixed(2)}: ${n}/400 sky samples`);
    }
  }finally{
    await page.evaluate(p=>Object.assign(window.__azc.cam,p),prev);
    await page.waitForTimeout(300);
  }
  if(bad.length)throw new Error(bad.join('; '));
}});
checks.push({name:'sw shell has three scripts',fn:async()=>{
  const get=u=>new Promise((ok,no)=>http.get(`http://localhost:${PORT}${u}`,r=>{let b='';r.on('data',d=>b+=d);r.on('end',()=>ok(b));}).on('error',no));
  const sw=await get('/sw.js'),html=await get('/index.html');
  const urls=[...new Set(html.match(/https:\/\/cdn\.jsdelivr\.net\/npm\/three@0\.128\.0\/[^"']+\.js/g)||[])];
  if(urls.length<5)throw new Error('found only '+urls.length+' three urls in index.html');
  const shell=(sw.match(/SHELL=\[[^\]]*\]/)||[''])[0];
  const missing=urls.filter(u=>!shell.includes(u));
  if(missing.length)throw new Error(missing.length+' three scripts missing from SHELL: '+missing.join(', '));
}});
// Painted horizon wrap point: turn the camera so the canvas seam (cylinder u=0, local +z) is straight ahead,
// then compare the luminance of the 2 columns left of the seam's screen x with the 2 columns right of it,
// over the rows where the ring is on screen.
checks.push({name:'horizon seamless',fn:async(page,ctx)=>{
  const th=await page.evaluate(()=>{const H=window.__azc.WORLD&&window.__azc.WORLD.horizon;if(!H)return null;
    H.updateMatrixWorld(true);const p=H.localToWorld(new THREE.Vector3(0,0,H.geometry.parameters.radiusTop));return Math.atan2(p.x,p.z)+Math.PI;});
  if(th===null)throw new Error('WORLD.horizon missing');
  const prev=await page.evaluate(()=>{const c=window.__azc.cam;return {th:c.th,ph:c.ph,dist:c.dist,tTh:c.tTh,tPh:c.tPh,tDist:c.tDist,user:c.user};});
  let res,ctrl=0;
  const measure=async t=>{
    await ctx.setView(page,{th:t,ph:1.3});
    return page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>{
      const z=window.__azc,H=z.WORLD.horizon,P=H.geometry.parameters,cam=z.camera;
      z.renderer.setRenderTarget(null);z.renderer.render(z.scene,cam);
      const gl=z.renderer.getContext(),W=gl.drawingBufferWidth,Hh=gl.drawingBufferHeight;
      const scr=y=>{const v=H.localToWorld(new THREE.Vector3(0,y,P.radiusTop)).project(cam);return [(v.x+1)/2*W,(v.y+1)/2*Hh];};
      const lo=scr(-P.height/2+0.4),hi=scr(P.height/2),sx=Math.round(lo[0]);
      const y0=Math.max(0,Math.ceil(lo[1])),y1=Math.min(Hh-1,Math.floor(hi[1]));
      if(y1-y0<10)return r({err:`seam rows ${y0}..${y1}`});
      const n=y1-y0+1,px=new Uint8Array(4*9*n);gl.readPixels(sx-4,y0,9,n,gl.RGBA,gl.UNSIGNED_BYTE,px);
      const L=(row,c)=>{const o=(row*9+c)*4;return 0.2126*px[o]+0.7152*px[o+1]+0.0722*px[o+2];};
      // per row: how far each of columns sx-1, sx, sx+1 sticks out from the average of the columns 3px either side
      // of it (a 1-2 texel hairline at the wrap point, ~2-4 screen px after filtering, does; smooth painting doesn't);
      // take the worst row
      const rows=[];for(let row=0;row<n;row++){let m=0;for(let c=3;c<=5;c++)m=Math.max(m,Math.abs(L(row,c)-(L(row,c-3)+L(row,c+3))/2));rows.push(m);}
      rows.sort((a,b)=>a-b);
      r({diff:rows[n-1],p95:rows[Math.floor(0.95*(n-1))],sx,y0,y1});})));};
  try{
    res=await measure(th);
    // photo horizons have real fine detail, so compare the wrap point with ordinary columns of the same ring
    for(const d of [-0.45,-0.2,0.2,0.45]){const c=await measure(th+d);if(!c.err)ctrl=Math.max(ctrl,c.diff);}
  }finally{
    await page.evaluate(p=>Object.assign(window.__azc.cam,p),prev);
    await page.waitForTimeout(300);
  }
  if(res.err)throw new Error(res.err);
  console.log(`  seam x ${res.sx}, rows ${res.y0}..${res.y1}, max |dL| ${res.diff.toFixed(2)} (p95 ${res.p95.toFixed(2)}), elsewhere ${ctrl.toFixed(2)}`);
  if(!(res.diff<Math.max(12,1.25*ctrl)))throw new Error('seam luminance step '+res.diff.toFixed(2));
}});
checks.push({name:'version 9.1',fn:async page=>{
  const t=await page.evaluate(()=>{const e=document.querySelector('.ver');return e&&e.textContent;});
  if(t!=='Version 9.1')throw new Error('.ver text is '+JSON.stringify(t));
}});
// Depth of field (desktop only, high graphics forced): the bokeh pass renders with background=null; the world must
// not glare or vanish. City region = clip x 5%..40%, y 12%..40% at th=0 ph=1.0 dist=30 (city blocks, chinampas and lake
// in the upper left, above the temple platform; chosen from a screenshot). Mean luminance with bokeh on must be within 25% of off.
checks.push({name:'dof keeps world',fn:async(page,ctx)=>{
  if(ctx.viewport.width<800){console.log('  skipped on phone (depth of field is disabled there)');return;}
  const z=await page.evaluate(()=>{const a=window.__azc;return a.setHQ(true)&&!!a.bokeh;});
  if(!z)throw new Error('high graphics / bokeh unavailable');
  const w=ctx.viewport.width,h=ctx.viewport.height;
  const clip={x:Math.round(w*0.05),y:Math.round(h*0.12),width:Math.round(w*0.35),height:Math.round(h*0.28)};
  const luma=async()=>{await page.waitForTimeout(500);const png=PNG.sync.read(await page.screenshot({clip}));let s=0;const n=png.width*png.height;
    for(let i=0;i<n;i++){const o=i*4;s+=0.2126*png.data[o]+0.7152*png.data[o+1]+0.0722*png.data[o+2];}return s/n;};
  let on,off;
  try{
    await ctx.setView(page,{th:0,ph:1.0,dist:30});
    await page.evaluate(()=>{window.__azc.bokeh.enabled=true;});on=await luma();
    await page.evaluate(()=>{window.__azc.bokeh.enabled=false;});off=await luma();
  }finally{await page.evaluate(()=>{window.__azc.bokeh.enabled=true;});}
  console.log(`  city clip luma bokeh on ${on.toFixed(2)} vs off ${off.toFixed(2)} (${((on/off-1)*100).toFixed(1)}%)`);
  if(!(off>5))throw new Error('city clip is black with bokeh off: '+off);
  if(Math.abs(on/off-1)>0.25)throw new Error(`bokeh luma ${on.toFixed(2)} vs ${off.toFixed(2)}`);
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
    try{await page.click('#menu [data-mode="2p"]');}catch(e){errors.push('menu click: '+e.message);}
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
    if(shotsDir){fs.mkdirSync(shotsDir,{recursive:true});await page.screenshot({path:path.join(shotsDir,`default-${key}.png`)});
      const views=[['low-th0',{th:0,ph:1.3}],['low-th90',{th:Math.PI/2,ph:1.3}],['low-th180',{th:Math.PI,ph:1.3}],['low-th270',{th:3*Math.PI/2,ph:1.3}],['top-th0',{th:0,ph:0.2,dist:48}],['low-far-th270',{th:3*Math.PI/2,ph:1.3,dist:48}],['low-far-th45',{th:Math.PI/4,ph:1.3,dist:48}]];
      for(const [nm,v] of views){await setView(page,v);await page.waitForTimeout(400);await page.screenshot({path:path.join(shotsDir,`${nm}-${key}.png`)});}}
    await ctxB.close();
  }
  if(writeBaseline){fs.writeFileSync(BASE_FILE,JSON.stringify(newBase,null,2)+'\n');console.log('wrote '+BASE_FILE+' '+JSON.stringify(newBase));}
  await browser.close();server.close();
  process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1);});
