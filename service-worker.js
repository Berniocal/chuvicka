const CACHE_NAME="chuvicka-pwa-v23";
const ASSETS=["./","./index.html","./manifest.json","./service-worker.js","./icon-192.png","./icon-512.png","./icon-maskable-192.png","./icon-maskable-512.png","./keepalive.mp4","./keepalive.webm","./app.mjs?v=23"];
self.addEventListener("install",event=>event.waitUntil(caches.open(CACHE_NAME).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith("chuvicka-pwa-")&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=="GET"||u.origin!==location.origin||!u.pathname.startsWith(new URL(self.registration.scope).pathname))return;
  if(req.mode==="navigate"){
    event.respondWith(fetch(req).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE_NAME).then(c=>c.put("./index.html",copy));}return r;}).catch(()=>caches.match("./index.html")));
  }else event.respondWith(caches.match(req).then(c=>c||fetch(req).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE_NAME).then(cache=>cache.put(req,copy));}return r;})));
});
