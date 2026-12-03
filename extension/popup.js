// The toolbar popup saves the active tab at once, then shows the library's
// quick-save page so the website can be filed in a category.
const frame=document.querySelector('#frame');
const fallback=document.querySelector('#fallback');
const libraryOrigin=CAPTURE_CONFIG.base;
let ready=false,usingFallback=false,saving=null,outcome=null,signed='',detail='';
const report=()=>{document.title=['Reference Library',signed,outcome?.type,detail].filter(Boolean).join(' · ');};

function send(message){if(ready&&frame.contentWindow)frame.contentWindow.postMessage(message,libraryOrigin);}
function sync(){if(saving)send(saving);if(outcome)send(outcome);}
function showFallback(){
  if(ready)return;usingFallback=true;frame.hidden=true;fallback.hidden=false;document.querySelector('#open-library').hidden=false;
  renderFallback();document.querySelector('#open-library').focus();
}
// Until the library page answers, the popup shows its own status instead of a blank frame.
function showInterim(){if(!ready&&!usingFallback){fallback.hidden=false;document.querySelector('#open-library').hidden=true;renderFallbackStatus();}}
function renderFallbackStatus(){const status=document.querySelector('#fallback-status');status.textContent=!outcome?'Saving…':outcome.type==='qs-saved'?(outcome.trashed?'This page is in Trash':'Saved'):(outcome.queued?'Saved for later':'Not saved');}
function renderFallback(){
  if(!usingFallback)return;
  const status=document.querySelector('#fallback-status'),note=document.querySelector('#fallback-note');
  if(!outcome){status.textContent='Saving…';return;}
  if(outcome.type==='qs-saved'){status.textContent=outcome.trashed?'This page is in Trash':'Saved';note.textContent=outcome.trashed?'Restore it from Connections & Trash in your library.':'Open your library to choose a category.';if(!outcome.trashed)setTimeout(()=>window.close(),2500);}
  else{status.textContent=outcome.queued?'Saved for later':'Not saved';note.textContent=outcome.message||'';}
}
document.querySelector('#open-library').addEventListener('click',()=>{chrome.tabs.create({url:libraryOrigin});window.close();});
window.addEventListener('keydown',e=>{if(e.key==='Escape')window.close();});

window.addEventListener('message',e=>{
  if(e.source!==frame.contentWindow||e.origin!==libraryOrigin)return;
  const m=e.data||{};
  // The title is never shown in a popup; it reports the connection state for checks.
  if(m.type==='qs-ready'){signed=m.signedIn?'signed in':'signed out';report();}
  if(m.type==='qs-ready'&&!usingFallback){if(!ready){ready=true;fallback.hidden=true;frame.hidden=false;frame.focus();sync();}}
  if(m.type==='qs-height'&&Number.isFinite(m.height))frame.style.height=`${Math.min(560,Math.max(48,m.height))}px`;
  if(m.type==='qs-close')window.close();
});

async function reloadOnce(){
  try{const {popupReloadAt=0}=await chrome.storage.local.get('popupReloadAt');if(Date.now()-popupReloadAt<120000)return false;await chrome.storage.local.set({popupReloadAt:Date.now()});return true;}
  catch{return false;}
}
async function start(){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if(!tab){outcome={type:'qs-failed',message:'No active tab.'};showFallback();return;}
  // Chrome can keep running an older background worker after the extension's files
  // change. That worker never answers the popup, so reload the extension once.
  const ping=await chrome.runtime.sendMessage({type:'popup-ping'}).catch(()=>undefined);
  if(!ping?.version&&await reloadOnce()){
    fallback.hidden=false;document.querySelector('#open-library').hidden=true;
    document.querySelector('#fallback-status').textContent='Updating the extension';
    document.querySelector('#fallback-note').textContent='Click it again to save this page.';
    setTimeout(()=>chrome.runtime.reload(),1600);return;
  }
  frame.src=`${libraryOrigin}/quick-save.html`;showInterim();
  // The page loads its module after the document, so greet it until it answers.
  const hello=setInterval(()=>{if(ready||usingFallback){clearInterval(hello);return;}frame.contentWindow?.postMessage({type:'qs-hello'},libraryOrigin);},150);
  setTimeout(()=>{clearInterval(hello);if(!ready)showFallback();},5000);
  saving={type:'qs-saving',title:tab.title||tab.url||'',url:tab.url||''};sync();
  const result=await chrome.runtime.sendMessage({type:'popup-save',tabId:tab.id}).catch(error=>({ok:false,error:error.message}));
  if(result?.library){window.close();return;}
  outcome=result?.ok&&result.id?{type:'qs-saved',id:result.id,kind:result.kind,trashed:result.trashed}
    :{type:'qs-failed',queued:!!result?.queued,message:result?.error||(result===undefined?'The extension did not answer. Try again in a moment.':'Could not save this page.')};
  detail=result===undefined?`no reply (worker ${ping?.version||'silent'})`:JSON.stringify(result).slice(0,200);report();
  sync();renderFallback();if(!usingFallback&&!ready)renderFallbackStatus();
}
start();
