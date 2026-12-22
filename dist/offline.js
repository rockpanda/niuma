"use strict";

const cacheName="niuma-shell-v1.2.3";
const shell=["/","/style.css","/intake-rules.js","/app.js","/advanced.js","/workbench-board.js","/planner.js","/reports.js","/collab.js","/hearing.js","/private.js","/harness.js"];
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
  // Browser refresh must load the running server's current code; keep offline fallback.
  event.respondWith(fetch(event.request,{cache:"no-cache"}).catch(async()=>{
    const cache=await caches.open(cacheName);
    return await cache.match(url.pathname)??Response.error();
  }));
});
