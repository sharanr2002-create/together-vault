const CACHE='one-space-v118';
const SHELL=['./','./index.html','./styles.css?v=v97','./app.js?v=v105','./manifest.webmanifest?v=92','./icon.svg'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>(key.startsWith('together-space-')||key.startsWith('one-space-'))&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()))});
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting()});

async function saveIncomingShare(request){
 const form=await request.formData();
 const files=form.getAll('files').filter(value=>value instanceof File&&value.size>0);
 const title=String(form.get('title')||'').slice(0,300);
 const text=String(form.get('text')||'').slice(0,4000);
 const url=String(form.get('url')||'').slice(0,2000);
 if(!files.length)return false;
 const db=await new Promise((resolve,reject)=>{
  const open=indexedDB.open('together-space-share-inbox',1);
  open.onupgradeneeded=()=>{if(!open.result.objectStoreNames.contains('incoming'))open.result.createObjectStore('incoming',{keyPath:'id'})};
  open.onsuccess=()=>resolve(open.result);open.onerror=()=>reject(open.error);
 });
 await new Promise((resolve,reject)=>{
  const tx=db.transaction('incoming','readwrite');
  tx.objectStore('incoming').put({id:'pending',files,title,text,url,receivedAt:Date.now()});
  tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
 });
 db.close();
 return true;
}

self.addEventListener('fetch',event=>{
 const request=event.request;if(request.method==='POST'){const target=new URL(request.url);if(target.origin===self.location.origin&&target.searchParams.has('incoming-share')){event.respondWith((async()=>{try{const saved=await saveIncomingShare(request);if(!saved)return Response.redirect(new URL('./?incoming-share=empty',self.registration.scope),303);return Response.redirect(new URL('./?incoming-share=1',self.registration.scope),303)}catch(error){return new Response('Could not receive shared files: '+(error.message||'Unknown error'),{status:500,headers:{'Content-Type':'text/plain'}})}})());}return;}if(request.method!=='GET')return;
 const url=new URL(request.url);if(url.origin!==self.location.origin)return;
 const fresh=request.mode==='navigate'||/\.(html|js|css)$/.test(url.pathname)||url.pathname.endsWith('/');
 if(fresh){event.respondWith(fetch(new Request(request,{cache:'no-store'})).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy))}return response}).catch(()=>caches.match(request).then(cached=>cached||caches.match('./index.html'))));return}
 event.respondWith(caches.match(request).then(cached=>cached||fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy))}return response})));
});
// Rebuild deployment after the Together Space clipboard update.

// Refresh deployment after contextual paste-area gesture refinement.

// Deploy expanded blank-area long-press paste support.

// Finalize v59 deployment after the app and shell updates.

// v59: folder-only long-press cut/copy and blank-area paste; disable text selection.

// Trigger final deployment for v59 folder gesture fix.

// v65: notes shown as named cards directly on the notes screen.

// v69: share workspace invite from profile with native share, WhatsApp, and email.

// v70: automatic password-free workspace invite link, separate from normal app login.

// Trigger final v70 deployment after the invite-link display refinement.

// v74: owner-controlled automatic 8-digit invite code rotation every 3 minutes.

// Re-trigger final v74 deploy after countdown correction.

// Final v74 deployment trigger.

// v88 final deployment trigger for the multitone blue Together Space app icon.

// v89: rebrand the installable PWA and all visible app copy to One Space.

// v95: wordmark overline applies to PAC only; E remains unlined.

// v95: tighten PAC overline alignment to match the One underline spacing.
