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
async function loadSealed(name,required=false){
 const store=name==='start.bin'?null:await caches.open(mediaCache).catch(()=>null)
 const hit=await store?.match(name)
 const res=hit||await fetch(name)
 if(res.status!==200||res.redirected)throw Error('network')
 const bytes=new Uint8Array(await res.arrayBuffer())
 let plain
 try{
  plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode(name)},sessionKey,bytes.subarray(12))
 }catch(err){
  if(hit)await store.delete(name)
  throw err
 }
 if(store&&!hit){
  try{await store.put(name,new Response(bytes))}catch(err){if(required)throw err}
 }else if(required&&!store)throw Error('storage')
 return plain
}
async function openMedia(n){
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
