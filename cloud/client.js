import {syncNotice} from '../web/sync-status.js';
import {createClient} from '@supabase/supabase-js';
import {readLibraryState} from './library-state.js';
import {createCategoryStore} from './category-store.js';
import {showLoadingGrid,beginHeaderLoading,revealHeaderControls} from '/loading.js';
const db=createClient(SUPABASE_URL,SUPABASE_KEY);
let user;
const main=document.querySelector('main');
beginHeaderLoading();
// This shell contains no saved data. Private reads still wait for getUser below.
main.hidden=false;showLoadingGrid(document.querySelector('#captures'),'x_post');
document.querySelector('#loading-status').textContent='Loading your library';
const labLink=document.querySelector('.lab-link');
const personalLabel=document.querySelector('#privacy-status');
const notice=document.createElement('p');notice.className='status';notice.setAttribute('role','status');
const login=document.createElement('form');login.className='cloud-login';
const title=document.createElement('h1');title.textContent='Your private library';
const description=document.createElement('p');description.textContent='Sign in with your email to open your saved references.';
const email=document.createElement('input');email.type='email';email.required=true;email.autocomplete='email';email.placeholder='Email address';email.setAttribute('aria-label','Email address');
const submit=document.createElement('button');submit.type='submit';submit.textContent='Email me a sign-in link';
login.append(title,description,email,submit,notice);
login.addEventListener('submit',async e=>{e.preventDefault();submit.disabled=true;notice.textContent='Sending your sign-in link…';const {error}=await db.auth.signInWithOtp({email:email.value.trim(),options:{emailRedirectTo:location.origin+'/'}});notice.textContent=error?error.message:'Check your email and open the sign-in link on this device.';submit.disabled=false;});
function signedOut(){main.hidden=true;document.querySelector('nav').hidden=true;document.querySelector('#search-slot').hidden=true;labLink.hidden=true;document.querySelector('#library-management').hidden=true;document.querySelector('#folder-bar').hidden=true;revealHeaderControls();document.body.append(login);}
const initial=await db.auth.getSession();
if(initial.error)notice.textContent=initial.error.message;
if(!initial.data.session){signedOut();await new Promise(resolve=>{const {data:{subscription}}=db.auth.onAuthStateChange((event,session)=>{if(session){subscription.unsubscribe();resolve();}});});}
const verified=await db.auth.getUser();
if(verified.error||!verified.data.user){await db.auth.signOut({scope:'local'});location.replace('/');throw Error('Sign in again to continue.');}
user=verified.data.user;
login.remove();main.hidden=false;beginHeaderLoading();labLink.hidden=false;
labLink.textContent='Sign out';labLink.setAttribute('aria-label','Sign out');labLink.href='#';labLink.addEventListener('click',async e=>{e.preventDefault();const {error}=await db.auth.signOut({scope:'local'});if(error){document.querySelector('#status').textContent=error.message;return;}location.replace('/');});
personalLabel.textContent='Private · Saved in your account';
const reply=data=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
const categories=createCategoryStore(db);
// Category names are read with each refresh so ones created from the extension appear.
// A failed or slow read returns undefined so the app keeps the categories it has.
const readCategories=()=>Promise.race([categories.read(),new Promise((_,reject)=>setTimeout(()=>reject(Error('timeout')),8000))]).catch(()=>undefined);
const withCategories=async(state,list)=>({...state,website_categories:await list});
const loadState=async options=>{
 const list=readCategories();
 const state=await readLibraryState(async(offset,size)=>{
  const {data,error}=await db.from('library_references').select('id,record,motion,poster,metadata').is('deleted_at',null).order('saved_at',{ascending:false}).order('id').range(offset,offset+size-1).abortSignal(AbortSignal.timeout(20000));
  if(error)throw error;return data;
 },{...options,onProgress:options?.onProgress&&(async partial=>options.onProgress(await withCategories(partial,list)))});
 return withCategories(state,list);
};
window.libraryAPI={
 cloud:true,
 loadState,
 async request(path,method='GET',body,options={}){
  if(path==='/api/state')return reply(await loadState());
  if(path==='/api/status')return reply(await cloudRequest('/status'));
  const image=path.match(/^\/api\/image\/([a-f0-9]{32})$/);
  if(image){const {data,error}=await db.storage.from('previews').download(`${user.id}/${image[1]}.jpg`,{}, {signal:options.signal});if(error)throw error;return new Response(data,{headers:{'Content-Type':'image/jpeg'}});}
  if(path==='/api/trash'){
   const {error}=await db.from('library_references').update({deleted_at:new Date().toISOString()}).eq('id',body.id);if(error)throw error;return reply({ok:true});
  }
  if(path==='/api/refresh-media')return reply(await cloudRequest('/refresh',body));
  if(path==='/api/categories/create')return reply(await categories.create(body.name));
  if(path==='/api/categories/rename')return reply({list:await categories.rename(body.id,body.name)});
  if(path==='/api/categories/remove')return reply({list:await categories.remove(body.id)});
  if(path==='/api/categories/assign')return reply(await categories.assign(body.id,body.category||null));
  throw Error('This action is not available.');
 }
};
async function cloudRequest(path,body={}){
 const {data:{session},error}=await db.auth.getSession();if(error||!session)throw Error('Sign in again to continue.');
 const r=await fetch(SUPABASE_URL+'/functions/v1/library-service'+path,{method:'POST',...(path==='/status'?{signal:AbortSignal.timeout(20000)}:{}),headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Cloud connection failed.');return data;
}
const tools=document.createElement('details');tools.className='cloud-tools';
const summary=document.createElement('summary');summary.textContent='Connections & Trash';summary.setAttribute('aria-label','Connections & Trash');
const panel=document.createElement('div');panel.className='cloud-panel';
const report=document.createElement('p');report.setAttribute('role','status');
function action(label,fn){const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('aria-label',label);button.addEventListener('click',async()=>{button.disabled=true;try{await fn();}catch(e){report.textContent=e.message;}finally{button.disabled=false;}});button.className='menu-item';panel.append(button);return button;}
async function connectionStatus(){const status=await cloudRequest('/status');report.textContent=status?`${syncNotice(status)}. ${status.message||''} · $${((status.allowance_used_units??status.reserved_units??0)/1000).toFixed(3)} of $${((status.budget_units||3000)/1000).toFixed(2)} ${status.budget_mode==='monthly'?'monthly ':''}allowance reserved (conservative estimate, not your actual X bill).${status.budget_mode==='monthly'?' Renews '+new Date(status.budget_reset_at*1000).toLocaleDateString()+'.':''} Bookmarks are checked every ${(status.check_interval_seconds||900)/60} minutes. ${status.browser_folder_sync_enabled?'Folder checks run automatically when Chrome is in front and the computer is idle. '+(status.browser_folder_error||''):status.browser_folder_pending?'Automatic folders are connected. After access is enabled in the extension tab, the first check runs while Chrome is in front and the computer is idle.':'Folder moves are checked daily and when new bookmarks arrive.'}`:'X cloud connection is not ready yet.';}

action('Connect extension',async()=>{
 if(document.documentElement.dataset.libraryExtension!=='cloud-v1')throw Error('Reload the updated Reference Library extension in Chrome, then reload this page.');
 const ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{window.removeEventListener('message',listener);reject(Error('Extension did not respond. Reload it and try again.'));},10000);function listener(event){if(event.source===window&&event.origin===location.origin&&event.data?.type==='library-connected'){clearTimeout(timer);window.removeEventListener('message',listener);event.data.ok?resolve(event.data):reject(Error('Could not connect the extension.'));}}window.addEventListener('message',listener);});
 const {token}=await cloudRequest('/device');window.postMessage({type:'library-connect',token},location.origin);await ready;report.textContent='Extension connected. New saves go directly to your private cloud library.';
});
action('Set up automatic folder sync',async()=>{
 if(document.documentElement.dataset.libraryFolderExtension!=='v1')throw Error('Reload the updated Reference Library extension in Chrome, then reload this page.');
 report.textContent='Connecting automatic folders…';
 const result=await cloudRequest('/folders/browser/connect');if(!result.token)throw Error(result.message||'An X check is running. Try again shortly.');
 const ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{window.removeEventListener('message',listener);reject(Error('The extension did not respond. Reload it and try again.'));},10000);function listener(e){if(e.source===window&&e.origin===location.origin&&e.data?.type==='library-folders-connected'){clearTimeout(timer);window.removeEventListener('message',listener);e.data.ok?resolve():reject(Error('Could not connect automatic folders.'));}}window.addEventListener('message',listener);});
 window.postMessage({type:'library-folders-connect',token:result.token,account:result.account_handle},location.origin);await ready;report.textContent='Finish enabling automatic folders in the extension tab.';
});
action('Turn off automatic folder sync',async()=>{await cloudRequest('/folders/browser/revoke');window.postMessage({type:'library-folders-disconnect'},location.origin);await connectionStatus();window.dispatchEvent(new Event('library-refresh'));});
action('Check X now',async()=>{report.textContent='Checking X…';const result=await cloudRequest('/check');report.textContent=result.message;window.dispatchEvent(new Event('library-refresh'));});
action('Sync X folders now',async()=>{report.textContent='Syncing X folders…';const result=await cloudRequest('/folders/check');report.textContent=result.message;window.dispatchEvent(new Event('library-refresh'));});
action('Pause X checks',async()=>{await cloudRequest('/control',{enabled:false});await connectionStatus();window.dispatchEvent(new Event('library-refresh'));});
action('Resume X checks',async()=>{await cloudRequest('/control',{enabled:true});await connectionStatus();window.dispatchEvent(new Event('library-refresh'));});
action('Reconnect X',async()=>{const result=await cloudRequest('/reconnect');location.assign(result.url);});
action('Disconnect extensions',async()=>{await cloudRequest('/device/revoke');report.textContent='Extension connections revoked. Pending saves stay in their browser queues.';});
const trash=document.createElement('div');trash.className='trash-list';
action('Open Trash',async()=>{
 const {data,error}=await db.from('library_references').select('id,record').not('deleted_at','is',null);if(error)throw error;
 trash.replaceChildren();if(!data.length)trash.textContent='Trash is empty.';
 for(const row of data){const line=document.createElement('p'),button=document.createElement('button');line.append(document.createTextNode(row.record.title+' '));button.textContent='Restore';button.addEventListener('click',async()=>{button.disabled=true;const {error}=await db.from('library_references').update({deleted_at:null}).eq('id',row.id);if(error){report.textContent=error.message;button.disabled=false;return;}line.remove();window.dispatchEvent(new Event('library-refresh'));});line.append(button);trash.append(line);}
});
const categoryList=document.createElement('div');categoryList.className='trash-list category-list';
async function showCategories(){
 const list=await categories.read();categoryList.replaceChildren();
 if(!list.length){categoryList.textContent='No website categories yet. Create one from the Websites tab or when you save a page.';return;}
 for(const c of list){
  const line=document.createElement('p'),name=document.createElement('span'),rename=document.createElement('button'),remove=document.createElement('button');
  name.textContent=c.name+' ';rename.type=remove.type='button';rename.textContent='Rename';remove.textContent='Delete';
  rename.addEventListener('click',()=>{
   const form=document.createElement('form'),input=document.createElement('input'),save=document.createElement('button');
   input.value=c.name;input.maxLength=40;input.setAttribute('aria-label',`New name for ${c.name}`);save.type='submit';save.textContent='Save';
   form.append(input,save);line.replaceChildren(form);input.focus();input.select();
   form.addEventListener('submit',async e=>{e.preventDefault();save.disabled=true;try{await categories.rename(c.id,input.value);await showCategories();window.dispatchEvent(new Event('library-refresh'));}catch(err){report.textContent=err.message;save.disabled=false;}});
   input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();showCategories().catch(err=>{report.textContent=err.message;});}});
  });
  remove.addEventListener('click',async()=>{
   if(remove.dataset.confirm!=='true'){remove.dataset.confirm='true';remove.textContent='Delete? Its websites move to Unfiled';return;}
   remove.disabled=true;try{await categories.remove(c.id);await showCategories();window.dispatchEvent(new Event('library-refresh'));}catch(err){report.textContent=err.message;remove.disabled=false;}
  });
  line.append(name,rename,document.createTextNode(' '),remove);categoryList.append(line);
 }
}
action('Website categories',showCategories);
panel.append(report,trash,categoryList);tools.append(summary,panel);
tools.addEventListener('toggle',()=>{if(tools.open)connectionStatus().catch(e=>{report.textContent=e.message;});});
document.querySelector('#connection-tools').append(tools);
// Connection recovery remains available at #manage without an account menu.
function managementView(){const visible=location.hash==='#manage';document.querySelector('#library-management').hidden=!visible;tools.open=visible;}
window.addEventListener('hashchange',managementView);managementView();
db.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')location.replace('/');});
await import('/app.js');
