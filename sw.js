const CACHE='together-space-v72';
const SHELL=['./','./index.html','./styles.css?v=v72','./app.js?v=v72','./manifest.webmanifest?v=72','./icon.svg'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('together-space-v70')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()))});
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',event=>{
 const request=event.request;if(request.method!=='GET')return;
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

// v72: owner-controlled automatic 8-digit invite code rotation every 3 minutes.

// Re-trigger final v72 deploy after countdown correction.

// Final v72 deployment trigger.
