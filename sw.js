// Aztec Checkers service worker: the app works offline (except online games)
const VERSION='azc-v9-1';
const SHELL=['./','index.html','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','icons/apple-touch-icon.png','img/battle.jpg','img/capitan.jpg','img/eagle.jpg','img/soldier.jpg','img/tlatoani.jpg','models/eagle.glb','img/world/stone.jpg','img/world/plaster.jpg','img/world/flagstone.jpg','img/world/adobe.jpg','img/world/chinampa.jpg','img/world/willow.png','img/world/pano-sunset.jpg','img/world/pano-volcano.jpg',
'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/shaders/CopyShader.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/shaders/LuminosityHighPassShader.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/shaders/FXAAShader.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/shaders/BokehShader.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/EffectComposer.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/RenderPass.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/ShaderPass.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/UnrealBloomPass.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/postprocessing/BokehPass.js',
'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(VERSION).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.hostname.endsWith('supabase.co'))return; // live game data always goes to the network
  if(r.mode==='navigate'){ // newest page when online, saved copy when offline
    e.respondWith(fetch(r.url,{cache:'no-cache'}).then(res=>{const c=res.clone();caches.open(VERSION).then(x=>x.put('index.html',c));return res;}).catch(()=>caches.match('index.html')));return;}
  // everything else: saved copy first, then network (and save it)
  e.respondWith(caches.match(r).then(hit=>hit||fetch(r).then(res=>{if(res.ok||res.type==='opaque'){const c=res.clone();caches.open(VERSION).then(x=>x.put(r,c));}return res;})));
});

// "your move" alerts sent by the game server
self.addEventListener('push',e=>{
  let d={};try{d=e.data?e.data.json():{};}catch(err){d={body:e.data&&e.data.text()};}
  e.waitUntil(self.registration.showNotification(d.title||'⚔ Your move!',{
    body:d.body||'Your opponent has moved.',icon:'icons/icon-192.png',badge:'icons/icon-192.png',
    tag:d.tag||'azc',renotify:true,data:{url:d.url||'./'}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();const url=new URL(e.notification.data&&e.notification.data.url||'./',self.location).href;
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if(c.url.startsWith(self.registration.scope)){return c.navigate(url).then(x=>(x||c).focus()).catch(()=>c.focus());}}
    return clients.openWindow(url);}));
});
