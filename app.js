const createClient = window.supabase && window.supabase.createClient;
if (typeof createClient !== 'function') {
  const message = document.getElementById('auth-message');
  if (message) message.textContent = 'The sign-in service did not load. Tap Refresh to retry. Your account and files are unchanged.';
  throw new Error('Supabase browser SDK is unavailable.');
}
const SUPABASE_URL='https://bojgmkriyollocqztztj.supabase.co';
const SUPABASE_ANON_KEY='sb_publishable_74O9VaxbxfVvDLDYKKt3vA_rEaeQtDE';
const BUCKET='vault-media';
const sb=createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:window.localStorage}});
const $=id=>document.getElementById(id);
const THEME_STORAGE_KEY='together-space-theme';
function applyAppTheme(theme){
 const selected=theme==='graphite'?'graphite':'blue';
 document.body.dataset.theme=selected;
 try{localStorage.setItem(THEME_STORAGE_KEY,selected)}catch(_){}
 const picker=$('appearance-theme');if(picker)picker.value=selected;
}
try{applyAppTheme(localStorage.getItem(THEME_STORAGE_KEY)||'blue')}catch(_){applyAppTheme('blue')}
let vault=null,mediaRows=[],folderRows=[],currentFolderId=null,profile=null,activeFolder='recent',mediaChannel=null,authMode='login',workspaceRows=[],currentView='home';
let inviteCodePollTimer=null,inviteCountdownTimer=null;
let deferredInstallPrompt=null,appIsInstalled=window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstallPrompt=event});
window.addEventListener('appinstalled',()=>{appIsInstalled=true;deferredInstallPrompt=null;alert('OneSpace has been installed successfully.')});

function msg(id,s){$(id).textContent=s}function show(id){$(id).classList.remove('hidden')}function stopViewerMedia(){const host=$('viewer-content');if(!host)return;host.querySelectorAll('video,audio').forEach(media=>{try{media.pause();media.currentTime=0;media.removeAttribute('src');media.querySelectorAll('source').forEach(source=>source.remove());media.load()}catch(_){}})}function hide(id){if(id==='viewer')stopViewerMedia();$(id).classList.add('hidden')}
function authScreen(){hide('auth-loading');show('auth');hide('setup');hide('gallery')}
async function route(user){
 const {data:p,error:pe}=await sb.from('vault_profiles').select('user_id,display_name,username,share_id').eq('user_id',user.id).maybeSingle();
 if(pe){hide('auth');show('auth-loading');const p=$('auth-loading').querySelector('p');if(p)p.textContent='Could not reconnect to your saved account: '+pe.message+'. Tap Refresh to retry. Your session and files have not been cleared.';return}
 profile=p;if(!p){hide('auth');show('auth-loading');const status=$('auth-loading').querySelector('p');if(status)status.textContent='Your saved sign-in is active, but its workspace profile could not be found. Your data has not been changed.';return}
 if(new URLSearchParams(window.location.search).get('invite')){const params=new URLSearchParams(window.location.search);hide('auth-loading');hide('auth');hide('setup');show('gallery');hide('workspace-picker');hide('home-view');hide('folder-view');hide('notes-view');hide('profile-panel');hide('share-panel');show('shared-access-panel');$('shared-access-share-id').value=params.get('shared_id')||'';$('shared-access-code').value=params.get('code')||'';$('shared-access-form').querySelectorAll('label').forEach(x=>x.classList.remove('hidden'));$('shared-access-share-id').readOnly=true;$('shared-access-code').readOnly=true;$('shared-access-submit').textContent='Request access';msg('shared-access-message','Shared ID and 8-digit code are filled in. This exact code remains valid for 15 minutes for this invitation.');return}
 const {data,error}=await sb.from('vault_members').select('vault_id,vaults(id,name,owner_id)').order('joined_at',{ascending:true});
 if(error){show('setup');hide('auth');hide('gallery');msg('setup-message',error.message);return}
 workspaceRows=[...new Map((data||[]).map(x=>x.vaults).filter(Boolean).map(w=>[w.id,w])).values()];
 if(!workspaceRows.length){
  show('setup');hide('auth');hide('gallery');
  const guest=!!user.is_anonymous;
  $('create-form').classList.toggle('hidden',guest);
  $('join-form').classList.remove('hidden');
  $('join-name-field').classList.toggle('hidden',!guest);
  $('join-name').required=guest;
  $('join-name').value='';
  $('join-code').value='';
  if(guest)msg('setup-message','Enter your name and the 8-digit workspace access code to join.');
  else msg('setup-message','');
  return;
 }
 vault=workspaceRows.find(x=>x.id===vault?.id)||workspaceRows[0];startOwnerAccessRequestPolling();
 hide('auth-loading');hide('auth');hide('setup');show('gallery');
 msg('account-label',p.display_name+' · @'+p.username);
 $('account-menu-name').textContent=p.display_name;
 $('account-menu-username').textContent='@'+p.username;$('profile-share-id').textContent=p.share_id||'Generating…';
 $('share-vault')?.classList.toggle('hidden',vault?.owner_id!==profile?.user_id);$('manage-workspace-members')?.classList.remove('hidden');$('leave-workspace')?.classList.toggle('hidden',vault?.owner_id===profile?.user_id);
 $('workspace-select').replaceChildren(...workspaceRows.map(w=>{const o=document.createElement('option');o.value=w.id;o.textContent=w.name;return o}));
 $('workspace-select').value=vault.id; $('workspace-title').textContent=vault.name||'OneSpace';
 const upgrade=$('upgrade-account');if(upgrade)upgrade.classList.toggle('hidden',!user.is_anonymous);
 hide('home-view');hide('folder-view');hide('notes-view');hide('profile-panel');hide('share-panel');show('workspace-picker');
 renderWorkspacePicker();
}
async function renderWorkspacePicker(){
 const host=$('workspace-list');host.replaceChildren();
 if(!workspaceRows.length){
  const p=document.createElement('p');p.className='muted';p.textContent='No workspaces yet. Create your first shared space.';host.append(p);return;
 }
 const totals=new Map();
 workspaceRows.forEach(w=>{const key=(w.name||'Untitled workspace').trim().toLocaleLowerCase();totals.set(key,(totals.get(key)||0)+1)});
 const seen=new Map();
 const fileCounts=new Map(await Promise.all(workspaceRows.map(async w=>{const {count,error}=await sb.from('media_items').select('id',{count:'exact',head:true}).eq('vault_id',w.id);return [w.id,error?null:(count||0)]})));
 workspaceRows.forEach((w,index)=>{
  const rawName=(w.name||'Untitled workspace').trim()||'Untitled workspace';
  const key=rawName.toLocaleLowerCase(),number=(seen.get(key)||0)+1;seen.set(key,number);
  const displayName=totals.get(key)>1?(number===1?rawName:rawName+' '+number):rawName;
  const card=document.createElement('article');card.className='workspace-tile';
  const open=document.createElement('button');open.type='button';open.className='workspace-tile-open';open.setAttribute('aria-label','Open '+displayName);
  const art=document.createElement('span');art.className='workspace-tile-art';
  const glow=document.createElement('span');glow.className='workspace-tile-glow';
  const mark=document.createElement('span');mark.className='workspace-tile-mark';mark.textContent='∞';
  art.append(glow,mark);
  const footer=document.createElement('span');footer.className='workspace-tile-footer';
  const name=document.createElement('b');name.className='workspace-tile-name';name.textContent=displayName;
  const sub=document.createElement('small');sub.textContent='Shared workspace';
  footer.append(name,sub);open.append(art,footer);open.onclick=()=>enterWorkspace(w.id);
  const editWrap=document.createElement('div');editWrap.className='item-menu-wrap workspace-edit-wrap';
  const rename=document.createElement('button');rename.type='button';rename.className='workspace-tile-edit';rename.textContent='✎';rename.setAttribute('aria-label','Edit '+displayName);rename.title='Edit workspace';
  const editMenu=document.createElement('div');editMenu.className='item-menu hidden';
  const renameAction=document.createElement('button');renameAction.type='button';renameAction.textContent='Rename workspace';
  renameAction.onclick=async event=>{event.stopPropagation();editMenu.classList.add('hidden');const next=prompt('Rename workspace:',rawName);if(next===null)return;const value=next.trim();if(!value){alert('Workspace name cannot be empty.');return}try{const {data,error}=await sb.from('vaults').update({name:value}).eq('id',w.id).select('id,name').maybeSingle();if(error)throw error;if(!data)throw new Error('The change was not confirmed. Check workspace rename permissions in Supabase.');workspaceRows=workspaceRows.map(item=>item.id===w.id?{...item,name:data.name}:item);if(vault?.id===w.id){vault={...vault,name:data.name};$('workspace-title').textContent=data.name}await renderWorkspacePicker()}catch(err){alert('Could not rename workspace: '+(err.message||'Unknown error'))}};
  editMenu.append(renameAction);
  if(w.owner_id===profile?.user_id){
   const transferAction=document.createElement('button');transferAction.type='button';transferAction.textContent='Transfer workspace ownership';
   transferAction.onclick=async event=>{
    event.stopPropagation();editMenu.classList.add('hidden');transferAction.disabled=true;
    try{
     const {data:members,error}=await sb.rpc('onespace_list_workspace_members',{p_vault_id:w.id});if(error)throw error;
     const candidates=(members||[]).filter(member=>member.user_id!==profile.user_id);
     if(!candidates.length)throw new Error('Invite and approve another member first. Ownership can only be transferred to an existing workspace member.');
     const choices=candidates.map((member,index)=>(index+1)+'. '+(member.display_name||member.username||'Member')+' (@'+(member.username||'user')+')').join('\\n');
     const answer=prompt('Choose the new owner by number:\\n'+choices);if(answer===null)return;
     const chosen=candidates[Number(answer)-1];if(!chosen)throw new Error('Enter a valid member number.');
     if(!confirm('Transfer ownership of "'+rawName+'" to '+(chosen.display_name||chosen.username)+'? You will remain a regular member.'))return;
     const {error:transferError}=await sb.rpc('transfer_vault_ownership',{p_vault_id:w.id,p_new_owner_id:chosen.user_id});if(transferError)throw transferError;
     workspaceRows=workspaceRows.map(item=>item.id===w.id?{...item,owner_id:chosen.user_id}:item);
     if(vault?.id===w.id)vault={...vault,owner_id:chosen.user_id};
     alert('Workspace ownership transferred. Your account remains a member.');await renderWorkspacePicker();
    }catch(err){alert('Could not transfer ownership: '+(err.message||'Please try again.'))}
    finally{transferAction.disabled=false}
   };
   editMenu.append(transferAction);
  }
  if(w.owner_id===profile?.user_id && fileCounts.get(w.id)===0){
   const deleteAction=document.createElement('button');deleteAction.type='button';deleteAction.className='menu-danger';deleteAction.textContent='Delete empty workspace';
   deleteAction.onclick=async event=>{event.stopPropagation();editMenu.classList.add('hidden');if(!confirm('Permanently delete the empty workspace “'+rawName+'”?'))return;try{const {count,error:checkError}=await sb.from('media_items').select('id',{count:'exact',head:true}).eq('vault_id',w.id);if(checkError)throw checkError;if((count||0)>0)throw new Error('This workspace now contains files. Delete is available only when it is empty.');const {data,error}=await sb.from('vaults').delete().eq('id',w.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('The server did not confirm deletion. Check workspace delete permissions in Supabase.');workspaceRows=workspaceRows.filter(item=>item.id!==w.id);if(vault?.id===w.id)vault=null;await renderWorkspacePicker()}catch(err){alert('Could not delete workspace: '+(err.message||'Unknown error'))}};
   editMenu.append(deleteAction);
  }
  rename.onclick=event=>{event.stopPropagation();document.querySelectorAll('.item-menu').forEach(menu=>{if(menu!==editMenu)menu.classList.add('hidden')});editMenu.classList.toggle('hidden');if(!editMenu.classList.contains('hidden'))placeActionMenu(editMenu,rename)};
  editWrap.append(rename,editMenu);card.append(open,editWrap);
  host.append(card);
 });
}
async function enterWorkspace(id){
 const selected=workspaceRows.find(w=>w.id===id);if(!selected)return;
 vault=selected;currentFolderId=null;currentView='home';knownMediaWorkspaceId=null;knownMediaIds=null;initialiseWorkspaceNotifications();startOwnerAccessRequestPolling();
 $('workspace-title').textContent=vault.name||'OneSpace';
 $('workspace-select').value=vault.id;
 hide('workspace-picker');hide('folder-view');hide('notes-view');hide('profile-panel');hide('share-panel');show('home-view');
 ['recent','images','videos','audio','documents'].forEach(k=>{const el=$('count-'+k);if(el)el.textContent='…'});
 await loadMedia();await loadNotes();await consumeIncomingSharedFiles();window.scrollTo(0,0);
}
function setAuthMode(mode){authMode=mode;$('name-field').classList.toggle('hidden',mode==='login');$('display-name').required=mode==='signup';$('auth-submit').textContent=mode==='signup'?'Create account':'Sign in';$('auth-toggle').textContent=mode==='signup'?'Already have an account? Sign in':'New here? Create account';$('auth-subtitle').textContent=mode==='signup'?'Create your account once':'Sign in to your workspace';$('password').autocomplete=mode==='signup'?'new-password':'current-password';msg('auth-message','')}
$('auth-toggle').addEventListener('click',event=>{
 event.preventDefault();event.stopPropagation();
 setAuthMode(authMode==='signup'?'login':'signup');
},true);
setAuthMode('login');
$('picker-login')?.addEventListener('click',async()=>{
 authScreen();setAuthMode('login');
 const back=$('auth-back-workspace');
 if(back)back.classList.add('hidden');
 try{const {data,error}=await sb.auth.getSession();if(error)throw error;if(data.session&&workspaceRows.length&&back)back.classList.remove('hidden')}catch(error){console.warn('Could not check saved session for workspace shortcut:',error)}
 window.scrollTo(0,0);
});
$('auth-back-workspace')?.addEventListener('click',()=>{
 if(!workspaceRows.length)return;
 hide('auth');show('gallery');hide('profile-panel');hide('share-panel');hide('workspace-members-panel');
 hide('home-view');hide('folder-view');hide('notes-view');show('workspace-picker');
 renderWorkspacePicker();window.scrollTo(0,0);
});
$('auth-submit').type='submit';$('auth-toggle').type='button';
document.querySelectorAll('[data-toggle-password]').forEach(button=>button.onclick=()=>{const field=$(button.dataset.togglePassword);const visible=field.type==='password';field.type=visible?'text':'password';button.textContent=visible?'Hide':'Show';button.setAttribute('aria-label',visible?'Hide password':'Show password')});
const loginEmail=username=>username.toLowerCase()+'@worktogether.invalid';
$('auth-form').onsubmit=async e=>{e.preventDefault();if($('auth-submit').disabled)return;const name=$('display-name').value.trim(),username=$('username').value.trim().toLowerCase(),password=$('password').value;if(username.length<3||password.length<8){msg('auth-message','Enter a valid username and a password of at least 8 characters.');return}$('auth-submit').disabled=true;try{msg('auth-message',authMode==='signup'?'Creating account…':'Signing in…');let data,error;if(authMode==='signup'){({data,error}=await sb.auth.signUp({email:loginEmail(username),password,options:{data:{username,display_name:name}}}));if(error)throw error;if(!data.session){throw new Error('Account created, but Supabase email confirmation is enabled. Turn off email confirmations in Supabase Authentication settings, then try again.')}const {error:pe}=await sb.from('vault_profiles').insert({user_id:data.user.id,display_name:name,username});if(pe)throw pe}else{({data,error}=await sb.auth.signInWithPassword({email:loginEmail(username),password}));if(error)throw error;const {data:p,error:pe}=await sb.from('vault_profiles').select('display_name,username').eq('user_id',data.user.id).maybeSingle();if(pe)throw pe;if(!p)throw new Error('This account profile is missing. Contact the workspace owner.')}await route(data.user)}catch(err){msg('auth-message',err.message.includes('duplicate key')?'That username is already registered. Choose Sign in instead.':err.message)}finally{$('auth-submit').disabled=false}};
let restoreInFlight=false;
async function restoreSavedSession(){
 if(restoreInFlight)return;
 restoreInFlight=true;
 hide('auth');show('auth-loading');
 const status=$('auth-loading').querySelector('p');
 const inviteMatch=window.location.hash.match(/^#join=([^&]+)/);
 const inviteCode=inviteMatch?decodeURIComponent(inviteMatch[1]):'';
 try{
  const {data,error}=await sb.auth.getSession();
  if(error)throw error;
  if(inviteCode){
    history.replaceState(null,'',window.location.pathname);
    if(data.session){if(status)status.textContent='Opening Shared Access…';await route(data.session.user)}
    else{authScreen();setAuthMode('login')}
    return;
   }
  if(data.session){
   if(status)status.textContent='Session found. Reconnecting to your workspaces…';
   await route(data.session.user);
  }else{
   // The ordinary app link keeps the standard username-and-password sign-in.
   authScreen();setAuthMode('login');
  }
 }catch(error){
  hide('auth');show('auth-loading');
  if(status)status.textContent='Invitation could not be opened: '+(error.message||'Please check the link and try again.');
  console.warn('Invite/session restore:',error);
 }finally{
  restoreInFlight=false;
 }
}
restoreSavedSession();
sb.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){profile=null;vault=null;workspaceRows=[];if(approvalRequestPoll)clearInterval(approvalRequestPoll);authScreen();setAuthMode('login')}});
$('create-form').onsubmit=async e=>{e.preventDefault();try{msg('setup-message','Creating vault…');const {data,error}=await sb.rpc('create_private_vault',{p_name:$('vault-name').value.trim(),p_access_code:'generated-on-server'});if(error)throw error;vault={id:data,name:$('vault-name').value.trim()};hide('setup');show('gallery');msg('account-label',profile.display_name+' · @'+profile.username);await route((await sb.auth.getUser()).data.user)}catch(err){msg('setup-message',err.message)}};
$('join-form').onsubmit=async e=>{e.preventDefault();try{const {data:userData,error:userError}=await sb.auth.getUser();if(userError)throw userError;const user=userData.user;if(!user)throw new Error('Your session expired. Reopen the invitation link.');if(user.is_anonymous){const displayName=$('join-name').value.trim();if(!displayName)throw new Error('Enter your name first.');const slug=displayName.normalize('NFKD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,11)||'guest';const suffix=Array.from(crypto.getRandomValues(new Uint8Array(2))).map(v=>v.toString(16).padStart(2,'0')).join('');const username=slug+'_invite_'+suffix;const {error:profileError}=await sb.from('vault_profiles').update({display_name:displayName,username}).eq('user_id',user.id);if(profileError)throw profileError;profile={...profile,display_name:displayName,username};}msg('setup-message','Checking workspace access code…');const {error}=await sb.rpc('join_private_vault',{p_access_code:$('join-code').value.trim()});if(error)throw error;await route(user)}catch(err){msg('setup-message',err.message)}};
async function confirmSignOut(){if(!confirm('Are you sure you want to sign out of OneSpace?'))return;const {error}=await sb.auth.signOut();if(error)alert('Could not sign out: '+error.message)}
$('setup-signout').onclick=confirmSignOut;$('signout').onclick=confirmSignOut;
$('leave-workspace')?.addEventListener('click',async()=>{
 $('account-menu').classList.add('hidden');if(!vault||!profile)return;
 if(vault.owner_id===profile.user_id){alert('Workspace owners must transfer ownership from My Workspaces before leaving.');return}
 if(!confirm('Leave "'+(vault.name||'this workspace')+'"? Your OneSpace account will remain active. Shared files and workspace data will not be deleted.'))return;
 const button=$('leave-workspace');button.disabled=true;
 try{
  const {error}=await sb.rpc('onespace_leave_workspace',{p_vault_id:vault.id});if(error)throw error;
  workspaceRows=workspaceRows.filter(w=>w.id!==vault.id);vault=null;
  if(approvalRequestPoll){clearInterval(approvalRequestPoll);approvalRequestPoll=null}
  hide('home-view');hide('folder-view');hide('notes-view');hide('share-panel');hide('workspace-members-panel');show('workspace-picker');
  await renderWorkspacePicker();alert('You left the workspace. Your OneSpace account and shared workspace content remain safe.');
 }catch(err){alert('Could not leave workspace: '+(err.message||'Please try again.'))}
 finally{button.disabled=false}
});
$('refresh-button').onclick=async()=>{const b=$('refresh-button');b.disabled=true;b.textContent='Refreshing…';try{if('serviceWorker' in navigator){const reg=await navigator.serviceWorker.getRegistration();if(reg)await reg.update()}if(!profile){await restoreSavedSession()}else{await loadMedia();await loadOwnerAccessRequests(false);msg('refresh-message','Workspace updated.')}}catch(err){msg('refresh-message','Refresh failed: '+(err.message||'Please try again.'))}finally{b.disabled=false;b.textContent='↻ Refresh'}};
$('workspace-select').onchange=async()=>{vault=workspaceRows.find(w=>w.id===$('workspace-select').value)||null;if(vault){$('share-vault')?.classList.toggle('hidden',vault.owner_id!==profile?.user_id);$('leave-workspace')?.classList.toggle('hidden',vault.owner_id===profile?.user_id);knownMediaWorkspaceId=null;knownMediaIds=null;$('workspace-title').textContent=vault.name||'OneSpace';await loadMedia();await loadNotes()}};
$('rename-workspace').onclick=async()=>{if(!vault)return;const next=prompt('Enter a new name for this workspace:',vault.name||'');if(next===null)return;const name=next.trim();if(!name){msg('refresh-message','Workspace name cannot be empty.');return}try{const {data,error}=await sb.from('vaults').update({name}).eq('id',vault.id).select('id,name').maybeSingle();if(error)throw error;if(!data)throw new Error('The server did not confirm the change. Run supabase/workspace-rename.sql in the Supabase SQL Editor, then try again.');vault={...vault,name:data.name};workspaceRows=workspaceRows.map(w=>w.id===vault.id?vault:w);$('workspace-title').textContent=data.name;$('workspace-select').selectedOptions[0].textContent=data.name;msg('refresh-message','Workspace renamed successfully.')}catch(err){msg('refresh-message','Could not rename workspace: '+(err.message||'Unknown error'))}};
$('new-workspace').onclick=()=>{hide('gallery');show('setup')};
$('setup-back').onclick=()=>{hide('setup');if(workspaceRows.length){show('gallery');hide('home-view');show('workspace-picker');renderWorkspacePicker()}else{authScreen();setAuthMode('login');msg('auth-message','You are still signed in. Choose or join a workspace when you are ready.')}};
$('profile-back').onclick=()=>{hide('workspace-members-panel');hide('profile-panel');show('home-view')};
$('workspace-back').onclick=()=>{hide('home-view');hide('folder-view');hide('notes-view');show('workspace-picker');renderWorkspacePicker();window.scrollTo(0,0)};
$('share-back').onclick=()=>{stopInviteCodeRefresh();hide('share-panel');show('home-view')};

$('account-menu-button').onclick=()=>{const menu=$('account-menu');menu.classList.toggle('hidden');$('account-menu-button').setAttribute('aria-expanded',String(!menu.classList.contains('hidden')))};
async function installOneSpace(){
 if(appIsInstalled){alert('OneSpace is already installed on this device.');return}
 if(deferredInstallPrompt){
  const promptEvent=deferredInstallPrompt;deferredInstallPrompt=null;
  try{await promptEvent.prompt();const choice=await promptEvent.userChoice;if(choice?.outcome==='accepted')appIsInstalled=true;else deferredInstallPrompt=promptEvent}catch(error){console.warn('Install prompt unavailable:',error);deferredInstallPrompt=promptEvent;showInstallHelp()}
  return;
 }
 showInstallHelp();
}
$('auth-install-onespace')?.addEventListener('click',installOneSpace);
function showInstallHelp(){
 const ua=navigator.userAgent||'';
 if(/iPhone|iPad|iPod/i.test(ua))alert('To add OneSpace to your Home Screen:\n1. Tap the Share button in Safari.\n2. Choose “Add to Home Screen”.\n3. Tap Add.');
 else if(/Android/i.test(ua))alert('To install OneSpace:\n1. Open this page in Chrome.\n2. Tap the browser ⋮ menu.\n3. Choose “Install app” or “Add to Home screen”.');
 else alert('To install OneSpace on your computer:\n1. Open this page in Chrome or Edge.\n2. Select the Install icon in the address bar, or open the browser menu.\n3. Choose “Install OneSpace”.');
}
document.addEventListener('click',e=>{if(!e.target.closest('.account-wrap'))$('account-menu').classList.add('hidden')});$('edit-profile').onclick=()=>{ applyAppTheme(document.body.dataset.theme||'blue'); $('account-menu').classList.add('hidden');hide('workspace-members-panel');$('home-view').classList.add('hidden');$('profile-name').value=profile.display_name||''; $('profile-username').value=profile.username||''; $('profile-password').value=''; msg('profile-message',''); show('profile-panel') };
$('cancel-profile')?.addEventListener('click',()=>hide('profile-panel'));
$('appearance-theme')?.addEventListener('change',e=>applyAppTheme(e.target.value));
 $('manage-workspace-members')?.addEventListener('click',async()=>{$('account-menu').classList.add('hidden');hide('home-view');show('workspace-members-panel');msg('members-message','Loading workspace members…');await loadWorkspaceMembers()});
 $('members-back')?.addEventListener('click',()=>{hide('workspace-members-panel');show('home-view')});
 async function loadWorkspaceMembers(){
  const host=$('workspace-members-list');if(!host)return;
  host.replaceChildren();
  if(!vault){msg('members-message','Open a workspace to view its members.');return}
  const loading=document.createElement('p');loading.className='muted';loading.textContent='Loading members…';host.append(loading);
  try{
   const {data,error}=await sb.rpc('onespace_list_workspace_members',{p_vault_id:vault.id});
   if(error)throw error;
   host.replaceChildren();
   const members=data||[];
   if(!members.length){host.textContent='No members were returned for this workspace.';msg('members-message','');return}
   members.forEach(member=>{
    const row=document.createElement('div');row.className='workspace-member-row';
    const details=document.createElement('div');details.className='workspace-member-details';
    const title=document.createElement('b');title.textContent=member.display_name||member.username||'Workspace member';
    const sub=document.createElement('small');sub.textContent='@'+(member.username||'user')+' · '+member.role;
    details.append(title,sub);row.append(details);
    if(member.role!=='owner'&&vault.owner_id===profile?.user_id){
     const remove=document.createElement('button');remove.type='button';remove.className='member-remove-button';remove.textContent='Remove access';
     remove.onclick=async()=>{
      if(!confirm('Remove '+(member.display_name||member.username)+' from this workspace? Their OneSpace account and all shared workspace files will remain.'))return;
      remove.disabled=true;remove.textContent='Removing…';
      try{
       const {error:removeError}=await sb.rpc('onespace_remove_workspace_member',{p_vault_id:vault.id,p_user_id:member.user_id});
       if(removeError)throw removeError;
       row.remove();msg('members-message','Workspace access removed. Their OneSpace account and shared files remain.');
      }catch(err){msg('members-message','Could not remove access: '+(err.message||'Please try again.'));remove.disabled=false;remove.textContent='Remove access'}
     };
     row.append(remove);
    }
    host.append(row);
   });
   msg('members-message',vault.owner_id===profile?.user_id?'You can view everyone with access. You can remove members or transfer ownership.':'You can view everyone with access. Only the workspace owner can remove members.');
  }catch(err){
   host.replaceChildren();
   const help=document.createElement('p');help.className='muted';help.textContent='The member list could not be loaded. Run the new supabase/onespace-member-directory.sql script in Supabase SQL Editor, then refresh.';
   host.append(help);
   msg('members-message','Member list error: '+(err.message||'Unknown database error'));
  }
 }
 if($('profile-manage-members'))$('profile-manage-members').classList.remove('hidden');

$('profile-form').onsubmit=async e=>{e.preventDefault();const display_name=$('profile-name').value.trim(),username=$('profile-username').value.trim().toLowerCase(),password=$('profile-password').value;if(display_name.length<1||!/^[a-z0-9_]{3,24}$/.test(username)){msg('profile-message','Use a username with 3–24 letters, numbers or underscores.');return}try{msg('profile-message','Saving profile…');const {data:userData}=await sb.auth.getUser();const user=userData.user;const {data:existing,error:checkError}=await sb.from('vault_profiles').select('user_id').eq('username',username).neq('user_id',user.id).maybeSingle();if(checkError)throw checkError;if(existing)throw new Error('That username is already taken.');if(password&&password.length<8)throw new Error('New password must contain at least 8 characters.');if(username!==profile.username){const {error:authError}=await sb.auth.updateUser({email:loginEmail(username)});if(authError)throw authError}if(password){const {error:pwError}=await sb.auth.updateUser({password});if(pwError)throw pwError}const {error:updateError}=await sb.from('vault_profiles').update({display_name,username}).eq('user_id',user.id);if(updateError)throw updateError;profile={...profile,display_name,username};msg('account-label',display_name+' · @'+username);msg('profile-message','Profile updated successfully.');$('profile-password').value=''}catch(err){msg('profile-message',err.message)}};
$('delete-account')?.addEventListener('click',async()=>{
 const userResult=await sb.auth.getUser();const currentUser=userResult.data?.user;
 if(!currentUser){msg('delete-account-message','Your session has expired. Sign in again.');return}
 if(!confirm('Permanently delete your OneSpace account? Shared workspaces, folders, notes and uploaded files will be preserved. This cannot be undone.'))return;
 const button=$('delete-account');button.disabled=true;
 try{
  if(!currentUser.is_anonymous){
   const password=$('delete-account-password').value;if(!password)throw new Error('Enter your current password to confirm account deletion.');
   const {error:reauthError}=await sb.auth.signInWithPassword({email:loginEmail(profile.username),password});if(reauthError)throw new Error('Password verification failed. '+reauthError.message);
  }
  msg('delete-account-message','Securely deleting your account…');
  const {data,error}=await sb.functions.invoke('delete-onespace-account',{body:{}});
  if(error){
   const detail=error.context?.json?.error||error.message||'Unknown Edge Function error';
   if(error.name==='FunctionsFetchError'||/failed to fetch|fetch failed/i.test(detail))throw new Error('The account deletion service is not deployed or cannot be reached. Deploy supabase/functions/delete-onespace-account in Supabase Edge Functions, then try again.');
   throw new Error(detail);
  }
  if(!data?.success)throw new Error(data?.error||'The server did not confirm account deletion.');
  await sb.auth.signOut();alert('Your OneSpace account has been deleted. Shared workspace data and files were preserved.');window.location.reload();
 }catch(err){msg('delete-account-message',err.message||'Could not delete account.');button.disabled=false}
});
$('upgrade-submit').onclick=async()=>{const password=$('upgrade-password').value;if(password.length<8){msg('upgrade-message','Use at least 8 characters.');return}const username=profile.username;const {data,error}=await sb.auth.updateUser({email:loginEmail(username),password});if(error){msg('upgrade-message',error.message);return}msg('upgrade-message','Password saved. Your existing files and workspace membership are preserved.');$('upgrade-account')?.classList.add('hidden')};

let approvalInviteUrl='',approvalInviteExpiry=null,approvalRequestPoll=null,seenAccessRequestIds=new Set(),accessRequestCount=0;
function getWorkspaceInvite(){
 if(!approvalInviteUrl)return null;
 const name=vault?.name||'OneSpace';
 const message='You are invited to request access to "'+name+'" on OneSpace.\n\nOpen this secure invitation link: '+approvalInviteUrl+'\n\nThe link expires in 15 minutes. Sign in or create your OneSpace account, then tap Request access. The workspace owner must approve your request before you can enter.';
 return {appUrl:approvalInviteUrl,inviteUrl:approvalInviteUrl,name,message};
}
function updateInviteButtons(enabled){['share-invite-native','share-invite-whatsapp','share-invite-email','copy-invite','copy-workspace-invite-link','copy-share-id-value','copy-access-code-value'].forEach(id=>{const b=$(id);if(b)b.disabled=!enabled})}
function stopInviteCodeRefresh(){if(inviteCodePollTimer!==null){clearInterval(inviteCodePollTimer);inviteCodePollTimer=null}if(inviteCountdownTimer!==null){clearInterval(inviteCountdownTimer);inviteCountdownTimer=null}}
async function loadWorkspaceCode(){
 const idEl=$('share-display-id'),codeEl=$('share-display-code'),linkEl=$('workspace-invite-link');
 if(!vault){idEl.textContent='No workspace selected';codeEl.textContent='Unavailable';linkEl.textContent='';msg('share-message','Open a workspace you own, then choose Share workspace.');return}
 stopInviteCodeRefresh();
 approvalInviteUrl='';
 idEl.textContent='—';codeEl.textContent='—';linkEl.textContent='Generating secure link…';
 updateInviteButtons(false);
 msg('share-message','Connecting to OneSpace…');
 const timeoutMs=15000;
 let timeoutId;
 try{
  // One server call returns the Shared ID, current 8-digit code and 15-minute
  // approval token together. This avoids the previous multi-request loading chain.
  const rpcPromise=sb.rpc('create_onespace_approval_invite',{p_vault_id:vault.id});
  const result=await Promise.race([
   rpcPromise,
   new Promise((_,reject)=>{timeoutId=setTimeout(()=>reject(new Error('Supabase did not respond within 15 seconds. Check the SQL migration and internet connection.')),timeoutMs)})
  ]);
  if(result.error)throw new Error(result.error.message||'The invitation service returned an error.');
  const row=Array.isArray(result.data)?result.data[0]:result.data;
  if(!row?.invite_token||!row?.share_id||!row?.access_code||!row?.expires_at){
   throw new Error('The invitation service returned incomplete data. Run the latest onespace-approval-invites.sql migration in Supabase.');
  }
  const sid=String(row.share_id).trim(),accessCode=String(row.access_code).trim();
  if(!/^OS-[0-9]{8}$/i.test(sid))throw new Error('The server returned an invalid Shared ID.');
  if(!/^[0-9]{8}$/.test(accessCode))throw new Error('The server returned an invalid 8-digit access code.');
  const url=new URL('./',window.location.href);
  url.search='';
  url.searchParams.set('invite',row.invite_token);
  url.searchParams.set('shared_id',sid);
  url.searchParams.set('code',accessCode);
  url.hash='shared-access';
  approvalInviteUrl=url.href;
  approvalInviteExpiry=new Date(row.expires_at);
  idEl.textContent=sid;
  codeEl.textContent=accessCode;
  linkEl.textContent=approvalInviteUrl;
  updateInviteButtons(true);
  msg('share-message','Ready. This invitation contains the Shared ID and 8-digit code and expires in 15 minutes. The recipient must request access and you must approve it.');
 }catch(err){
  idEl.textContent='Unavailable';
  codeEl.textContent='Unavailable';
  linkEl.textContent='Invitation link unavailable';
  updateInviteButtons(false);
  const message=err?.message||'Unknown error';
  msg('share-message',message.includes('Could not find the function')||message.includes('create_onespace_approval_invite')
   ? 'The required Supabase approval-invites SQL migration is missing or outdated. Run supabase/onespace-approval-invites.sql, then reopen Share workspace. Details: '+message
   : 'Sharing could not be generated: '+message);
 }finally{
  if(timeoutId)clearTimeout(timeoutId);
 }
}
$('share-vault').onclick=async()=>{$('account-menu').classList.add('hidden');$('home-view').classList.add('hidden');hide('shared-access-panel');show('share-panel');await loadWorkspaceCode();await renderOwnerAccessRequests()};
$('copy-code')?.classList.add('hidden');$('copy-share-id')?.classList.add('hidden');
$('copy-invite').onclick=async()=>{const v=getWorkspaceInvite();if(v)try{await navigator.clipboard.writeText(v.message);msg('share-message','Invitation copied.')}catch{msg('share-message','Clipboard unavailable.')}};
$('copy-share-id-value')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('share-display-id').textContent);msg('share-message','Shared ID copied.')}catch{msg('share-message','Clipboard unavailable.')}});$('copy-access-code-value')?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('share-display-code').textContent);msg('share-message','8-digit access code copied.')}catch{msg('share-message','Clipboard unavailable.')}});$('copy-workspace-invite-link')?.addEventListener('click',async()=>{const v=getWorkspaceInvite();if(v)try{await navigator.clipboard.writeText(v.inviteUrl);msg('share-message','15-minute invitation link copied.')}catch{msg('share-message','Clipboard unavailable.')}});
$('share-invite-native').onclick=async()=>{const v=getWorkspaceInvite();if(!v)return;if(navigator.share){try{await navigator.share({title:'Join '+v.name+' on OneSpace',text:v.message,url:v.inviteUrl})}catch(e){if(e.name!=='AbortError')msg('share-message','Sharing unavailable.')}}else{try{await navigator.clipboard.writeText(v.message);msg('share-message','Invitation copied.')}catch{msg('share-message','Sharing unavailable.')}}};
$('share-invite-whatsapp').onclick=()=>{const v=getWorkspaceInvite();if(v)window.open('https://wa.me/?text='+encodeURIComponent(v.message),'_blank','noopener,noreferrer')};
$('share-invite-email').onclick=()=>{const v=getWorkspaceInvite();if(v)window.location.href='mailto:?subject='+encodeURIComponent('OneSpace invitation: '+v.name)+'&body='+encodeURIComponent(v.message)};
$('picker-shared-access')?.addEventListener('click',()=>{hide('workspace-picker');hide('home-view');hide('folder-view');hide('notes-view');show('shared-access-panel');$('shared-access-share-id').value='';$('shared-access-code').value='';$('shared-access-share-id').value=new URLSearchParams(window.location.search).get('shared_id')||'';$('shared-access-code').value=new URLSearchParams(window.location.search).get('code')||'';msg('shared-access-message','Enter the permanent Shared ID and current 8-digit code.')});
$('shared-access-back')?.addEventListener('click',()=>{hide('shared-access-panel');if(workspaceRows.length){show('workspace-picker');renderWorkspacePicker()}else{hide('gallery');show('setup')}});
$('shared-access-form')?.addEventListener('submit',async e=>{e.preventDefault();const btn=$('shared-access-submit');if(btn.dataset.sent==='true'||btn.disabled)return;const params=new URLSearchParams(window.location.search),token=params.get('invite'),shareId=$('shared-access-share-id').value.trim(),code=$('shared-access-code').value.trim();if(!token){msg('shared-access-message','This invitation link is missing or invalid. Ask the owner to create a new link.');return}btn.disabled=true;btn.textContent='Sending request…';msg('shared-access-message','Sending your access request…');try{const {data:userData,error:userError}=await sb.auth.getUser();if(userError)throw userError;if(!userData.user||userData.user.is_anonymous)throw new Error('Sign in with your own OneSpace account first.');const {data,error}=await sb.rpc('request_onespace_workspace_access',{p_token:token,p_share_id:shareId,p_code:code});if(error)throw error;const row=Array.isArray(data)?data[0]:data;msg('shared-access-message','Your request to join '+(row?.workspace_name||'the workspace')+' has been sent to '+(row?.owner_name||'the owner')+'. You will get access after approval.');btn.dataset.sent='true';btn.textContent='✓ Request sent';btn.classList.add('request-sent');btn.setAttribute('aria-disabled','true');}catch(err){msg('shared-access-message',err.message||'Could not send your access request.');btn.disabled=false;btn.textContent='Request access';} });

async function loadOwnerAccessRequests(showPopup=false){
 if(!vault||vault.owner_id!==profile?.user_id)return;
 const {data,error}=await sb.rpc('list_onespace_access_requests',{p_vault_id:vault.id});
 if(error){console.warn('Access request check failed:',error.message);return}
 const rows=data||[],ids=new Set(rows.map(r=>r.request_id));
 const fresh=rows.filter(r=>!seenAccessRequestIds.has(r.request_id));
 if(showPopup&&fresh.length){const first=fresh[0];alert((first.display_name||first.username||'Someone')+' (@'+(first.username||'user')+') has requested access to "'+(vault.name||'your workspace')+'". Open Share workspace to review and respond.')}
 seenAccessRequestIds=ids;accessRequestCount=rows.length;
 const dot=$('profile-request-dot');if(dot)dot.classList.toggle('hidden',rows.length===0);
 const badge=$('profile-request-count');if(badge){badge.textContent=String(rows.length);badge.classList.toggle('hidden',rows.length===0)}
}
async function renderOwnerAccessRequests(){
 const host=$('access-requests-list');if(!host||!vault)return;host.replaceChildren();
 const {data,error}=await sb.rpc('list_onespace_access_requests',{p_vault_id:vault.id});
 if(error){msg('access-requests-message',error.message);return}
 const rows=data||[];
 if(!rows.length){host.textContent='No pending access requests.';msg('access-requests-message','');await loadOwnerAccessRequests();return}
 rows.forEach(r=>{
  const card=document.createElement('article');card.className='workspace-member-row access-request-row';
  const details=document.createElement('div');details.className='workspace-member-details';
  const title=document.createElement('b');title.textContent=r.display_name||'OneSpace user';
  const sub=document.createElement('small');sub.textContent='@'+(r.username||'user')+' · Requested '+new Date(r.requested_at).toLocaleString();
  details.append(title,sub);card.append(details);
  const actions=document.createElement('div');actions.className='access-request-actions';
  const accept=document.createElement('button');accept.type='button';accept.className='primary';accept.textContent='Accept';
  const decline=document.createElement('button');decline.type='button';decline.className='secondary';decline.textContent='Decline';
  const decide=async approved=>{accept.disabled=true;decline.disabled=true;try{const {error:decisionError}=await sb.rpc('decide_onespace_access_request',{p_request_id:r.request_id,p_approve:approved});if(decisionError)throw decisionError;card.remove();msg('access-requests-message',approved?(r.display_name||r.username)+' now has workspace access.':'Request declined.');await loadOwnerAccessRequests();if(approved){const {data:members}=await sb.from('vault_members').select('vault_id,vaults(id,name,owner_id)').order('joined_at',{ascending:true});workspaceRows=[...new Map((members||[]).map(x=>x.vaults).filter(Boolean).map(w=>[w.id,w])).values()]}}catch(err){msg('access-requests-message',err.message||'Could not update request.');accept.disabled=false;decline.disabled=false}};
  accept.onclick=()=>decide(true);decline.onclick=()=>decide(false);actions.append(accept,decline);card.append(actions);host.append(card);
 });
 msg('access-requests-message','');
}
function startOwnerAccessRequestPolling(){
 if(approvalRequestPoll)clearInterval(approvalRequestPoll);
 if(vault?.owner_id===profile?.user_id){loadOwnerAccessRequests(false);approvalRequestPoll=setInterval(()=>loadOwnerAccessRequests(true),12000)}
}
let mediaLoadToken=0;
let knownMediaWorkspaceId=null,knownMediaIds=null,activityToastTimer=null,activityBatchTimer=null,pendingActivityItems=[];
async function showNewFileActivity(items){if(!items.length||currentView!=='home'||$('home-view').classList.contains('hidden'))return;const counts=new Map();try{const {data,error}=await sb.rpc('list_vault_members',{p_vault_id:vault.id});if(!error)(data||[]).forEach(m=>counts.set(m.user_id,m.display_name||m.username||'A member'))}catch{}const uploaders=[...new Set(items.map(x=>x.uploader_id).filter(Boolean))];let sentence;if(uploaders.length===1){const who=counts.get(uploaders[0])||(uploaders[0]===profile?.user_id?profile.display_name:'A member');sentence=who+' added '+items.length+' new file'+(items.length===1?'':'s')+' to the workspace.'}else{sentence=items.length+' new file'+(items.length===1?' was':'s were')+' added to the workspace.'}const toast=$('activity-toast'),label=$('activity-toast-message');if(!toast||!label)return;label.textContent=sentence;toast.classList.remove('hidden');if(activityToastTimer)clearTimeout(activityToastTimer);activityToastTimer=setTimeout(()=>toast.classList.add('hidden'),9000)}
async function loadMedia(){
 if(!vault)return;
 const token=++mediaLoadToken;
 ['recent','images','videos','audio','documents'].forEach(k=>{const el=$('count-'+k);if(el)el.textContent='…'});
 const {data,error}=await sb.from('media_items').select('*').eq('vault_id',vault.id).order('created_at',{ascending:false});
 if(token!==mediaLoadToken)return;
 if(error){msg('upload-message','Could not load files: '+error.message);return}
 const allRows=data||[];const nextRows=allRows.filter(item=>!item.trashed_at);let newlyAdded=[];if(knownMediaWorkspaceId===vault.id&&knownMediaIds){newlyAdded=nextRows.filter(item=>!knownMediaIds.has(item.id))}knownMediaWorkspaceId=vault.id;knownMediaIds=new Set(nextRows.map(item=>item.id));mediaRows=nextRows;
 if(newlyAdded.length&&currentView==='home'&&!$('home-view').classList.contains('hidden')){pendingActivityItems.push(...newlyAdded);if(activityBatchTimer)clearTimeout(activityBatchTimer);activityBatchTimer=setTimeout(()=>{const batch=pendingActivityItems.splice(0);showNewFileActivity(batch)},1400)}
 if(currentView==='folder')markFolderFilesSeen(activeFolder);else updateNotificationBadge();
 const {data:folders,error:folderError}=await sb.from('workspace_folders').select('*').eq('vault_id',vault.id).order('name');
 if(folderError){msg('upload-message','Folder setup required: run the workspace folders SQL update.');folderRows=[];}else folderRows=folders||[];
 render();
 subscribeToSharedFiles();
}
function subscribeToSharedFiles(){
 if(!vault)return;
 if(mediaChannel)sb.removeChannel(mediaChannel);
 mediaChannel=sb.channel('shared-files-'+vault.id)
  .on('postgres_changes',{event:'*',schema:'public',table:'media_items',filter:'vault_id=eq.'+vault.id},()=>loadMedia())
  .subscribe();
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&vault){loadMedia();loadOwnerAccessRequests(true)}});
window.addEventListener('online',()=>{if(vault)loadMedia()});

function notificationStorageKey(){return 'together-space-last-seen-'+(profile?.user_id||'guest')+'-'+(vault?.id||'workspace');}
const notificationCategories=['images','videos','audio','documents'];
function notificationCategoryKey(category){return notificationStorageKey()+'-'+category}
function notificationLastSeen(category){try{const saved=localStorage.getItem(notificationCategoryKey(category))||localStorage.getItem(notificationStorageKey());return saved?Number(saved):Date.now()}catch{return Date.now()}}
function unreadFilesForCategory(category){const lastSeen=notificationLastSeen(category);return mediaRows.filter(item=>fileCategory(item)===category&&(()=>{const created=new Date(item.created_at||0).getTime();return Number.isFinite(created)&&created>lastSeen})()).length}
function markFolderFilesSeen(folder){
 const now=String(Date.now()),categories=folder==='recent'?notificationCategories:[folder];
 try{categories.filter(category=>notificationCategories.includes(category)).forEach(category=>localStorage.setItem(notificationCategoryKey(category),now))}catch{}
 updateNotificationBadge();
}
function updateNotificationBadge(){
 const button=$('notification-button'),badge=$('notification-count');if(!button||!badge)return;
 let total=0;
 notificationCategories.forEach(category=>{
  const unread=unreadFilesForCategory(category);total+=unread;
  const folderBadge=$('notification-'+category);
  if(folderBadge){folderBadge.textContent=String(unread);folderBadge.classList.toggle('hidden',unread===0)}
 });
 badge.textContent=String(total);badge.classList.toggle('hidden',total===0);
 button.setAttribute('aria-label',total?total+' new files added':'No new files');
}
function initialiseWorkspaceNotifications(){
 try{
  const legacy=localStorage.getItem(notificationStorageKey())||String(Date.now());
  notificationCategories.forEach(category=>{const key=notificationCategoryKey(category);if(!localStorage.getItem(key))localStorage.setItem(key,legacy)});
 }catch{}
 updateNotificationBadge();
}
function fileCategory(item){const t=(item.media_type||'').toLowerCase(),n=(item.file_name||'').toLowerCase();if(t.startsWith('image/')||/\.(jpg|jpeg|png|gif|webp|heic|heif|avif|bmp|tif|tiff)$/.test(n))return 'images';if(t.startsWith('video/')||/\.(mp4|mov|m4v|webm|mkv|avi|mpeg|mpg|mpe|ogv|3gp|3g2|mts|m2ts|ts|wmv|flv|f4v)$/.test(n))return 'videos';if(t.startsWith('audio/')||/\.(mp3|m4a|wav|aac|ogg|flac|wma)$/.test(n))return 'audio';return 'documents'}
function openFolder(folder){selectedFileIds.clear();selectionMode=false;currentView='folder';activeFolder=folder;hide('home-view');hide('profile-panel');hide('share-panel');show('folder-view');$('folder-title').textContent=({recent:'Recent',images:'Photos',videos:'Videos',audio:'Audio',documents:'Documents'})[folder]||'Files';$('folder-search').value='';render()}

// Use direct onclick properties for iOS Safari and installed PWA tap dispatch.
function navigateToFolder(folder){
 if(!['recent','images','videos','audio','documents'].includes(folder))return;
 selectedFileIds.clear();selectionMode=false;currentView='folder';activeFolder=folder;currentFolderId=null;markFolderFilesSeen(folder);
 $('home-view').classList.add('hidden');
 $('folder-view').classList.remove('hidden');
 $('profile-panel').classList.add('hidden');$('share-panel').classList.add('hidden');
 $('folder-title').textContent=({recent:'Recent',images:'Photos',videos:'Videos',audio:'Audio',documents:'Documents'})[folder];
 $('folder-search').value='';
 history.replaceState(null,'','#folder/'+folder);
 render();
 window.scrollTo(0,0);
}
function showHome(){currentView='home';currentFolderId=null;$('folder-view').classList.add('hidden');$('profile-panel').classList.add('hidden');$('share-panel').classList.add('hidden');$('home-view').classList.remove('hidden');history.replaceState(null,'',location.pathname+location.search);window.scrollTo(0,0);}
window.__openWorkFolder=navigateToFolder;
document.addEventListener('click',event=>{const card=event.target.closest('.folder-card[data-open-folder]');if(!card)return;event.preventDefault();event.stopImmediatePropagation();navigateToFolder(card.dataset.openFolder);},true);
document.querySelectorAll('.folder-card[data-open-folder]').forEach(button=>{
 button.type='button';
 button.onclick=function(event){event.preventDefault();navigateToFolder(this.dataset.openFolder);};
});
$('folder-back').onclick=event=>{event.preventDefault();selectedFileIds.clear();setSelectionMode(false);if(currentFolderId){const current=folderRows.find(f=>f.id===currentFolderId);currentFolderId=current?.parent_id||null;render();}else showHome();};
$('new-folder-button').onclick=async()=>{const name=prompt('Name this folder');if(!name||!name.trim())return;try{const {data:user}=await sb.auth.getUser();const {error}=await sb.from('workspace_folders').insert({vault_id:vault.id,name:name.trim().slice(0,80),category:activeFolder,parent_id:currentFolderId,created_by:user.user.id});if(error)throw error;const {data}=await sb.from('workspace_folders').select('*').eq('vault_id',vault.id).order('name');folderRows=data||[];render();msg('folder-message','Folder created.');}catch(err){msg('folder-message','Could not create folder: '+err.message)}};
async function deleteFolder(folderId){const folder=folderRows.find(f=>f.id===folderId);if(!folder)return;if(!confirm('Delete folder “'+folder.name+'”? Nested folders will also be deleted. Files inside will remain in this workspace and return to the main '+folder.category+' folder.'))return;try{const {data,error}=await sb.from('workspace_folders').delete().eq('id',folderId).eq('vault_id',vault.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('The server did not confirm folder deletion.');if(currentFolderId===folderId)currentFolderId=folder.parent_id||null;const {data:latest,error:readError}=await sb.from('workspace_folders').select('*').eq('vault_id',vault.id).order('name');if(readError)throw readError;folderRows=latest||[];await loadMedia();msg('folder-message','Folder deleted.');}catch(err){msg('folder-message','Could not delete folder: '+err.message)}};
let touchHoldTimer=null,suppressFolderClick=false,touchStartPoint=null,touchMenuShown=false;
function closeFileContextMenu(){document.querySelector('.file-context-menu')?.remove()}
function showFileContextMenu(x,y,item){
 closeFileContextMenu();
 const menu=document.createElement('div');menu.className='file-context-menu';
 const add=(label,action)=>{const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=()=>{closeFileContextMenu();if(action==='cut'||action==='copy')setFileClipboard(item,action);else if(action==='paste')pasteFile()};menu.append(button)};
 if(item){add('✂ Cut','cut');add('▣ Copy','copy')}
 else if(fileClipboard){add(fileClipboard.mode==='cut'?'✂ Paste cut file':'▣ Paste','paste')}
 else return;
 menu.style.left=Math.max(8,Math.min(x,window.innerWidth-190))+'px';
 menu.style.top=Math.max(8,Math.min(y,window.innerHeight-120))+'px';
 document.body.append(menu);
}
function folderContextTarget(target){return target?.closest?.('.memory')||null}
function isFolderInteractiveTarget(target){
 return !!target?.closest?.('.memory,.subfolder-card,button,input,select,textarea,label,a,[contenteditable="true"],.file-context-menu');
}
function isBlankFolderArea(target){
 return !!target&&!!folderSurface?.contains(target)&&!isFolderInteractiveTarget(target);
}
function resolveFolderContextItem(card){if(!card)return null;const id=card.dataset.fileId;return mediaRows.find(item=>String(item.id)===String(id))||null}
const folderSurface=$('folder-view');
folderSurface?.addEventListener('contextmenu',e=>{
 const card=folderContextTarget(e.target),item=resolveFolderContextItem(card);
 if(card&&item){e.preventDefault();showFileContextMenu(e.clientX,e.clientY,item);return}
 if(isBlankFolderArea(e.target)){e.preventDefault();if(fileClipboard)showFileContextMenu(e.clientX,e.clientY,null)}
});
folderSurface?.addEventListener('dblclick',e=>{
 if(isBlankFolderArea(e.target)&&fileClipboard){e.preventDefault();pasteFile()}
});
// Use touch events for iPhone/iPad long-press. Small finger jitter no longer cancels the timer.
folderSurface?.addEventListener('touchstart',e=>{
 if(e.touches.length!==1)return;
 const touch=e.touches[0],card=folderContextTarget(e.target),item=resolveFolderContextItem(card);
 const blank=!card&&isBlankFolderArea(e.target);
 if(!item&&!(blank&&fileClipboard))return;
 clearTimeout(touchHoldTimer);touchStartPoint={x:touch.clientX,y:touch.clientY};touchMenuShown=false;
 const x=touch.clientX,y=touch.clientY;
 touchHoldTimer=setTimeout(()=>{
  touchMenuShown=true;suppressFolderClick=true;
  showFileContextMenu(x,y,item||null);
 },600);
},{passive:true});
folderSurface?.addEventListener('touchmove',e=>{
 if(!touchStartPoint||!e.touches.length)return;
 const t=e.touches[0];
 if(Math.abs(t.clientX-touchStartPoint.x)>14||Math.abs(t.clientY-touchStartPoint.y)>14){clearTimeout(touchHoldTimer);touchStartPoint=null}
},{passive:true});
['touchend','touchcancel'].forEach(type=>folderSurface?.addEventListener(type,()=>{clearTimeout(touchHoldTimer);touchStartPoint=null;setTimeout(()=>{if(touchMenuShown){suppressFolderClick=false;touchMenuShown=false}},900)},{passive:true}));
folderSurface?.addEventListener('click',e=>{
 if(suppressFolderClick){e.preventDefault();e.stopPropagation();suppressFolderClick=false;return}
 if(e.target.closest('.file-context-menu'))return;
 closeFileContextMenu();
});
document.addEventListener('click',e=>{if(!e.target.closest('.file-context-menu'))closeFileContextMenu()});
document.addEventListener('keydown',e=>{
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='v'&&fileClipboard&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)){
  if(currentView==='folder'){e.preventDefault();pasteFile()}
 }
});
$('folder-search').oninput=render;$('folder-sort').onchange=render;
$('folder-more-actions')?.addEventListener('click',e=>{e.stopPropagation();showFolderActionsMenu(e.currentTarget)});
$('bulk-cancel')?.addEventListener('click',()=>setSelectionMode(false));
$('bulk-share')?.addEventListener('click',()=>shareSelectedFiles(visibleFolderRows().filter(x=>selectedFileIds.has(x.id))));
$('bulk-copy')?.addEventListener('click',()=>setFilesClipboard(visibleFolderRows().filter(x=>selectedFileIds.has(x.id)),'copy'));
$('bulk-cut')?.addEventListener('click',()=>setFilesClipboard(visibleFolderRows().filter(x=>selectedFileIds.has(x.id)),'cut'));
$('bulk-delete')?.addEventListener('click',()=>deleteSelectedFiles(visibleFolderRows().filter(x=>selectedFileIds.has(x.id))));
document.addEventListener('click',e=>{if(!e.target.closest('#folder-more-actions')&&!e.target.closest('.folder-actions-menu'))document.querySelectorAll('.folder-actions-menu').forEach(m=>m.remove())});
// Tapping an empty area in the folder clears multi-selection and restores the normal view.
document.addEventListener('click',event=>{
 if(!selectionMode||currentView!=='folder'||!event.target.closest('#folder-view'))return;
 if(event.target.closest('.memory,button,input,select,textarea,a,.item-menu,.file-context-menu,#bulk-actions,#folder-more-actions'))return;
 setSelectionMode(false);
});

function clearSearch(inputId,resultsId){$(inputId).value='';if(resultsId)$(resultsId).classList.add('hidden');render();$(inputId).focus()}
$('clear-main-search').onclick=()=>clearSearch('main-search','main-search-results');$('clear-folder-search').onclick=()=>clearSearch('folder-search');
$('main-search').oninput=()=>{
 const q=$('main-search').value.trim().toLowerCase(), box=$('main-search-results');
 box.replaceChildren();
 if(!q){box.classList.add('hidden');return;}
 const matches=mediaRows.filter(item=>(item.file_name||'').toLowerCase().includes(q));
 box.classList.remove('hidden');
 if(!matches.length){const p=document.createElement('p');p.className='empty-search';p.textContent='No matching files found.';box.append(p);return;}
 matches.slice(0,30).forEach(item=>{
  const button=document.createElement('button');button.type='button';button.className='search-result';
  const name=document.createElement('b');name.textContent=item.file_name;
  const meta=document.createElement('small');meta.textContent=({images:'Photo',videos:'Video',audio:'Audio',documents:'Document'})[fileCategory(item)]+' · '+new Date(item.created_at).toLocaleDateString();
  button.append(name,meta);button.onclick=()=>{openFolder(fileCategory(item));openMedia(item)};box.append(button);
 });
};
async function downloadFolderArchive(folderId,folderName){
 try{const {default:JSZip}=await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');const zip=new JSZip(),ids=new Set([folderId]);let changed=true;while(changed){changed=false;folderRows.forEach(f=>{if(f.parent_id&&ids.has(f.parent_id)&&!ids.has(f.id)){ids.add(f.id);changed=true}})}const files=mediaRows.filter(m=>ids.has(m.folder_id));if(!files.length){msg('folder-message','This folder has no files to save yet.');return}for(const item of files){const {data,error}=await sb.storage.from(BUCKET).createSignedUrl(item.storage_path,600);if(error||!data?.signedUrl)throw error||new Error('Could not prepare '+item.file_name);const response=await fetch(data.signedUrl);if(!response.ok)throw new Error('Could not download '+item.file_name);const path=[];let cursor=folderRows.find(f=>f.id===item.folder_id);while(cursor){path.unshift(cursor.name);cursor=folderRows.find(f=>f.id===cursor.parent_id)}zip.file([...path,item.file_name].join('/'),await response.blob())}const blob=await zip.generateAsync({type:'blob'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=(folderName||'folder').replace(/[^a-z0-9-_]/gi,'_')+'.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);msg('folder-message','Folder download started.')}catch(err){msg('folder-message','Could not save folder: '+(err.message||'Unknown error'))}
}
function shareFolder(folder){const text='Shared folder: '+folder.name+' in '+(vault?.name||'OneSpace')+'\nOpen OneSpace: '+location.href;if(navigator.share)navigator.share({title:folder.name,text}).catch(()=>{});else navigator.clipboard?.writeText(text).then(()=>msg('folder-message','Folder details copied to clipboard.')).catch(()=>msg('folder-message','Sharing is not available on this device.'))}
function folderMenu(folder){const wrap=document.createElement('div');wrap.className='item-menu-wrap';const trigger=document.createElement('button');trigger.type='button';trigger.className='dots-button';trigger.textContent='⋯';trigger.setAttribute('aria-label','Folder actions');const menu=document.createElement('div');menu.className='item-menu hidden';[['Cut','cut'],['Copy','copy'],['Share','share'],['Save to this device','save'],['Delete','delete']].forEach(([label,action])=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.className=action==='delete'?'menu-danger':'';b.onclick=e=>{e.stopPropagation();menu.classList.add('hidden');if(action==='share')shareFolder(folder);if(action==='save')downloadFolderArchive(folder.id,folder.name);if(action==='delete')deleteFolder(folder.id)};menu.append(b)});trigger.onclick=e=>{e.stopPropagation();document.querySelectorAll('.item-menu').forEach(m=>{if(m!==menu)m.classList.add('hidden')});menu.classList.toggle('hidden');if(!menu.classList.contains('hidden'))placeActionMenu(menu,trigger)};wrap.append(trigger,menu);return wrap}
document.addEventListener('click',event=>{if(!event.target.closest('.item-menu-wrap'))document.querySelectorAll('.item-menu').forEach(menu=>menu.classList.add('hidden'))});
function placeActionMenu(menu,trigger){const rect=trigger.getBoundingClientRect();if(menu.parentElement!==document.body)document.body.append(menu);menu.style.position='fixed';menu.style.zIndex='10000';menu.style.left='auto';menu.style.right='auto';menu.style.top='auto';menu.style.bottom='auto';const width=Math.min(230,window.innerWidth-24);menu.style.width=width+'px';menu.style.minWidth=width+'px';const estimatedHeight=menu.querySelectorAll('button').length*52+18;const left=Math.max(12,Math.min(window.innerWidth-width-12,rect.right-width));const top=rect.bottom+8+estimatedHeight<window.innerHeight?rect.bottom+8:Math.max(12,rect.top-estimatedHeight-8);menu.style.left=left+'px';menu.style.top=top+'px'}
function fileMenu(item){const wrap=document.createElement('div');wrap.className='item-menu-wrap';const trigger=document.createElement('button');trigger.type='button';trigger.className='dots-button';trigger.textContent='⋯';trigger.setAttribute('aria-label','File actions');const menu=document.createElement('div');menu.className='item-menu hidden';[['Share','share'],['Save to this device','save'],['Cut','cut'],['Copy','copy'],['Delete','delete']].forEach(([label,action])=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.className=action==='delete'?'menu-danger':'';b.onclick=e=>{e.stopPropagation();menu.classList.add('hidden');if(action==='cut'||action==='copy')setFilesClipboard([item],action);if(action==='share')shareMediaItem(item);if(action==='save')saveMediaToDevice(item);if(action==='delete')deleteMediaItem(item)};menu.append(b)});trigger.onclick=e=>{e.stopPropagation();document.querySelectorAll('.item-menu').forEach(m=>{if(m!==menu)m.classList.add('hidden')});menu.classList.toggle('hidden');if(!menu.classList.contains('hidden'))placeActionMenu(menu,trigger)};wrap.append(trigger,menu);return wrap}
async function shareMediaItem(item){try{const {data,error}=await sb.storage.from(BUCKET).createSignedUrl(item.storage_path,3600);if(error||!data?.signedUrl)throw error||new Error('Link unavailable');if(navigator.share)await navigator.share({title:item.file_name,url:data.signedUrl});else{await navigator.clipboard.writeText(data.signedUrl);msg('folder-message','Secure file link copied.')}}catch(err){if(err.name!=='AbortError')msg('folder-message','Could not share file: '+err.message)}}
async function saveMediaToDevice(item){try{const {data,error}=await sb.storage.from(BUCKET).createSignedUrl(item.storage_path,600);if(error||!data?.signedUrl)throw error||new Error('Could not prepare file');const response=await fetch(data.signedUrl);if(!response.ok)throw new Error('Download failed');const blob=await response.blob();const file=new File([blob],item.file_name,{type:item.media_type||blob.type||'application/octet-stream'});if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:item.file_name});msg('folder-message','Choose Save to Files or another destination in the share sheet.')}else{const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=item.file_name;a.style.display='none';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);msg('folder-message','Download started. Check your device Downloads folder.')}}catch(err){if(err.name!=='AbortError')msg('folder-message','Could not save file: '+(err.message||'Unknown error'))}}
function recentItems(){const newestUploads=[...mediaRows].sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0)).slice(0,5);const latestOpened=[...mediaRows].filter(x=>x.last_opened_at).sort((a,b)=>new Date(b.last_opened_at)-new Date(a.last_opened_at))[0];const unique=new Map(newestUploads.map(x=>[x.id,x]));if(latestOpened)unique.set(latestOpened.id,latestOpened);return [...unique.values()].sort((a,b)=>new Date(b.last_opened_at||b.created_at||0)-new Date(a.last_opened_at||a.created_at||0));}
let fileClipboard=null;
let selectedFileIds=new Set(),selectionMode=false,undoFileAction=null;
let pdfPreviewEnginePromise;
function loadPdfPreviewEngine(){if(window.pdfjsLib)return Promise.resolve(window.pdfjsLib);if(pdfPreviewEnginePromise)return pdfPreviewEnginePromise;pdfPreviewEnginePromise=new Promise((resolve,reject)=>{const sources=['https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js','https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js','https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.min.js'];let index=0;const next=()=>{if(index>=sources.length){reject(new Error('PDF preview engine could not be loaded'));return}const script=document.createElement('script');script.src=sources[index++];script.onload=()=>{if(window.pdfjsLib){window.pdfjsLib.GlobalWorkerOptions.workerSrc='';resolve(window.pdfjsLib)}else next()};script.onerror=next;document.head.append(script)};next()});return pdfPreviewEnginePromise}
async function renderPdfThumbnail(item,canvas,el){const fallback=()=>{el.classList.remove('pdf-rendered');el.classList.add('pdf-preview-failed');const badge=document.createElement('span');badge.className='document-preview-icon';badge.textContent='PDF';el.replaceChildren(badge)};try{const {data,error}=await sb.storage.from(BUCKET).createSignedUrl(item.storage_path,3600);if(error||!data?.signedUrl)throw error||new Error('Secure PDF link unavailable');const response=await fetch(data.signedUrl,{cache:'no-store'});if(!response.ok)throw new Error('PDF download failed ('+response.status+')');const bytes=await response.arrayBuffer();if(!bytes.byteLength)throw new Error('PDF file is empty');const pdfjs=await loadPdfPreviewEngine();const pdf=await pdfjs.getDocument({data:new Uint8Array(bytes),disableWorker:true,isEvalSupported:false,useWorkerFetch:false}).promise;const page=await pdf.getPage(1);const base=page.getViewport({scale:1});const rect=el.getBoundingClientRect();const targetWidth=Math.max(180,rect.width||300);const targetHeight=Math.max(150,rect.height||210);const pixelRatio=Math.min(2,window.devicePixelRatio||1);const scale=Math.min(targetWidth*pixelRatio/base.width,targetHeight*pixelRatio/base.height);const viewport=page.getViewport({scale:Math.max(.5,scale)});const context=canvas.getContext('2d',{alpha:false});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.style.width='100%';canvas.style.height='100%';await page.render({canvasContext:context,viewport}).promise;el.dataset.pdfPages=String(pdf.numPages);el.classList.remove('pdf-preview-failed');el.classList.add('pdf-rendered')}catch(err){console.warn('PDF first-page preview failed:',item.file_name,err);fallback()}}
function visibleFolderRows(){
 const q=$('folder-search').value.toLowerCase();
 let rows=(activeFolder==='recent'&&!currentFolderId?recentItems():mediaRows).filter(x=>(currentFolderId?x.folder_id===currentFolderId:(activeFolder==='recent'||(!x.folder_id&&fileCategory(x)===activeFolder)))&&(x.file_name||'').toLowerCase().includes(q));
 const sort=$('folder-sort').value;
 if(activeFolder==='recent'&&!currentFolderId)rows.sort((a,b)=>new Date(b.last_opened_at||b.created_at||0)-new Date(a.last_opened_at||a.created_at||0));
 if(sort==='oldest')rows.reverse();if(sort==='name')rows.sort((a,b)=>a.file_name.localeCompare(b.file_name));
 return rows;
}
function setSelectionMode(enabled){
 selectionMode=!!enabled;if(!selectionMode)selectedFileIds.clear();
 const bar=$('bulk-actions');if(bar)bar.classList.toggle('hidden',!selectionMode);
 render();
}
function updateBulkActions(){
 const bar=$('bulk-actions');if(!bar)return;
 bar.classList.toggle('hidden',!selectionMode);
 const count=$('bulk-selection-count');if(count)count.textContent=selectedFileIds.size+' selected';
 const disabled=selectedFileIds.size===0;
 ['bulk-share','bulk-copy','bulk-cut','bulk-delete'].forEach(id=>{const b=$(id);if(b)b.disabled=disabled});
}
function toggleFileSelection(item){
 if(selectedFileIds.has(item.id))selectedFileIds.delete(item.id);else selectedFileIds.add(item.id);
 updateBulkActions();render();
}
function showFolderActionsMenu(trigger){
 document.querySelectorAll('.folder-actions-menu').forEach(m=>m.remove());
 const menu=document.createElement('div');menu.className='item-menu folder-actions-menu';menu.setAttribute('aria-label','Folder options');
 const add=(label,action,disabled=false)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;b.onclick=()=>{menu.remove();
  if(action==='select')setSelectionMode(true);
  if(action==='all'){setSelectionMode(true);selectedFileIds=new Set(visibleFolderRows().map(x=>x.id));render()}
  if(action==='undo')undoLastFileAction();
 };menu.append(b)};
 add('Select','select');add('Select all','all');add('Undo','undo',!undoFileAction);
 const rect=trigger.getBoundingClientRect();menu.style.position='fixed';menu.style.zIndex='10001';menu.style.width='190px';menu.style.right=Math.max(12,window.innerWidth-rect.right)+'px';menu.style.top=Math.min(window.innerHeight-20,rect.bottom+6)+'px';
 document.body.append(menu);
}
async function shareSelectedFiles(items){
 try{
  const links=[];
  for(const item of items){const {data,error}=await sb.storage.from(BUCKET).createSignedUrl(item.storage_path,3600);if(error||!data?.signedUrl)throw error||new Error('Could not create a secure link for '+item.file_name);links.push(item.file_name+': '+data.signedUrl)}
  const text='Shared files from '+(vault?.name||'OneSpace')+':\n'+links.join('\n');
  if(navigator.share)await navigator.share({title:'Shared files',text});else{await navigator.clipboard.writeText(text);msg('folder-message','Secure links for '+items.length+' files copied.')}
 }catch(err){if(err.name!=='AbortError')msg('folder-message','Could not share selected files: '+(err.message||'Unknown error'))}
}
function setFilesClipboard(items,mode){
 const previous=fileClipboard;
 fileClipboard={items:items.map(x=>({...x})),mode};
 undoFileAction={type:'clipboard',previous};
 updatePasteControl();render();
 msg('folder-message',items.length+' file'+(items.length===1?'':'s')+' '+(mode==='cut'?'cut':'copied')+'. Open the destination folder and tap Paste. Use Undo to cancel this action.');
}
async function deleteSelectedFiles(items){
 if(!items.length)return;
 if(!confirm('Are you sure you want to delete '+items.length+' selected file'+(items.length===1?'':'s')+'? You can undo this from the folder menu.'))return;
 try{
  msg('folder-message','Moving selected files to Recently deleted…');
  const ids=items.map(x=>x.id);
  const {data,error}=await sb.from('media_items').update({trashed_at:new Date().toISOString()}).in('id',ids).eq('vault_id',vault.id).select('id');
  if(error)throw error;if(!data||data.length!==ids.length)throw new Error('The server did not confirm every file was moved to Recently deleted.');
  undoFileAction={type:'delete',items:items.map(x=>({...x}))};selectedFileIds.clear();setSelectionMode(false);hide('viewer');await loadMedia();msg('folder-message',items.length+' file'+(items.length===1?'':'s')+' moved to Recently deleted. Choose Undo to restore.');
 }catch(err){msg('folder-message','Could not delete selected files: '+(err.message||'Unknown error'))}
}
async function undoLastFileAction(){
 if(!undoFileAction){msg('folder-message','There is nothing to undo.');return}
 const action=undoFileAction;
 try{
  if(action.type==='clipboard'){fileClipboard=action.previous;undoFileAction=null;updatePasteControl();msg('folder-message','Last cut/copy selection undone.')}
  else if(action.type==='delete'){
   const ids=action.items.map(x=>x.id);
   const {data,error}=await sb.from('media_items').update({trashed_at:null}).in('id',ids).eq('vault_id',vault.id).select('id');
   if(error)throw error;if(!data||data.length!==ids.length)throw new Error('The server did not confirm every file restoration.');
   undoFileAction=null;await loadMedia();msg('folder-message',action.items.length+' deleted file'+(action.items.length===1?'':'s')+' restored.');
  }else if(action.type==='move'){
   for(const entry of action.items){const {error}=await sb.from('media_items').update({folder_id:entry.folder_id}).eq('id',entry.id).eq('vault_id',vault.id);if(error)throw error}
   undoFileAction=null;await loadMedia();msg('folder-message','Last file move undone.');
  }
 }catch(err){msg('folder-message','Undo failed: '+(err.message||'Unknown error'))}
}
function render(){const counts={recent:recentItems().length,images:0,videos:0,audio:0,documents:0};mediaRows.forEach(x=>counts[fileCategory(x)]++);Object.entries(counts).forEach(([k,v])=>{const el=$('count-'+k);if(el)el.textContent=v});updateNotificationBadge();if(currentView!=='folder')return;const childFolders=folderRows.filter(f=>f.parent_id===currentFolderId&&(f.category===activeFolder||activeFolder==='recent'));
const q=$('folder-search').value.toLowerCase();const folderHost=$('subfolder-list');folderHost.replaceChildren();childFolders.forEach(f=>{const card=document.createElement('div');card.className='subfolder-card';const open=document.createElement('button');open.type='button';open.className='subfolder-open';const glyph=document.createElement('span');glyph.className='subfolder-glyph';glyph.textContent='📁';const name=document.createElement('span');name.className='subfolder-name';name.textContent=f.name;const hint=document.createElement('small');hint.textContent='Open folder';open.append(glyph,name,hint);open.onclick=()=>{currentFolderId=f.id;selectedFileIds.clear();setSelectionMode(false);render();window.scrollTo(0,0)};card.append(open,folderMenu(f));card.addEventListener('dragover',e=>{e.preventDefault();card.classList.add('drop-target');e.dataTransfer.dropEffect='move'});card.addEventListener('dragleave',()=>card.classList.remove('drop-target'));card.addEventListener('drop',async e=>{e.preventDefault();card.classList.remove('drop-target');const id=e.dataTransfer.getData('text/work-together-file');if(id)await moveFileToFolder(id,f.id)});folderHost.append(card)});let rows=visibleFolderRows();$('grid').replaceChildren();const empty=$('empty');empty.classList.toggle('hidden',rows.length>0||childFolders.length>0);if(!rows.length&&!childFolders.length){const heading=empty.querySelector('h2'),description=empty.querySelector('p');const labels={recent:'files',images:'photos',videos:'videos',audio:'audio files',documents:'documents'};heading.textContent=q?'No matching files':'No '+(labels[activeFolder]||'files')+' saved yet';description.textContent=q?'Try a different search.':'Files uploaded to this workspace will appear here.';}for(const item of rows){const cat=fileCategory(item),card=document.createElement('article');card.className='memory';card.dataset.fileId=item.id;let el;if(cat==='images'||cat==='videos'){el=document.createElement(cat==='videos'?'video':'img');el.alt=item.file_name;el.loading='lazy';if(cat==='videos')el.muted=true;sb.storage.from(BUCKET).createSignedUrl(item.storage_path,3600).then(({data})=>{if(data?.signedUrl)el.src=data.signedUrl})}else{el=document.createElement('div');el.className='document-preview';const ext=(item.file_name.split('.').pop()||'FILE').toUpperCase();const icon=document.createElement('span');icon.className='document-preview-icon';icon.textContent=ext.slice(0,5);el.append(icon);if((item.media_type||'').toLowerCase()==='application/pdf'||/\\.pdf$/i.test(item.file_name)){el.classList.add('has-pdf');const canvas=document.createElement('canvas');canvas.className='pdf-preview-canvas';canvas.setAttribute('aria-label','First page preview of '+item.file_name);el.replaceChildren(canvas);window.setTimeout(()=>renderPdfThumbnail(item,canvas,el),0)}}const info=document.createElement('div');info.className='memory-info';const title=document.createElement('b');title.textContent=item.file_name;const date=document.createElement('small');date.textContent=new Date(item.created_at).toLocaleString();info.append(title,date);const selected=selectedFileIds.has(item.id);card.classList.toggle('is-selected',selected);if(selectionMode){const check=document.createElement('button');check.type='button';check.className='file-select-check';check.textContent=selected?'✓':'';check.setAttribute('aria-label',selected?'Deselect file':'Select file');check.onclick=e=>{e.stopPropagation();toggleFileSelection(item)};card.append(check)}card.append(el,info,fileMenu(item));card.draggable=!selectionMode;card.addEventListener('dragstart',e=>{if(selectionMode){e.preventDefault();return}e.dataTransfer.setData('text/work-together-file',item.id);e.dataTransfer.effectAllowed='move'});card.onclick=()=>{if(selectionMode)toggleFileSelection(item);else openMedia(item)};$('grid').append(card)}updatePasteControl();updateBulkActions()}
function setFileClipboard(item,mode){setFilesClipboard([item],mode)}
function updatePasteControl(){
 const button=$('paste-button');if(button){const count=fileClipboard?(fileClipboard.items?.length||1):0;button.disabled=!fileClipboard;button.textContent=fileClipboard?(fileClipboard.mode==='cut'?'✂ Paste cut '+count+' file'+(count===1?'':'s'):'▣ Paste copied '+count+' file'+(count===1?'':'s')):'Paste';button.title=fileClipboard?'Paste '+count+' selected file'+(count===1?'':'s'):'Copy or cut files first';}
}
async function pasteFile(){
 if(!fileClipboard){msg('folder-message','Choose a file and select Cut or Copy first.');return}
 const sources=fileClipboard.items||[fileClipboard.item];
 if(!vault||sources.some(source=>!mediaRows.some(x=>x.id===source.id))){msg('folder-message','One or more files are no longer available. Refresh and select them again.');fileClipboard=null;updatePasteControl();return}
 const target=currentFolderId||null;
 if(sources.length>1){
  const mode=fileClipboard.mode,previous=sources.map(source=>({id:source.id,folder_id:source.folder_id||null}));
  try{
   msg('folder-message',(mode==='cut'?'Moving ':'Copying ')+sources.length+' files…');
   if(mode==='cut'){
    for(const source of sources){const {data,error}=await sb.from('media_items').update({folder_id:target}).eq('id',source.id).eq('vault_id',vault.id).select('id').maybeSingle();if(error)throw error;if(!data)throw new Error('Could not move '+source.file_name)}
    undoFileAction={type:'move',items:previous};fileClipboard=null;updatePasteControl();await loadMedia();msg('folder-message',sources.length+' files moved here. Choose Undo to move them back.');
   }else{
    const {data:userData,error:userError}=await sb.auth.getUser();if(userError)throw userError;
    for(const source of sources){
     const safeName=source.file_name.replace(/[^a-zA-Z0-9._-]/g,'_'),newPath=vault.id+'/'+crypto.randomUUID()+'-'+safeName;
     const {error:copyError}=await sb.storage.from(BUCKET).copy(source.storage_path,newPath);if(copyError)throw copyError;
     const {error:insertError}=await sb.from('media_items').insert({vault_id:vault.id,file_name:source.file_name,storage_path:newPath,media_type:source.media_type||'application/octet-stream',byte_size:source.byte_size||0,uploader_id:userData.user.id,folder_id:target});
     if(insertError){await sb.storage.from(BUCKET).remove([newPath]);throw insertError}
    }
    await loadMedia();msg('folder-message',sources.length+' copies pasted here. Originals remain unchanged.');
   }
  }catch(err){msg('folder-message','Could not paste selected files: '+(err.message||'Unknown error'))}
  return;
 }
 const source=sources[0];
 if(fileClipboard.mode==='cut'){
  const ok=await moveFileToFolder(source.id,target);
  if(ok){undoFileAction={type:'move',items:[{id:source.id,folder_id:source.folder_id||null}]};fileClipboard=null;updatePasteControl();render();msg('folder-message','File moved here. Choose Undo to move it back.')}
  return;
 }
 try{
  msg('folder-message','Copying '+source.file_name+'…');
  const safeName=source.file_name.replace(/[^a-zA-Z0-9._-]/g,'_');
  const newPath=vault.id+'/'+crypto.randomUUID()+'-'+safeName;
  const {data:copied,error:copyError}=await sb.storage.from(BUCKET).copy(source.storage_path,newPath);
  if(copyError)throw copyError;
  const {data:userData,error:userError}=await sb.auth.getUser();if(userError)throw userError;
  const {error:insertError}=await sb.from('media_items').insert({
   vault_id:vault.id,file_name:source.file_name,storage_path:newPath,
   media_type:source.media_type||'application/octet-stream',byte_size:source.byte_size||0,
   uploader_id:userData.user.id,folder_id:target
  });
  if(insertError){await sb.storage.from(BUCKET).remove([newPath]);throw insertError}
  await loadMedia();msg('folder-message','Copied file pasted here. The original remains in its folder.');
 }catch(err){msg('folder-message','Could not paste file: '+(err?.message||'Unknown error'))}
}
async function moveFileToFolder(fileId,targetFolderId){
 try{
  if(!vault)throw new Error('Open a workspace first.');
  if(targetFolderId!==null&&!folderRows.some(f=>f.id===targetFolderId&&f.vault_id===vault.id))throw new Error('Destination folder is not available. Refresh and try again.');
  const source=mediaRows.find(item=>item.id===fileId&&item.vault_id===vault.id);
  if(!source)throw new Error('File not found in this workspace. Refresh and try again.');
  if((source.folder_id||null)===(targetFolderId||null)){msg('folder-message','This file is already in that folder.');return false;}
  msg('folder-message','Moving file…');
  const {data:updated,error}=await sb.from('media_items').update({folder_id:targetFolderId}).eq('id',fileId).eq('vault_id',vault.id).select('id,folder_id').maybeSingle();
  if(error)throw error;
  if(!updated)throw new Error('Supabase did not update this file. Run supabase/workspace-folders.sql in the Together Vault SQL Editor to enable folder-move permissions, then refresh.');
  if((updated.folder_id||null)!==(targetFolderId||null))throw new Error('The server did not confirm the requested folder. No success was reported.');
  const index=mediaRows.findIndex(item=>item.id===fileId);
  if(index!==-1)mediaRows[index]={...mediaRows[index],folder_id:updated.folder_id};
  hide('viewer');render();await loadMedia();
  const confirmed=mediaRows.find(item=>item.id===fileId);
  if(!confirmed||(confirmed.folder_id||null)!==(targetFolderId||null))throw new Error('Move could not be verified after reloading. Please refresh and try again.');
  msg('folder-message','');msg('upload-message','');
  return true;
 }catch(err){const message=err?.message||'Unknown error';msg('folder-message','Move failed: '+message);msg('upload-message','Move failed: '+message);return false;}
}
async function deleteMediaItem(item){await deleteSelectedFiles([item])}
function openMedia(item){const host=$('viewer-content');host.replaceChildren();const cat=fileCategory(item);const openedAt=new Date().toISOString();item.last_opened_at=openedAt;sb.from('media_items').update({last_opened_at:openedAt}).eq('id',item.id).eq('vault_id',vault.id).then(({error})=>{if(error)console.warn('Could not save last-opened time:',error.message)});sb.storage.from(BUCKET).createSignedUrl(item.storage_path,3600).then(({data,error})=>{if(error||!data?.signedUrl){msg('folder-message','Could not open this file.');return}const url=data.signedUrl;const title=document.createElement('h3');title.textContent=item.file_name;host.append(title);let el;if(cat==='images'){el=document.createElement('img');el.alt=item.file_name;el.src=url}else if(cat==='videos'){el=document.createElement('video');el.controls=true;el.playsInline=true;el.src=url}else if(cat==='audio'){el=document.createElement('audio');el.controls=true;el.src=url}else if((item.media_type||'').toLowerCase()==='application/pdf'||/\\.pdf$/i.test(item.file_name)){el=document.createElement('iframe');el.className='document-frame';el.title='PDF preview: '+item.file_name;el.src=url+'#toolbar=1&navpanes=0&view=FitH'}else{el=document.createElement('p');el.textContent='Document · '+item.file_name+' (use Save to this device to open it)'}host.append(el);const actions=document.createElement('div');actions.className='viewer-actions';const download=document.createElement('button');download.type='button';download.className='primary save-device';download.textContent='↓ Save to this device';download.onclick=async()=>{download.disabled=true;download.textContent='Preparing file…';try{const response=await fetch(url);if(!response.ok)throw new Error('File download failed');const blob=await response.blob();const file=new File([blob],item.file_name,{type:item.media_type||blob.type||'application/octet-stream'});if(navigator.canShare?.({files:[file]})&&navigator.share){await navigator.share({files:[file],title:item.file_name});msg('folder-message','Choose “Save to Files” in the share sheet to store a copy on this device.')}else{const objectUrl=URL.createObjectURL(blob);const a=document.createElement('a');a.href=objectUrl;a.download=item.file_name;a.style.display='none';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);msg('folder-message','Download started. Check your device Downloads folder.')}}catch(e){if(e.name!=='AbortError')msg('folder-message','Could not save file: '+e.message)}finally{download.disabled=false;download.textContent='↓ Save to this device'}};const move=document.createElement('button');move.type='button';move.className='secondary';move.textContent='Move to folder';move.onclick=async()=>{const choices=[{id:null,name:'Main folder'} ,...folderRows.map(f=>({id:f.id,name:f.name}))];const promptText='Move “'+item.file_name+'” to:\n'+choices.map((f,i)=>(i+1)+'. '+f.name).join('\n')+'\nEnter a number:';const answer=prompt(promptText);if(answer===null)return;const index=Number(answer)-1;if(!Number.isInteger(index)||index<0||index>=choices.length){msg('folder-message','Choose a valid folder number.');return}await moveFileToFolder(item.id,choices[index].id)};const share=document.createElement('button');share.type='button';share.className='secondary';share.textContent='Share file';share.onclick=async()=>{try{const response=await fetch(url);const blob=await response.blob();const file=new File([blob],item.file_name,{type:item.media_type||blob.type});if(navigator.canShare?.({files:[file]}))await navigator.share({files:[file],title:item.file_name});else if(navigator.share)await navigator.share({title:item.file_name,url});else{await navigator.clipboard.writeText(url);msg('folder-message','Secure file link copied.')}}catch(e){if(e.name!=='AbortError')msg('folder-message','Sharing unavailable. Use Save to this device.')}};const del=document.createElement('button');del.type='button';del.className='secondary danger-action';del.textContent='Delete file';del.onclick=()=>deleteMediaItem(item);actions.append(download,move,share,del);host.append(actions)});show('viewer')}
$('notification-button')?.addEventListener('click',()=>navigateToFolder('recent'));
$('viewer-close').onclick=()=>hide('viewer');$('viewer').onclick=e=>{if(e.target===$('viewer'))hide('viewer')};document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('viewer').classList.contains('hidden'))hide('viewer')});document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')stopViewerMedia()});window.addEventListener('pagehide',stopViewerMedia);$('search')?.addEventListener('input',render);$('sort')?.addEventListener('change',render);
function detectFileType(file){
 const ext=(file.name.split('.').pop()||'').toLowerCase();
 const types={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',gif:'image/gif',webp:'image/webp',heic:'image/heic',heif:'image/heif',avif:'image/avif',tif:'image/tiff',tiff:'image/tiff',bmp:'image/bmp',mp4:'video/mp4',mov:'video/quicktime',m4v:'video/x-m4v',webm:'video/webm',mkv:'video/x-matroska',avi:'video/x-msvideo',mpeg:'video/mpeg',mpg:'video/mpeg',mpe:'video/mpeg',ogv:'video/ogg','3gp':'video/3gpp','3g2':'video/3gpp2',mts:'video/mp2t',m2ts:'video/mp2t',ts:'video/mp2t',wmv:'video/x-ms-wmv',flv:'video/x-flv',f4v:'video/x-f4v',pdf:'application/pdf',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',ppt:'application/vnd.ms-powerpoint',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',txt:'text/plain',rtf:'application/rtf',csv:'text/csv',zip:'application/zip',rar:'application/vnd.rar','7z':'application/x-7z-compressed',pages:'application/octet-stream',numbers:'application/octet-stream',key:'application/octet-stream',md:'text/markdown',json:'application/json',mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',aac:'audio/aac',ogg:'audio/ogg',flac:'audio/flac'};
 const browserType=(file.type||'').toLowerCase();
 return browserType&&browserType!=='application/octet-stream'?browserType:(types[ext]||browserType||'application/octet-stream');
}
async function consumeIncomingSharedFiles(){
 if(!vault||!('indexedDB' in window))return;
 try{
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('together-space-share-inbox',1);request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('incoming'))request.result.createObjectStore('incoming',{keyPath:'id'})};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
  const record=await new Promise((resolve,reject)=>{const tx=db.transaction('incoming','readonly');const request=tx.objectStore('incoming').get('pending');request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>reject(request.error)});
  if(!record||!Array.isArray(record.files)||!record.files.length){db.close();return}
  const files=record.files.filter(file=>file instanceof File&&file.size>0);
  if(!files.length){db.close();return}
  msg('upload-message','Received '+files.length+' file'+(files.length===1?'':'s')+' from another app. Uploading to '+vault.name+'…');
  await uploadFiles(files);
  await new Promise((resolve,reject)=>{const tx=db.transaction('incoming','readwrite');tx.objectStore('incoming').delete('pending');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});
  db.close();
 }catch(error){console.warn('Could not process incoming shared files:',error);msg('upload-message','Files were shared to OneSpace but could not be imported yet. Reopen the app and try again.')}
}
async function uploadFiles(fileList){
 if(!vault){msg('upload-message','Open or create a workspace before uploading.');return}
 const files=[...fileList];if(!files.length)return;
 const buttons=[...document.querySelectorAll('.upload')];buttons.forEach(b=>b.classList.add('busy'));
 let completed=0;
 try{
  for(const f of files){
   const mime=detectFileType(f),safeName=f.name.replace(/[^a-zA-Z0-9._-]/g,'_'),path=vault.id+'/'+crypto.randomUUID()+'-'+safeName;
   msg('upload-message','Uploading '+f.name+'…');msg('folder-message','Uploading '+f.name+'…');
   const {data:user,error:userError}=await sb.auth.getUser();if(userError)throw userError;if(!user?.user)throw new Error('Your session expired. Sign in again.');
   let result=await sb.storage.from(BUCKET).upload(path,f,{contentType:mime,upsert:false,cacheControl:'3600'});
   // Private buckets may reject HEIC/QuickTime or less common MIME labels.
   // Preserve the original bytes and retry with a neutral content type.
   if(result.error&&/mime|content.?type|file type|not supported/i.test(result.error.message||'')){
    result=await sb.storage.from(BUCKET).upload(path,f,{contentType:'application/octet-stream',upsert:false,cacheControl:'3600'});
   }
   if(result.error)throw new Error(result.error.message||'Storage upload failed.');
   const {error:insertError}=await sb.from('media_items').insert({vault_id:vault.id,file_name:f.name,storage_path:path,media_type:mime,byte_size:f.size,uploader_id:user.user.id,folder_id:currentFolderId});
   if(insertError){await sb.storage.from(BUCKET).remove([path]);throw insertError}
   completed++;
  }
  msg('upload-message',completed+' file'+(completed===1?'':'s')+' uploaded successfully.');msg('folder-message',completed+' file'+(completed===1?'':'s')+' uploaded successfully.');
  await loadMedia();
 }catch(err){
  const detail=err?.message||'Unknown error';
  const hint=/size|large|payload|exceed/i.test(detail)?' The file may exceed the bucket size limit.':/mime|content.?type|file type|not supported/i.test(detail)?' Check the vault-media bucket allowed MIME types in Supabase.':'';
  const message='Upload failed: '+detail+'.'+hint;
  msg('upload-message',message);msg('folder-message',message);
 }finally{
  document.querySelectorAll('input[type=file]').forEach(x=>x.value='');buttons.forEach(b=>b.classList.remove('busy'));
 }
}

// Workspace notes: Unicode text is stored verbatim; only the device's optional English spellchecker is enabled.
let noteRows=[],activeNote=null,notesSaveChain=Promise.resolve(),notesSaveTimer=null;
function renderNotesList(){
 const host=$('notes-list');host.replaceChildren();
 $('notes-list-empty').classList.toggle('hidden',noteRows.length>0);
 noteRows.forEach(note=>{
  const card=document.createElement('button');card.type='button';card.className='note-card';
  const icon=document.createElement('span');icon.className='note-card-icon';icon.textContent='✎';
  const title=document.createElement('b');title.textContent=note.title||'Untitled note';
  const preview=document.createElement('small');preview.textContent=(note.content||'').replace(/\s+/g,' ').slice(0,92)||'Empty note';
  const date=document.createElement('small');date.className='note-list-date';date.textContent=new Date(note.updated_at||note.created_at).toLocaleDateString();
  const details=document.createElement('span');details.className='note-card-details';details.append(title,preview,date);
  card.append(icon,details);card.onclick=()=>openNote(note.id);host.append(card);
 });
}
function showNoteEditor(){
 const has=!!activeNote;
 $('notes-list-screen').classList.toggle('hidden',has);
 $('notes-editor-screen').classList.toggle('hidden',!has);
 if(has){$('note-title').value=activeNote.title||'';$('note-content').value=activeNote.content||'';$('note-status').textContent='Saved'}
 renderNotesList();
}
async function loadNotes(){
 if(!vault)return;
 const {data,error}=await sb.from('workspace_notes').select('*').eq('vault_id',vault.id).order('updated_at',{ascending:false});
 if(error){msg('notes-message','Notes need a one-time Supabase setup. Run supabase/workspace-notes.sql, then refresh. Details: '+error.message);noteRows=[];renderNotesList();return}
 noteRows=data||[];
 if(activeNote){const latest=noteRows.find(n=>n.id===activeNote.id);if(latest)activeNote=latest;else activeNote=null}
 renderNotesList();showNoteEditor();
}
async function openNotes(){
 if(!vault)return;
 activeNote=null;
 hide('home-view');hide('folder-view');hide('profile-panel');hide('share-panel');show('notes-view');
 await loadNotes();activeNote=null;showNoteEditor();window.scrollTo(0,0);
}
async function openNote(id){
 await saveActiveNote();
 const note=noteRows.find(n=>n.id===id);if(!note)return;
 activeNote={...note};showNoteEditor();
}
async function createNote(){
 if(!vault)return;
 await saveActiveNote();
 const proposed=prompt('Give your note a name:','Untitled note');
 if(proposed===null)return;
 const title=proposed.trim();if(!title){alert('Please enter a name for your note.');return}
 try{
  msg('notes-message','Creating note…');
  const {data:userData,error:userError}=await sb.auth.getUser();if(userError)throw userError;
  const {data,error}=await sb.from('workspace_notes').insert({vault_id:vault.id,title,content:'',created_by:userData.user.id}).select('*').single();
  if(error)throw error;
  noteRows.unshift(data);activeNote=data;showNoteEditor();msg('notes-message','');$('note-content').focus();
 }catch(err){msg('notes-message','Could not create note: '+(err.message||'Unknown error'))}
}
function saveActiveNote(){
 if(!activeNote||!vault)return Promise.resolve(true);
 const snapshot={id:activeNote.id,title:$('note-title').value.trim()||'Untitled note',content:$('note-content').value};
 $('note-status').textContent='Saving…';
 notesSaveChain=notesSaveChain.then(async()=>{
  const {data,error}=await sb.from('workspace_notes').update({title:snapshot.title,content:snapshot.content,updated_at:new Date().toISOString()}).eq('id',snapshot.id).eq('vault_id',vault.id).select('*').maybeSingle();
  if(error)throw error;if(!data)throw new Error('The note was not saved. Check workspace note permissions.');
  noteRows=noteRows.map(n=>n.id===snapshot.id?data:n);
  if(activeNote?.id===snapshot.id){activeNote=data;$('note-status').textContent='Saved';}
  renderNotesList();return true;
 }).catch(err=>{if(activeNote?.id===snapshot.id)$('note-status').textContent='Not saved';msg('notes-message','Could not save note: '+(err.message||'Unknown error'));return false});
 return notesSaveChain;
}
function scheduleNoteSave(){if(!activeNote)return;$('note-status').textContent='Unsaved changes';clearTimeout(notesSaveTimer);notesSaveTimer=setTimeout(()=>saveActiveNote(),900)}
$('open-notes').onclick=openNotes;
$('notes-back').onclick=async()=>{await saveActiveNote();hide('notes-view');show('home-view');window.scrollTo(0,0)};
$('new-note').onclick=createNote;
$('note-list-back').onclick=async()=>{await saveActiveNote();activeNote=null;showNoteEditor();window.scrollTo(0,0)};
$('note-title').addEventListener('input',scheduleNoteSave);
$('note-content').addEventListener('input',scheduleNoteSave);
$('note-title').addEventListener('blur',()=>saveActiveNote());
$('save-note').onclick=async()=>{clearTimeout(notesSaveTimer);const ok=await saveActiveNote();if(ok){activeNote=null;showNoteEditor();msg('notes-message','Note saved and minimized to your notes.')}};

$('file-input').onchange=e=>uploadFiles(e.target.files);$('folder-file-input').onchange=e=>uploadFiles(e.target.files);


// Installable app support and automatic app-shell updates.
if('serviceWorker' in navigator){
 const checkAppUpdate=async()=>{
  try{
   const reg=await navigator.serviceWorker.register('./sw.js?v=75',{scope:'./'});
   await reg.update();
   reg.addEventListener('updatefound',()=>{
    const worker=reg.installing;
    if(worker)worker.addEventListener('statechange',()=>{
     if(worker.state==='installed'&&navigator.serviceWorker.controller)worker.postMessage({type:'SKIP_WAITING'});
    });
   });
  }catch(err){console.warn('App update check unavailable',err)}
 };
 window.addEventListener('load',checkAppUpdate);
 window.addEventListener('pageshow',()=>{if(document.visibilityState==='visible')checkAppUpdate()});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')checkAppUpdate()});
 window.addEventListener('focus',checkAppUpdate);
 navigator.serviceWorker.addEventListener('controllerchange',()=>window.location.reload());
}

$('setup-shared-access')?.addEventListener('click',()=>{hide('setup');show('gallery');show('shared-access-panel');$('setup-shared-access')?.classList.remove('hidden');$('shared-access-share-id').value='';$('shared-access-code').value='';msg('shared-access-message','Enter the inviter’s Shared ID and current 8-digit code.')});
