const prefix='bonjour-pocket-shell-',shell=prefix+'d8879938884a40a6-r2'
const files=['./','index.html','app.css','gate.js','app.webmanifest','paris.svg','icon.png','start.bin']
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const store=await caches.open(shell)
 await store.addAll(files.map(name=>new Request(new URL(name,self.registration.scope),{cache:'reload'})))
 await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==shell)await caches.delete(name)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const uri=new URL(e.request.url)
 if(e.request.method!=='GET'||!files.some(file=>new URL(file,self.registration.scope).href===uri.origin+uri.pathname))return
 e.respondWith(caches.open(shell).then(async c=>await c.match(e.request,{ignoreSearch:true,ignoreVary:true})||fetch(e.request)))
})
