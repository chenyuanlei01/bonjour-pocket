'use strict'
const mediaCache='bonjour-pocket-media-d8879938884a40a6'
let sessionKey
function savedAccess(value){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('bonjour-pocket',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('access')
  request.onerror=()=>reject(request.error)
  request.onsuccess=()=>{
   const db=request.result
   try{
    const tx=db.transaction('access',value?'readwrite':'readonly'),store=tx.objectStore('access')
    const op=value?store.put(value,'device'):store.get('device')
    tx.oncomplete=()=>{db.close();resolve(op.result)}
    tx.onabort=()=>{db.close();reject(tx.error)}
   }catch(err){db.close();reject(err)}
  }
 })
}
const inFlight=new Map()
async function requestPart(name,range){
 for(let attempt=0;;attempt++){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),45000)
  try{
   const res=await fetch(name,{signal:controller.signal,headers:range?{Range:range}:{}})
   if(res.redirected||!(res.status===200||range&&res.status===206))throw Error('network')
   const data=new Uint8Array(await res.arrayBuffer())
   if(!data.length)throw Error('empty')
   return {data,partial:res.status===206,contentRange:res.headers.get('content-range')}
  }catch(err){
   if(attempt===3||!navigator.onLine)throw err
   await new Promise(ok=>setTimeout(ok,500*2**attempt))
  }finally{clearTimeout(timer)}
 }
}
async function downloadFile(name,store){
 if(!/^[1-8]\.bin$/.test(name))return (await requestPart(name)).data
 const size=384*1024
 const key=i=>name+'?part='+i
 const part=async(i,total)=>{
  const cached=await store?.match(key(i))
  if(cached)return {data:new Uint8Array(await cached.arrayBuffer()),total:Number(cached.headers.get('x-length'))}
  const start=i*size,end=total?Math.min(start+size,total)-1:size-1
  const {data,partial,contentRange}=await requestPart(name,'bytes='+start+'-'+end)
  if(!partial)return {full:true,data}
  const info=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(contentRange)
  if(!info||+info[1]!==start||+info[2]!==start+data.length-1||+info[3]>32e6)throw Error('invalid range')
  await store?.put(key(i),new Response(data,{headers:{'x-length':info[3]}})).catch(()=>{})
  return {data,total:+info[3]}
 }
 const first=await part(0)
 if(first.full)return first.data
 const total=first.total,bytes=new Uint8Array(total),count=Math.ceil(total/size)
 bytes.set(first.data)
 let next=1,done=first.data.length,full=false
 function progress(){
  const line=document.querySelector('.playname small')
  if(line&&line.textContent.startsWith('正在加载')&&window.activeDownload===name)
    line.textContent='正在加载 '+Math.round(100*done/total)+'%'
 }
 progress()
 async function worker(){
  while(next<count&&!full){
   const i=next++,chunk=await part(i,total)
   if(chunk.full){full=true;bytes.set(chunk.data);return}
   if(chunk.total!==total)throw Error('changed size')
   bytes.set(chunk.data,i*size)
   done+=chunk.data.length
   progress()
  }
 }
 await Promise.all([worker(),worker(),worker()])
 return bytes
}
async function clearParts(name,store,length){
 if(!store||!/^[1-8]\.bin$/.test(name))return
 await Promise.all(Array.from({length:Math.ceil(length/(384*1024))},(_,i)=>store.delete(name+'?part='+i).catch(()=>{})))
}
async function loadSealed(name,required=false){
 const store=name==='start.bin'?null:await caches.open(mediaCache).catch(()=>null)
 const hit=await store?.match(name)
 let bytes
 if(hit)bytes=new Uint8Array(await hit.arrayBuffer())
 else {
  if(!inFlight.has(name))inFlight.set(name,downloadFile(name,store).finally(()=>inFlight.delete(name)))
  bytes=await inFlight.get(name)
 }
 let plain
 try{
  plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode(name)},sessionKey,bytes.subarray(12))
 }catch(err){
  if(hit)await store.delete(name)
  else await clearParts(name,store,bytes.length)
  throw err
 }
 if(store&&!hit){
  try{await store.put(name,new Response(bytes));await clearParts(name,store,bytes.length)}catch(err){if(required)throw err}
 }else if(required&&!store)throw Error('storage')
 return plain
}
async function openMedia(n){
 window.activeDownload=n+'.bin'
 return new Response(await loadSealed(n+'.bin'),{headers:{'content-type':'audio/mpeg'}})
}
const sheets=new Map()
function showPages(el){
 for(const img of el.querySelectorAll('[data-book]')){
  const p=Number(img.dataset.book)
  if(!sheets.has(p))sheets.set(p,loadSealed((p+4)+'.bin').then(data=>URL.createObjectURL(new Blob([data],{type:'image/jpeg'}))))
  sheets.get(p).then(src=>img.src=src).catch(()=>{
   sheets.delete(p)
   img.alt='未能载入，点按重试'
   img.onclick=()=>showPages(img.parentElement)
  })
 }
}
;(async()=>{
 const get=id=>document.getElementById(id),status=get('notice'),form=get('unlock'),pass=get('pass')
 let token=location.hash.slice(1)
 if(location.hash)history.replaceState(null,'',location.pathname)
 if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{})
 function showForm(hint){
  status.textContent=hint||'请用专属二维码打开，或在这里粘贴密钥。\n此设备会记住你的密钥。'
  form.hidden=false
 }
 async function start(){
  form.hidden=true
  status.textContent='正在解锁…'
  try{
   if(token){
    if(!/^[\w-]{43}$/.test(token))throw Error('key')
    const buf=Uint8Array.from(atob(token.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0))
    sessionKey=await crypto.subtle.importKey('raw',buf,'AES-GCM',false,['decrypt'])
   }
   const program=await loadSealed('start.bin')
   let remembered=true
   if(token)await savedAccess(sessionKey).catch(()=>remembered=false)
   function launch(){
    token='';pass.value=''
    get('gate').remove()
    document.body.classList.remove('locked')
    const script=document.createElement('script')
    script.src=URL.createObjectURL(new Blob([program],{type:'application/javascript'}))
    script.onload=()=>URL.revokeObjectURL(script.src)
    document.body.append(script)
   }
   if(token&&!navigator.standalone&&!matchMedia('(display-mode:standalone)').matches){
    status.textContent=(remembered?'已解锁。':'本次已解锁，设备无法保存密钥。')+'如需安装到 iPhone，请先复制密钥，再用 Safari 的「共享」添加到主屏幕。首次从主屏幕打开时，按提示粘贴即可。'
    get('install').hidden=false
    get('copyKey').onclick=async()=>{
     try{
      await navigator.clipboard.writeText(token)
      get('copyKey').textContent='已复制，请添加到主屏幕'
     }catch{window.prompt('长按复制访问密钥',token)}
    }
    get('skip').onclick=launch
   }else launch()
  }catch(err){
   showForm(err.message==='key'||err.name==='OperationError'?'密钥不匹配，请重新扫码或粘贴。':'载入失败，请检查网络并刷新页面。')
  }
 }
 form.onsubmit=e=>{
  e.preventDefault()
  token=pass.value.trim().split('#').pop()
  pass.value=''
  if(token)start()
  else showForm()
 }
 if(!token)sessionKey=await savedAccess().catch(()=>null)
 if(token||sessionKey)await start()
 else showForm()
})()
