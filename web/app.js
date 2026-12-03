import {syncNotice} from './sync-status.js';
import {createDetailMotion} from './detail-motion.js';
import {folderOptions,inFolder,toggleFolder,validFolderSelection} from './folders.js';
import {categoryOptions,inCategory,validCategorySelection} from './categories.js';
import {createCardMenu} from './card-menu.js';
import {mountCollectionMenu} from './collection-menu.js';
import {createNavigationMotion} from './navigation-motion.js';
import {createCollectionScroll} from './collection-scroll.js';
import {createGridCache} from './grid-cache.js';
import {matchesReference,searchShortcut} from './search.js';
import {skeletonBox,watchPreview,acquirePreview,syncPreviews,showLoadingGrid,clearLoadingGrid,measureLoadingGrid,beginHeaderLoading,revealHeaderControls,showFolderLoading,clearFolderLoading,revealMedia,settleLoadingReveal} from './loading.js';
const $ = s => document.querySelector(s);
const token = $('meta[name="local-token"]').content;
let state=null, section='x_post', query='', activeId=null,  returnFocus=null, pendingRefresh=false;
let selectedFolders=[],selectedCategories=[],folderOptionSignature='';
const gridCleanups=[],detailCleanups=[],players=new Set();
const dialog=$('#detail');
let detailSource=null;
const detailMotion=createDetailMotion(dialog,()=>detailSource?.getBoundingClientRect(),()=>document.querySelector('.topbar')?.getBoundingClientRect().bottom||0);
const navigationMotion=createNavigationMotion($('#captures'),renderGrid);
const collectionScroll=createCollectionScroll(section);
function markDetailSource(id){detailSource?.classList.remove('detail-source');detailSource=document.querySelector(`[data-id="${id}"] .card-surface`);detailSource?.classList.add('detail-source');}
async function api(path,method='GET',data,options={}){const r=window.libraryAPI?await window.libraryAPI.request(path,method,data,options):await fetch(path,{method,...options,headers:{'X-Capture-Token':token,...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});if(!r.ok){let e;try{e=await r.json();}catch{}throw Error(e?.error||'Could not reach your library.');}return r;}
function el(tag,text,cls){const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;}
function icon(name){const i=el('img');i.src=`/icons/${name}.svg`;i.alt='';return i;}
function sizeImage(img,width,height,expanded=false){
 if(!(width>0&&height>0))return;
 img.width=width;img.height=height;
 if(expanded){
  // Auto-sized images otherwise use their alt text's width until src is ready.
  // Reserve the same fitted box before measuring the shared-element entrance.
  img.classList.add('detail-image-sized');
  img.style.setProperty('--image-width',`${width}px`);img.style.setProperty('--image-ratio',width/height);
 }
}
function btn(name,action,cls=''){const b=el('button',name,cls);b.type='button';if(name)b.setAttribute('aria-label',name);b.addEventListener('click',e=>{e.stopPropagation();Promise.resolve(action(e)).catch(error);});return b;}
function iconButton(name,label,action,cls=''){const b=btn('',action,`icon-button ${cls}`);b.append(icon(name));b.setAttribute('aria-label',label);b.title=label;return b;}
document.addEventListener('click',e=>{for(const menu of document.querySelectorAll('.utility-menu[open]'))if(!menu.contains(e.target))menu.open=false;});
let menuEscapeHandled=false;
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;menuEscapeHandled=false;const menus=[...document.querySelectorAll('.utility-menu[open]')];if(menus.length){menuEscapeHandled=true;setTimeout(()=>{menuEscapeHandled=false;},250);e.preventDefault();e.stopImmediatePropagation();const active=menus.find(m=>m.contains(document.activeElement))||menus[0];for(const m of menus)m.open=false;active.querySelector('summary').focus();}},true);
document.addEventListener('toggle',e=>{const menu=e.target;if(menu.matches?.('.utility-menu')&&menu.open)for(const other of document.querySelectorAll('.utility-menu[open]'))if(other!==menu)other.open=false;},true);
function sourceLink(item,cls,label){const a=el('a',null,cls);a.href=item.url;a.target='_blank';a.rel='noopener noreferrer';a.setAttribute('aria-label',label);a.title=label;a.append(icon('arrow-up-right'));a.addEventListener('click',e=>e.stopPropagation());return a;}
function error(e){$('#status').textContent=e.message;if(dialog.open){let n=$('#detail-error');if(!n){n=el('p',null,'motion-note');n.id='detail-error';n.setAttribute('role','alert');$('#detail-footer').append(n);}n.textContent=e.message;}}
function metadata(item){return state.x_metadata?.[item.post_id]||{};}
function author(item){const m=metadata(item), observed=item.author_observed||'';return {name:m.author_name||observed.replace(/\s*@\w+\s*$/,'').trim()||'Author unavailable',handle:m.author_handle||observed.match(/@(\w+)\s*$/)?.[1]||'',avatar:m.avatar};}
function avatar(item){const a=author(item),img=el('img',null,'avatar');img.alt=a.name;if(a.avatar){img.src=a.avatar;img.addEventListener('error',()=>{img.src='/icons/user.svg';img.classList.add('fallback');},{once:true});}else{img.src='/icons/user.svg';img.classList.add('fallback');}return img;}
function postText(item){return metadata(item).text||item.description||item.title;}
function shortTitle(item){const text=postText(item).replace(/https?:\/\/\S+/g,'').trim();const first=text.split(/\n|(?<=[.!?])\s/)[0]||item.title;return first.length>92?first.slice(0,89).trimEnd()+'…':first;}
function date(value){if(!value)return '';const d=new Date(value);return Number.isNaN(+d)?'':d.toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});}
function previewSource(item,remote){
 const key=remote||`${item.id}:${item.updated_at}`;
 const load=async signal=>{
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(20000)]);let url=remote;
  try{
   if(!url)url=URL.createObjectURL(await(await api(`/api/image/${item.id}`,'GET',undefined,{signal:timeout})).blob());
   const image=new Image();image.decoding='async';
   await new Promise((resolve,reject)=>{
    const finish=error=>{timeout.removeEventListener('abort',aborted);image.onload=image.onerror=null;error?reject(error):resolve();};
    const aborted=()=>{image.removeAttribute('src');finish(timeout.reason);};
    image.onload=()=>finish();image.onerror=()=>finish(Error('Preview unavailable'));
    timeout.addEventListener('abort',aborted,{once:true});if(timeout.aborted){aborted();return;}image.src=url;
   });
   await image.decode();return {url,width:image.naturalWidth,height:image.naturalHeight};
  }catch(error){if(!remote&&url)URL.revokeObjectURL(url);throw error;}
 };
 return {key,load,dispose:value=>{if(!remote)URL.revokeObjectURL(value.url);}};
}
function loadPreview(element,item,remote,scope,ready,failed){
 const source=previewSource(item,remote);
 element.setAttribute('aria-busy','true');
 const show=ready,fail=failed;
 ready=value=>{element.removeAttribute('aria-busy');show(value);};
 failed=error=>{element.removeAttribute('aria-busy');fail(error);};
 if(scope==='grid'){
  element.addEventListener('preview-ready',event=>ready(event.detail),{once:true});
  element.addEventListener('preview-error',failed,{once:true});
  gridCleanups.push(watchPreview(element,source.key,source.load,{dispose:source.dispose}));
 }else{
  let disposed=false;const request=acquirePreview(source.key,source.load,{dispose:source.dispose});
  request.promise.then(value=>{if(!disposed)ready(value);}).catch(error=>{if(!disposed&&error.name!=='AbortError')failed(error);});
  detailCleanups.push(()=>{disposed=true;request.release();});
 }
}
function motionPreview(item,media,scope,mediaPoster,albumNeighbor=false){
if(scope==='detail'){const existing=[...players].find(p=>p.itemId===item.id&&p.url===media.url&&p.scope==='grid');if(existing){const borrowed=existing.borrow();detailCleanups.push(borrowed.restore);return borrowed.wrap;}}
const wrap=el('div',null,'motion-wrap'),video=el('video',null,'motion-video');video.muted=true;video.defaultMuted=true;video.loop=true;video.playsInline=true;video.preload='none';video.width=media.width;video.height=media.height;video.setAttribute('aria-label',`Video by ${author(item).name}`);const controls=el('div',null,'motion-controls'),note=el('p',null,'motion-note');note.setAttribute('role','status');let visible=false,disposed=false,blocked=false;const reduced=matchMedia('(prefers-reduced-motion: reduce)');
async function sync(){if(disposed)return;if(!visible||wrap.closest('[hidden]')||document.hidden||(dialog.open&&scope==='grid')||reduced.matches){video.pause();return;}if(blocked)return;if(!video.src)video.src=media.url;try{await video.play();if(!disposed)note.textContent='';}catch(e){if(disposed||e.name==='AbortError')return;blocked=true;note.classList.remove('reduced-note');note.textContent=e.name==='NotAllowedError'?'Autoplay unavailable. Open the original post to watch.':'Preview unavailable. You can still open the original post.';controls.classList.add('needs-action');if(albumNeighbor)show();}}
wrap.style.setProperty('--media-ratio',media.width>0&&media.height>0?media.width/media.height:1);wrap.append(video,controls,note);
if(albumNeighbor){wrap.classList.add('album-video-preview');if(media.width>0)wrap.style.setProperty('--preview-width',`${media.width}px`);}
const bone=skeletonBox();wrap.classList.add('media-loading');wrap.append(bone);
const show=()=>revealMedia(wrap);
video.addEventListener('loadeddata',show,{once:true});
video.addEventListener('error',()=>{show();blocked=true;note.classList.remove('reduced-note');note.textContent='Preview unavailable. You can still open the original post.';controls.classList.add('needs-action');});
const poster=albumNeighbor?mediaPoster:mediaPoster===undefined?state.x_images?.[item.post_id]:mediaPoster;
const withoutPoster=()=>{if(!albumNeighbor||reduced.matches)show();};
if(poster||(!albumNeighbor&&item.has_preview))loadPreview(wrap,item,poster,scope,value=>{video.poster=value.url;show();},withoutPoster);
else withoutPoster();
if(albumNeighbor)detailCleanups.push(()=>settleLoadingReveal(wrap));
const io=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting&&entries[0].intersectionRatio>=(scope==='detail'?.6:.1);sync();},{threshold:[.1,.6]});io.observe(wrap);const preference=()=>{note.classList.toggle('reduced-note',reduced.matches);note.textContent=reduced.matches?'Reduced motion: preview paused. Open the original post to watch.':'';controls.classList.toggle('needs-action',reduced.matches);sync();};if(reduced.matches){note.classList.add('reduced-note');note.textContent='Reduced motion: preview paused. Open the original post to watch.';controls.classList.add('needs-action');}reduced.addEventListener('change',preference);document.addEventListener('visibilitychange',sync);const player={sync,video,itemId:item.id,url:media.url,get scope(){return scope;},borrow(){
 const placeholder=el('div',null,'motion-placeholder');placeholder.style.aspectRatio=`${wrap.getBoundingClientRect().width} / ${wrap.getBoundingClientRect().height}`;wrap.before(placeholder);scope='detail';visible=true;
 return {wrap,restore(){scope='grid';video.muted=true;if(placeholder.isConnected){placeholder.replaceWith(wrap);}sync();}};
}};players.add(player);(scope==='detail'?detailCleanups:gridCleanups).push(()=>{disposed=true;io.disconnect();video.pause();video.removeAttribute('src');video.load();players.delete(player);reduced.removeEventListener('change',preference);document.removeEventListener('visibilitychange',sync);});return wrap;}
function mediaPreview(item,scope){
 const motion=state.motion?.[item.post_id];if(motion)return motionPreview(item,motion,scope);
 const remote=state.x_images?.[item.post_id];
 if(remote||item.has_preview){
  const img=el('img',null,'media media-image');img.alt=`Preview of ${item.kind==='x_post'?shortTitle(item):item.title}`;img.decoding='async';
  const known=metadata(item).media?.[0],source=document.querySelector(`[data-id="${item.id}"] .media-image`);
  if(source?.naturalWidth)sizeImage(img,source.naturalWidth,source.naturalHeight,scope==='detail');
  else if(known?.width&&known?.height)sizeImage(img,known.width,known.height,scope==='detail');
  const wrap=scope==='grid'?el('div',null,'image-preview media-loading'):null;
  if(wrap){wrap.style.aspectRatio=item.kind==='website'?'1.88':String(img.width&&img.height?img.width/img.height:1);wrap.append(img,skeletonBox());}
  const fallback=()=>{
   if(wrap){wrap.removeAttribute('aria-busy');img.remove();if(!wrap.querySelector('.preview-fallback'))wrap.append(el('p','Preview unavailable','preview-fallback'));revealMedia(wrap);}
   else img.replaceWith(el('div','Preview unavailable. Open the source to view this reference.','text-preview'));
  };
  loadPreview(wrap||img,item,remote,scope,value=>{
   sizeImage(img,value.width,value.height,scope==='detail');img.src=value.url;
   if(wrap){if(item.kind==='x_post')wrap.style.aspectRatio=String(value.width/value.height);revealMedia(wrap);}
  },fallback);
  img.addEventListener('error',fallback,{once:true});return wrap||img;
 }
 return el('div',postText(item)||'Open the source to view this reference.','text-preview');
}
// Keep the first attachment as the grid cover; expanded albums retain source order.
function albumItems(item){return metadata(item).media||[];}
function albumPreview(item){
 const attachments=albumItems(item),gallery=el('section',null,'album-gallery'),track=el('div',null,'album-track');
 gallery.setAttribute('aria-label','Post media gallery');track.tabIndex=0;track.setAttribute('aria-label','Images and videos. Use left and right arrows to browse.');
 const ratio=m=>m.width>0&&m.height>0?m.width/m.height:1;gallery.style.setProperty('--first-ratio',ratio(attachments[0]));gallery.style.setProperty('--last-ratio',ratio(attachments.at(-1)));
 let current=0;const slides=[],frames=[];let navigation=[];
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const cancelNavigation=()=>{for(const a of navigation)a.cancel();navigation=[];};
 const counter=el('span',null,'sr-only');counter.setAttribute('role','status');counter.setAttribute('aria-live','polite');
 function update(){counter.textContent=`${current+1} / ${attachments.length}`;track.dataset.activeIndex=current;}
 function pose(){
  const center=track.scrollLeft+track.clientWidth/2,centers=slides.map(s=>s.offsetLeft+s.offsetWidth/2);
  current=centers.reduce((best,x,i)=>Math.abs(x-center)<Math.abs(centers[best]-center)?i:best,0);
  frames.forEach((frame,i)=>{
   const next=center<centers[i]?centers[i-1]:centers[i+1],distance=Math.abs((next??(centers[i]+slides[i].offsetWidth))-centers[i]);
   const scale=1-.25*Math.min(1,Math.abs(center-centers[i])/Math.max(1,distance));
   frame.style.transform=`scale(${scale})`;frame.dataset.scale=scale;
   frame.classList.toggle('album-neighbor',i!==current);
  });update();
 }
 function go(index,animated=false){
  // Opening moves the parent slides. Sample the frames before settling that motion.
  const before=animated&&!reduced.matches?frames.map((frame,i)=>({
   rect:frame.getBoundingClientRect(),
   opacity:Number(getComputedStyle(frame).opacity)*Number(getComputedStyle(slides[i]).opacity)
  })):null;
  if(!detailMotion.beforeNavigate())return;
  index=Math.max(0,Math.min(slides.length-1,index));
  cancelNavigation();
  const target=slides[index];track.scrollTo({left:target.offsetLeft-(track.clientWidth-target.offsetWidth)/2,behavior:'instant'});pose();
  if(!before)return;
  // Scroll establishes the destination once; compositor transforms carry the visible journey.
  const destinations=frames.map(frame=>frame.getBoundingClientRect());
  navigation=frames.map((frame,i)=>{
   const after=destinations[i],{rect:old,opacity}=before[i],scale=Number(frame.dataset.scale);
   const x=old.x+old.width/2-after.x-after.width/2,y=old.y+old.height/2-after.y-after.height/2;
   return frame.animate([
    {transform:`translate(${x}px, ${y}px) scale(${scale*old.width/after.width})`,opacity},
    {transform:`scale(${scale})`,opacity:1}
   ],{duration:300,easing:'cubic-bezier(.22,1,.36,1)',fill:'both'});
  });
  const run=navigation;Promise.allSettled(run.map(a=>a.finished)).then(()=>{if(navigation===run)cancelNavigation();});
 }
 for(const [index,media] of attachments.entries()){
  const slide=el('div',null,'album-slide');slide.style.setProperty('--media-ratio',ratio(media));slide.setAttribute('role','group');slide.setAttribute('aria-label',`Media ${index+1} of ${attachments.length}`);
  const frame=el('div',null,'album-frame');frame.style.transform=`scale(${index===0?1:.75})`;frame.dataset.scale=index===0?1:.75;frame.classList.toggle('album-neighbor',index!==0);
  frame.addEventListener('click',e=>{if(e.target.closest(detailMedia)&&index!==current)go(index,true);});
  if(media.motion)frame.append(motionPreview(item,media.motion,'detail',media.poster,index>0));
  else if(media.poster){
   const img=el('img',null,'media media-image');img.alt=media.alt||`Image ${index+1} of ${attachments.length} — ${shortTitle(item)}`;img.loading='eager';
   sizeImage(img,media.width,media.height,index===0);
   img.src=media.poster;
   if(index===0){
    frame.append(img);
    img.addEventListener('error',()=>img.replaceWith(el('p','Image unavailable. Open the original post.','text-preview')),{once:true});
   }else{
    const preview=el('div',null,'image-preview album-image-preview');
    if(media.width>0)preview.style.setProperty('--preview-width',`${media.width}px`);
    preview.append(img);frame.append(preview);
    if(!(img.complete&&img.naturalWidth)){
     preview.classList.add('media-loading');preview.append(skeletonBox());
     let disposed=false;
     img.decode().then(()=>{if(!disposed)revealMedia(preview);},()=>{
      if(disposed)return;
      img.replaceWith(el('p','Image unavailable. Open the original post.','preview-fallback'));revealMedia(preview);
     });
     detailCleanups.push(()=>{disposed=true;settleLoadingReveal(preview);});
    }
   }
  }
  else frame.append(el('p','Media unavailable. Open the original post.','text-preview'));
  frames.push(frame);slide.append(frame);slides.push(slide);track.append(slide);
 }
 let wheelTravel=0,wheelDirection=0,wheelLatched=false,wheelTimer;
 const resetWheel=()=>{clearTimeout(wheelTimer);wheelTravel=0;wheelDirection=0;wheelLatched=false;};
 track.addEventListener('wheel',e=>{
  if(e.ctrlKey)return;
  e.preventDefault();
  const unit=e.deltaMode===1?16:e.deltaMode===2?track.clientWidth:1;
  const delta=(Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY)*unit;
  if(!delta)return;
  const direction=Math.sign(delta);
  if(direction!==wheelDirection){wheelTravel=0;wheelLatched=false;wheelDirection=direction;}
  clearTimeout(wheelTimer);wheelTimer=setTimeout(resetWheel,160);
  if(wheelLatched)return;
  wheelTravel+=delta;
  if(Math.abs(wheelTravel)<24)return;
  // One destination per gesture, including its momentum tail. A reversal can retarget immediately.
  wheelLatched=true;
  const next=current+direction;
  if(next>=0&&next<slides.length)go(next,true);
 },{passive:false});
 track.addEventListener('scroll',pose,{passive:true});
 track.addEventListener('album-freeze',cancelNavigation);
 let size='';const resize=new ResizeObserver(()=>{const next=`${track.clientWidth}:${track.clientHeight}`;if(size&&size!==next)go(current);size=next;});resize.observe(track);
 reduced.addEventListener('change',cancelNavigation);
 detailCleanups.push(()=>{resize.disconnect();cancelNavigation();resetWheel();reduced.removeEventListener('change',cancelNavigation);});
 const onKey=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();go(current+(e.key==='ArrowRight'?1:-1));}};
 dialog.addEventListener('keydown',onKey);detailCleanups.push(()=>dialog.removeEventListener('keydown',onKey));
 gallery.append(track,counter);update();return gallery;
}
function measureMasonry(surfaces){
 // Read all sizes before writing spans; finish packing in this task, before paint.
 const sizes=surfaces.filter(surface=>!surface.closest('[hidden]')&&surface.parentElement?.parentElement?.classList.contains('masonry')).map(surface=>[surface.parentElement,Math.ceil(surface.getBoundingClientRect().height+12)]);
 for(const [card,span] of sizes)if(span>12)card.style.gridRowEnd=`span ${span}`;
}
const resizeObserver=new ResizeObserver(entries=>measureMasonry(entries.map(({target})=>target)));
const gridCache=createGridCache($('#captures'),item=>JSON.stringify([item.kind,item.url,item.title,item.description,item.author_observed,item.has_preview,item.has_preview&&!state.x_images?.[item.post_id]?item.updated_at:null,state.motion?.[item.post_id],state.x_images?.[item.post_id],metadata(item)]),createCard);
let emptyGrid=null;
let writeVersion=0;
function refreshAfterWrite(){writeVersion++;(refreshing||Promise.resolve()).catch(()=>{}).finally(()=>refresh().catch(loadError));}
async function categoryRequest(path,body){const r=await api(path,'POST',body);const data=await r.json();if(r.ok===false)throw Error(data.error||'Could not update categories.');return data;}
function setWebsiteCategory(id,category){const item=state?.captures.find(i=>i.id===id);if(!item)return;if(category)item.website_category=category;else delete item.website_category;renderGrid();}
async function assignCategory(id,category){
 const item=state?.captures.find(i=>i.id===id),previous=item?.website_category||null;
 setWebsiteCategory(id,category);
 try{await categoryRequest('/api/categories/assign',{id,category});}
 catch(e){setWebsiteCategory(id,previous);throw e;}
 refreshAfterWrite();
}
async function createCategory(name,assignTo){
 const {list,category}=await categoryRequest('/api/categories/create',{name});
 if(state){state.website_categories=list;}
 if(assignTo)await assignCategory(assignTo,category.id);else{renderGrid();refreshAfterWrite();}
 return category;
}
const cardMenu=createCardMenu({
 getState:()=>state,
 onAssign:assignCategory,
 onCreate:createCategory,
 onTrash:async id=>{await api('/api/trash','POST',{id});if(state){state.captures=state.captures.filter(i=>i.id!==id);renderGrid();}refreshAfterWrite();},
 onError:error
});
function newCategoryPill(filters){
 const pill=btn('',()=>{
  const form=el('form',null,'folder-pill-form'),input=el('input',null,'folder-pill-input');
  input.type='text';input.placeholder='Category name';input.maxLength=40;input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label','New category name');
  form.append(input);pill.replaceWith(form);input.focus();
  let done=false;const cancel=()=>{if(done)return;done=true;form.replaceWith(pill);pill.focus({preventScroll:true});};
  form.addEventListener('submit',async e=>{e.preventDefault();const name=input.value.trim();if(!name){cancel();return;}done=true;input.disabled=true;
   try{const category=await createCategory(name);folderOptionSignature='';selectedCategories=[category.id];renderGrid();filters.querySelector(`[data-folder="${category.id}"]`)?.focus({preventScroll:true});}
   catch(err){done=false;input.disabled=false;input.focus();error(err);}});
  input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}});
  input.addEventListener('blur',()=>{if(!input.value.trim())cancel();});
 },'header-button folder-pill new-category-pill');
 pill.setAttribute('aria-label','New category');pill.title='New category';
 const plus=el('span',null,'new-category-icon');plus.setAttribute('aria-hidden','true');pill.append(plus);
 return pill;
}
function renderCategories(){
 const filters=$('#folder-filters');
 if(!state||$('#collection-slot').dataset.loading==='true'){showFolderLoading();return;}
 const revealFolders=clearFolderLoading();if(revealFolders)folderOptionSignature='';
 const list=categoryOptions(state.website_categories);
 selectedCategories=validCategorySelection(selectedCategories,list);
 filters.setAttribute('aria-label','Filter websites by category');$('#folder-help').textContent='Select one or more categories. Shows websites in any selected category. All clears the selection.';
 const signature=JSON.stringify(['website',list]);
 if(signature!==folderOptionSignature){
  const focused=document.activeElement?.dataset.folder;
  folderOptionSignature=signature;filters.replaceChildren();
  const options=[{id:'all',name:'All'},...list,...(list.length?[{id:'unfiled',name:'Unfiled'}]:[])];
  for(const {id,name} of options){
   const pill=btn('',e=>{const next=toggleFolder(selectedCategories,id);if(JSON.stringify(next)===JSON.stringify(selectedCategories))return;filters.dataset.motion=e.detail>0?'animated':'instant';selectedCategories=next;renderFolders();return navigationMotion.update({animate:e.detail>0});},'header-button folder-pill');
   pill.append(el('span',name,'pill-label'));pill.setAttribute('aria-label',name);
   pill.dataset.folder=id;pill.title=name;filters.append(pill);
  }
  filters.append(newCategoryPill(filters));
  if(focused){const next=[...filters.children].find(pill=>pill.dataset.folder===focused)||filters.firstElementChild;next?.focus();}
 }
 for(const pill of filters.querySelectorAll('[data-folder]'))pill.setAttribute('aria-pressed',String(pill.dataset.folder==='all'?!selectedCategories.length:selectedCategories.includes(pill.dataset.folder)));
 revealFolders?.();
 $('#folder-status').textContent='';$('#folder-status').title='';
}
function renderFolders(){
 const bar=$('#folder-bar'),filters=$('#folder-filters');
 bar.hidden=!window.libraryAPI?.cloud||!['x_post','website'].includes(section);
 if(bar.hidden)return;
 if(section==='website'){renderCategories();return;}
 filters.setAttribute('aria-label','Filter X bookmarks by folder');$('#folder-help').textContent='Select one or more folders. Shows bookmarks in any selected folder. All clears the selection.';
 if(!statusSnapshot||$('#collection-slot').dataset.loading==='true'){showFolderLoading();return;}
 const revealFolders=clearFolderLoading();if(revealFolders)folderOptionSignature='';
 const snapshot=state?.bookmarks?.folder_snapshot||statusSnapshot?.bookmarks?.folder_snapshot,folders=folderOptions(snapshot);
 selectedFolders=validFolderSelection(selectedFolders,snapshot);
 const signature=JSON.stringify(['x_post',folders.map(f=>[f.id,f.name]),!!snapshot?.synced_at]);
 if(signature!==folderOptionSignature){
  const focused=document.activeElement?.dataset.folder;
  folderOptionSignature=signature;filters.replaceChildren();
  const options=[{id:'all',name:'All'},...folders,...(snapshot?.synced_at?[{id:'unfiled',name:'Unfiled'}]:[])];
  for(const {id,name} of options){
   const pill=btn('',e=>{const next=toggleFolder(selectedFolders,id);if(JSON.stringify(next)===JSON.stringify(selectedFolders))return;filters.dataset.motion=e.detail>0?'animated':'instant';selectedFolders=next;renderFolders();return navigationMotion.update({animate:e.detail>0});},'header-button folder-pill');
   pill.append(el('span',name,'pill-label'));pill.setAttribute('aria-label',name);
   pill.dataset.folder=id;pill.title=name;filters.append(pill);
  }
  if(focused){const next=[...filters.children].find(pill=>pill.dataset.folder===focused)||filters.firstElementChild;next?.focus();}
 }
 for(const pill of filters.children)pill.setAttribute('aria-pressed',String(pill.dataset.folder==='all'?!selectedFolders.length:selectedFolders.includes(pill.dataset.folder)));
 revealFolders?.();
 const note=$('#folder-status');
 const bookmarks=state?.bookmarks||statusSnapshot?.bookmarks,cloudError=state?.cloud_error||statusSnapshot?.cloud_error;
 const allowancePaused=[bookmarks?.message,bookmarks?.folder_error].includes('Spending allowance reached');
 note.textContent=window.libraryAPI?.cloud?syncNotice(bookmarks,cloudError):cloudError?'Folder status unavailable':allowancePaused?'X sync paused — spending limit reached':bookmarks?.folder_error?'Folder sync needs attention':!snapshot?.synced_at?'Folders haven’t synced yet':folders.length?'':'Create folders on X to organize your bookmarks.';
 note.title=window.libraryAPI?.cloud?(bookmarks?.message||cloudError||'Automatic X checks')+' · Manage connections at #manage.':allowancePaused?'New bookmarks and folder updates are paused by the app’s safety allowance. This estimate is not your actual X bill. See connections at #manage.':bookmarks?.folder_error||'Folder names and assignments come from X. Existing old-bookmark exclusions still apply.';
}
const searchControl=$('#search-control'),searchForm=$('#library-search'),searchInput=$('#search-input'),clearSearchButton=$('#clear-search'),searchResults=$('#search-results');
let searchOpen=false;
function setSearchOpen(open,{animate=false,restoreFocus=false}={}){
 searchOpen=open;
 searchControl.dataset.motion=animate?'animated':'instant';
 searchControl.dataset.open=String(open);
 searchForm.inert=!open;searchForm.setAttribute('aria-hidden',String(!open));
 window.dispatchEvent(new CustomEvent('library-search-toggle',{detail:{open}}));
 if(open){searchInput.focus({preventScroll:true});searchInput.select();}
 else if(restoreFocus)requestAnimationFrame(()=>{if(!searchOpen)$('#search-trigger button')?.focus({preventScroll:true});});
}
function openSearch(options){setSearchOpen(true,options);}
function updateSearch(){query=searchInput.value.trim();clearSearchButton.setAttribute('aria-label',searchInput.value?'Clear search':'Close search');renderGrid();}
function clearSearch(){searchInput.value='';updateSearch();searchInput.focus();}
searchForm.addEventListener('submit',e=>e.preventDefault());
searchInput.addEventListener('input',e=>{if(!e.isComposing)updateSearch();});
searchInput.addEventListener('compositionend',updateSearch);
clearSearchButton.addEventListener('click',e=>{if(searchInput.value)clearSearch();else setSearchOpen(false,{animate:e.detail>0,restoreFocus:true});});
searchForm.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing){e.preventDefault();if(searchInput.value)clearSearch();else setSearchOpen(false,{restoreFocus:true});}});
document.addEventListener('keydown',e=>{if(searchControl.hidden||searchControl.parentElement?.inert||!searchShortcut(e,{modalOpen:dialog.open}))return;e.preventDefault();openSearch({animate:false});});
document.addEventListener('pointerdown',e=>{if(searchOpen&&!searchInput.value&&!searchControl.contains(e.target))setSearchOpen(false,{animate:e.pointerType!=='touch'});});
searchForm.addEventListener('focusout',event=>{
 if(searchControl.contains(event.relatedTarget))return;
 requestAnimationFrame(()=>{if(searchOpen&&!searchInput.value&&!searchControl.contains(document.activeElement))setSearchOpen(false);});
});
searchForm.addEventListener('pointerdown',e=>{if(e.target===searchForm)searchInput.focus({preventScroll:true});});
function filteredItems(){return state.captures.filter(i=>!i.fixture&&i.kind===section&&(section!=='x_post'||inFolder(i,selectedFolders,state.bookmarks?.folder_snapshot))&&(section!=='website'||inCategory(i,selectedCategories,state.website_categories))&&matchesReference(i,metadata(i),query));}
let renderedSelection='';
function renderGrid(){
 const grid=$('#captures');searchControl.hidden=false;renderFolders();
 const selection=JSON.stringify([section,query,selectedFolders,selectedCategories]);
 const changedSelection=!!renderedSelection&&selection!==renderedSelection;
 if(changedSelection)settleLoadingReveal(grid);renderedSelection=selection;
 if(!state){showLoadingGrid(grid,section);$('#loading-status').textContent='Loading your library';return;}
 const items=filteredItems();
 const revealGrid=!items.length&&state._loading?()=>{}:clearLoadingGrid(grid,{reveal:!changedSelection});
 grid.setAttribute('aria-busy',String(!!state._loading));
 $('#loading-status').textContent=state._loading?'Loading the rest of your library':'';
 searchControl.hidden=false;
 searchResults.hidden=!query;
 const resultLabel=`${items.length} ${section==='x_post'?(items.length===1?'bookmark':'bookmarks'):(items.length===1?'website':'websites')}${section==='x_post'&&selectedFolders.length?' in selected folders':section==='website'&&selectedCategories.length?' in selected categories':''}${state._loading?' · Still searching the rest of your library…':state._incomplete?' · Library partially loaded':''}`;
 if(searchResults.textContent!==resultLabel)searchResults.textContent=resultLabel;
 emptyGrid?.remove();emptyGrid=null;grid.className=section==='x_post'?'masonry':'web-grid';
 gridCache.reconcile(state.captures.filter(item=>!item.fixture),items);
 measureMasonry([...grid.querySelectorAll('.card:not([hidden]) .card-surface')]);
 // Hidden clips pause with their source and playback position intact. Retained clips never unload.
 for(const player of players)player.sync();
 syncPreviews();
 if(!items.length&&state._loading){showLoadingGrid(grid,section);return;}
 if(!items.length&&!state._incomplete){grid.className='web-grid';const empty=el('div',null,'empty');empty.append(el('h2',query?'No matching references':selectedFolders.length>0&&section==='x_post'?'No bookmarks in the selected folders':selectedCategories.length>0&&section==='website'?'No websites in the selected categories':'Your collection starts here'),el('p',query?(section==='x_post'&&selectedFolders.length?'Try another name or keyword, or select All folders.':'Try another name, handle or keyword.'):selectedFolders.length>0&&section==='x_post'?'Folder assignments update from X. Only bookmarks already included in your library appear here.':section==='website'&&selectedCategories.length?'Choose a category from a website’s ⋯ menu or when you save it.':section==='x_post'?(window.libraryAPI?.cloud?'Import your local collection to bring your saved references here.':'New bookmarks on X will appear after the next sync.'):'Save a website with the browser extension.'));if(query)empty.append(btn('Clear search',clearSearch,'text-action search-reset'));grid.append(empty);emptyGrid=empty;}
 revealGrid([...grid.querySelectorAll(':scope > article:not([hidden]), :scope > .empty')]);
}
function createCard(item){const cleanupStart=gridCleanups.length;const card=el('article',null,item.kind==='x_post'?'card':'website-card');card.dataset.id=item.id;if(item.kind==='x_post'){const surface=el('div',null,'card-surface');surface.append(mediaPreview(item,'grid'));const open=btn('',e=>openDetail(item.id,open,e.detail>0),'open-card');open.setAttribute('aria-label',`Open reference: ${shortTitle(item)}`);surface.append(open);const count=albumItems(item).length;if(count>1){const badge=el('span',String(count),'album-count');badge.setAttribute('aria-label',`${count} media items`);surface.append(badge);}card.append(surface);resizeObserver.observe(surface);}else{const image=el('a',null,'website-image');image.href=item.url;image.target='_blank';image.rel='noopener noreferrer';image.setAttribute('aria-label',`Visit ${item.title}`);image.append(mediaPreview(item,'grid'));const title=el('h2'),titleLink=el('a',null,'website-title-link'),titleText=el('span',item.title,'website-title-text'),chevron=el('span',null,'website-chevron');chevron.setAttribute('aria-hidden','true');titleLink.href=item.url;titleLink.target='_blank';titleLink.rel='noopener noreferrer';titleLink.title=item.title;titleLink.append(titleText,chevron);title.append(titleLink);const meta=el('div',null,'website-meta');meta.append(title);if(window.libraryAPI?.cloud)meta.append(cardMenu.button(item));card.append(image,meta);}const cleanups=gridCleanups.splice(cleanupStart);return {node:card,dispose(){resizeObserver.unobserve(card.querySelector('.card-surface')||card);for(const cleanup of cleanups)cleanup();}};}
function syncSummary(){if(window.libraryAPI?.cloud){const b=state?.bookmarks;$('#sync-status').textContent=syncNotice(b,state?.cloud_error);$('#sync-status').title=b?.message||'';return;}const c=state?.cloud_sync;const cloudLabel=document.querySelector('#cloud-status');if(cloudLabel)cloudLabel.textContent=c?.needs_sign_in?'Cloud · Sign in again':c?.enabled?(c.pending?`Cloud · ${c.pending} waiting`:'Cloud · Saved'):'Cloud · Connect or resume';const b=state?.bookmarks;if(!b){$('#sync-status').textContent='Saved locally';return;}$('#sync-status').textContent=b.enabled?'X sync on · Checks every 15 minutes':b.phase==='ready'?'X sync paused · Manage in Capture Lab':'Connect X in Capture Lab';$('#sync-status').title=b.message||'';}
let refreshing=null,statusRequest=null,statusSnapshot=null,lastStatusAt=0;
function stateSignature(value){return JSON.stringify([value.website_categories||null,value.captures.map(i=>[i.id,i.updated_at,i.website_category||null]),value.motion,value.x_images,value.x_metadata,value._loading,value._incomplete]);}
function applyState(next){
 if(next.website_categories===undefined&&state?.website_categories)next.website_categories=state.website_categories;
 if(statusSnapshot)Object.assign(next,statusSnapshot);
 if(dialog.open){pendingRefresh=true;return;}
 const changed=!state||stateSignature(next)!==stateSignature(state);state=next;
 syncSummary();if(changed)renderGrid();
}
async function refreshStatus(force=false){
 if(!window.libraryAPI?.cloud||statusRequest||!force&&Date.now()-lastStatusAt<60000)return;
 statusRequest=(async()=>{
  try{statusSnapshot={bookmarks:await(await api('/api/status')).json(),cloud_error:null};lastStatusAt=Date.now();}
  catch(e){statusSnapshot={bookmarks:statusSnapshot?.bookmarks||state?.bookmarks||null,cloud_error:e.message};}
  if(state){Object.assign(state,statusSnapshot);syncSummary();if(!dialog.open)renderGrid();}else renderFolders();
 })().finally(()=>{statusRequest=null;});return statusRequest;
}
function loadError(e){
 if(state?._loading){state._loading=false;state._incomplete=true;renderGrid();}
 else if(!state){clearLoadingGrid($('#captures'));$('#loading-status').textContent='';}
 const message=el('span',state?'Could not finish refreshing your library. Your loaded cards are still here.':'Could not load your library.');
 const retry=btn('Try again',()=>refresh().catch(loadError),'loading-retry');$('#status').replaceChildren(message,retry);
}
function refresh(){
 if(refreshing)return refreshing;
 refreshing=(async()=>{
  $('#status').replaceChildren();
  if(!state)renderGrid();
  const onProgress=!state||state._incomplete?applyState:undefined;
  const started=writeVersion;
  const next=window.libraryAPI?.loadState?await window.libraryAPI.loadState({onProgress}):await(await api('/api/state')).json();
  // A read that began before a category or Trash change would undo it on screen.
  if(started!==writeVersion)return;
  applyState(next);$('#status').replaceChildren();
 })().finally(()=>{refreshing=null;});return refreshing;
}
function renderDetail(){
 detailMotion.settle();for(const c of detailCleanups.splice(0))c();
 const item=state.captures.find(i=>i.id===activeId);if(!item){dialog.close();return;}
 dialog.setAttribute('aria-label',`Bookmark: ${shortTitle(item)}`);
 const source=sourceLink(item,'source-link','View on X');source.replaceChildren(document.createTextNode('View on'),icon('twitter'));$('#detail-footer').replaceChildren(source);
 const media=el('div',null,'detail-media'),album=albumItems(item).length>1;
 $('#detail-stage').classList.toggle('has-album',album);media.append(album?albumPreview(item):mediaPreview(item,'detail'));$('#detail-stage').replaceChildren(media);
}
let closingDetail=null,detailPointer=null;
function closeDetail(animate=true){detailPointer=null;if(!dialog.open)return Promise.resolve();if(closingDetail){if(!animate)detailMotion.settle();return closingDetail;}closingDetail=detailMotion.close(animate).finally(()=>{closingDetail=null;});return closingDetail;}
dialog.addEventListener('cancel',e=>{e.preventDefault();const menu=dialog.querySelector('.utility-menu[open]');if(menu){menu.open=false;menu.querySelector('summary').focus();return;}if(menuEscapeHandled)return;closeDetail();});
function openDetail(id,trigger,animate=true){
 if(dialog.open)return;
 activeId=id;returnFocus=trigger;
 const source=trigger.closest('.card-surface'),from=source?.getBoundingClientRect();
 document.body.classList.add('detail-open');dialog.showModal();renderDetail();markDetailSource(id);
 for(const p of players)p.sync();detailMotion.open(from,animate);$('#close-detail').focus({preventScroll:true});
}
$('#close-detail').addEventListener('click',e=>closeDetail(e.detail>0));
const detailMedia='.media-image,.motion-video,.text-preview,.album-image-preview,.album-video-preview';
const detailInteractive=`button,a,input,select,textarea,summary,${detailMedia}`;
dialog.addEventListener('pointerdown',e=>{
 detailPointer={id:e.pointerId,x:e.clientX,y:e.clientY,background:!e.target.closest(detailInteractive),
  canSwipe:e.pointerType!=='mouse'&&!!e.target.closest('.album-track'),moved:false,cancelled:false};
},true);
const trackDetailPointer=e=>{
 const gesture=detailPointer;
 if(gesture?.id!==e.pointerId||gesture.moved||Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<=6)return;
 gesture.moved=true;
 // Keep the opening in flight for a tap. A swipe needs the track's scroll overflow back.
 if(gesture.canSwipe&&e.type==='pointermove')detailMotion.beforeNavigate();
};
window.addEventListener('pointermove',trackDetailPointer,true);
window.addEventListener('pointerup',trackDetailPointer,true);
window.addEventListener('pointercancel',e=>{if(detailPointer?.id===e.pointerId)detailPointer.cancelled=true;},true);
dialog.addEventListener('click',e=>{
 // Capture also clears gestures whose media/control click stops propagation later.
 const gesture=e.detail>0?detailPointer:null;detailPointer=null;
 if(e.target.closest(detailInteractive)||gesture&&(!gesture.background||gesture.moved||gesture.cancelled))return;
 closeDetail(e.detail>0);
},true);

dialog.addEventListener('close',()=>{detailPointer=null;detailMotion.settle();for(const c of detailCleanups.splice(0))c();$('#detail-stage').replaceChildren();detailSource?.classList.remove('detail-source');detailSource=null;document.body.classList.remove('detail-open');activeId=null;closingDetail=null;for(const p of players)p.sync();returnFocus?.focus({preventScroll:true});if(pendingRefresh){pendingRefresh=false;const id=returnFocus?.closest('[data-id]')?.dataset.id;refresh().then(()=>{document.querySelector(`[data-id="${id}"] .open-card`)?.focus({preventScroll:true});}).catch(error);}});
beginHeaderLoading({folders:!!window.libraryAPI?.cloud});
mountCollectionMenu($('#collection-menu'),{onReady:async()=>{await revealHeaderControls();renderFolders();},value:section,themeContainer:$('#theme-control'),searchContainer:$('#search-trigger'),onSearchOpen:openSearch,onValueChange:(value,options)=>collectionScroll.change(value,()=>{section=value;navigationMotion.update(options).catch(error);})});
if(!window.libraryAPI?.cloud){const link=el('a','Cloud saves');link.id='cloud-status';link.href='/cloud';document.querySelector('.account-panel').append(link);}
if(!window.libraryAPI?.cloud){const management=$('#library-management');const showManagement=()=>{management.hidden=location.hash!=='#manage';};addEventListener('hashchange',showManagement);showManagement();}
window.addEventListener('library-refresh',()=>{refresh().catch(loadError);refreshStatus(true);});
window.addEventListener('resize',()=>measureLoadingGrid($('#captures')));
refresh().catch(loadError);refreshStatus();
// Local reads only; browsing and searching never request paid X data.
setInterval(()=>{if(document.hidden||!state)return;refresh().catch(loadError);refreshStatus();},15000);
