"use strict";

const cacheName="niuma-shell-v1.1.1-workspace122";
const shell=["/","/style.css","/app.js","/advanced.js","/planner.js","/reports.js","/collab.js","/hearing.js","/private.js"];
const assets=new Set(shell);

self.addEventListener("install",event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(shell)).then(()=>self.skipWaiting()));
});
self.addEventListener("activate",event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys()) {
      if(name.startsWith("niuma-shell-")&&name!==cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch",event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=="GET"||url.origin!==self.location.origin||!assets.has(url.pathname)) return;
  event.respondWith(caches.open(cacheName).then(cache=>cache.match(url.pathname)).then(cached=>cached??fetch(event.request)));
});
