import {createClient} from '@supabase/supabase-js';
import {createCategoryStore} from './category-store.js';
import {categoryOptions} from '../web/categories.js';

// Runs inside the extension popup's iframe. The extension saves the page with its
// capture-only token; this page, signed in as the owner, files it in a category.
const db=createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{detectSessionInUrl:false}});
const store=createCategoryStore(db);
const $=s=>document.querySelector(s);
const statusText=$('#qs-status'),statusIcon=$('#qs-icon'),titleText=$('#qs-title'),chips=$('#qs-chips'),section=$('#qs-categories'),note=$('#qs-note');
let parentOrigin=null,saved=null,failed=false,pending=null,busy=false,list=[],signedIn=false;

const post=message=>{if(parentOrigin)parent.postMessage(message,parentOrigin);};
const close=(delay=0)=>setTimeout(()=>post({type:'qs-close'}),delay);
function setStatus(state,text){statusIcon.dataset.state=state;statusText.textContent=text;}
function el(tag,text,cls){const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;}

function chip(label,{id=null,cls='',action}){
  const b=el('button',null,`qs-chip ${cls}`.trim());b.type='button';b.tabIndex=-1;
  if(id)b.dataset.category=id;
  b.append(el('span',label,'qs-chip-label'));
  b.addEventListener('click',()=>action(b));
  return b;
}
function renderChips(){
  chips.replaceChildren();
  for(const c of list)chips.append(chip(c.name,{id:c.id,action:()=>choose(c)}));
  chips.append(chip('New',{cls:'qs-chip-new',action:b=>newField(b)}));
  updatePressed();
  const first=chips.querySelector('.qs-chip');if(first)first.tabIndex=0;
}
function updatePressed(){for(const b of chips.querySelectorAll('[data-category]'))b.setAttribute('aria-pressed',String(pending?.id===b.dataset.category));}
function newField(button){
  const form=el('form',null,'qs-new'),input=el('input');
  input.type='text';input.placeholder='Category name';input.maxLength=40;input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label','New category name');
  form.append(input);button.replaceWith(form);input.focus();
  form.addEventListener('submit',async e=>{
    e.preventDefault();const name=input.value.trim();if(!name||busy)return;busy=true;input.disabled=true;
    try{const result=await store.create(name);list=result.list;busy=false;await choose(result.category);}
    catch(error){busy=false;input.disabled=false;input.focus();note.textContent=error.message;}
  });
  input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();renderChips();focusChip(-1);}});
}
async function choose(category){
  if(busy||failed)return;
  pending=category;renderChips();focusChip(list.findIndex(c=>c.id===category.id));
  if(!saved){setStatus('saving','Saving…');note.textContent=`Will file in ${category.name}`;return;}
  await apply();
}
async function apply(){
  if(!pending||!saved||busy)return;
  busy=true;note.textContent='';
  try{
    // The capture can land a moment after the extension reports it; retry briefly.
    let result=null;
    for(let attempt=0;attempt<6;attempt++){result=await store.assign(saved.id,pending.id);if(result.found)break;await new Promise(r=>setTimeout(r,500));}
    if(!result?.found)throw Error('Saved, but the website was not found yet. File it from your library.');
    setStatus('done',`Saved to ${pending.name}`);close(650);
  }catch(error){note.textContent=error.message;setStatus('done','Saved');}
  finally{busy=false;}
}
function focusChip(index){
  const all=[...chips.children].map(n=>n.matches('button')?n:n.querySelector('input')).filter(Boolean);
  if(!all.length)return;const target=all[(index+all.length)%all.length];
  for(const b of chips.querySelectorAll('.qs-chip'))b.tabIndex=-1;if(target.matches('button'))target.tabIndex=0;target.focus();
}
chips.addEventListener('keydown',e=>{
  if(e.target.tagName==='INPUT')return;
  const all=[...chips.querySelectorAll('.qs-chip')],index=all.indexOf(document.activeElement);
  if(['ArrowRight','ArrowDown'].includes(e.key)){e.preventDefault();focusChip(index+1);}
  if(['ArrowLeft','ArrowUp'].includes(e.key)){e.preventDefault();focusChip(index-1);}
  if(e.key==='Home'){e.preventDefault();focusChip(0);}
  if(e.key==='End'){e.preventDefault();focusChip(-1);}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.defaultPrevented)post({type:'qs-close'});});

function onSaved(message){
  saved={id:message.id,kind:message.kind};
  if(message.trashed){failed=true;section.hidden=true;setStatus('error','This page is in Trash');note.textContent='Restore it from Connections & Trash in your library.';return;}
  if(message.kind==='x_post'){section.hidden=true;setStatus('done','Saved');note.textContent='X posts are filed by their X folders.';close(1400);return;}
  if(pending)apply();else setStatus('done','Saved');
}
window.addEventListener('message',e=>{
  if(e.source!==parent||!/^chrome-extension:\/\/[a-p]{32}$/.test(e.origin))return;
  parentOrigin=e.origin;const m=e.data||{};
  if(m.type==='qs-hello'){post({type:'qs-ready',signedIn});if(signedIn)focusChip(0);}
  if(m.type==='qs-saving'){titleText.textContent=m.title||'';titleText.title=m.url||'';setStatus('saving','Saving…');}
  if(m.type==='qs-saved')onSaved(m);
  if(m.type==='qs-failed'){failed=true;section.hidden=true;setStatus('error',m.queued?'Saved for later':'Not saved');note.textContent=m.message||'';}
});
new ResizeObserver(()=>post({type:'qs-height',height:Math.ceil(document.documentElement.getBoundingClientRect().height)})).observe(document.body);

try{
  const {data:{session}}=await db.auth.getSession();
  if(!session)throw Error('signed-out');
  list=categoryOptions(await store.read());signedIn=true;
  section.hidden=false;renderChips();if(parentOrigin)focusChip(0);
}catch{
  section.hidden=true;
  const link=el('a','Open your library to sign in');link.href='/';link.target='_blank';link.rel='noopener';
  note.replaceChildren(document.createTextNode('Categories need your library sign-in. '),link);
}
document.documentElement.dataset.ready='true';
post({type:'qs-ready',signedIn});
