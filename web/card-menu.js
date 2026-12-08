import {categoryOptions,categoryOf} from './categories.js';

// One shared popover menu for website cards: choose a category, create one,
// or move the website to Trash. Keyboard: arrows move, Enter chooses, Escape closes.
export function createCardMenu({getState,onAssign,onCreate,onTrash,onError}){
  const menu=document.createElement('div');
  menu.className='card-menu';menu.id='card-menu';menu.setAttribute('popover','auto');menu.setAttribute('role','menu');
  document.body.append(menu);
  let anchor=null,itemId=null,closedAnchor=null,closedAt=0;

  const items=()=>[...menu.querySelectorAll('[role^="menuitem"],input')];
  function focusAt(index){const list=items();if(list.length)list[(index+list.length)%list.length].focus();}
  function row(label,{role='menuitem',checked=null,cls='',action}){
    const b=document.createElement('button');b.type='button';b.className=`card-menu-item ${cls}`.trim();b.setAttribute('role',role);b.tabIndex=-1;
    if(checked!==null)b.setAttribute('aria-checked',String(checked));
    const text=document.createElement('span');text.className='card-menu-label';text.textContent=label;b.append(text);
    if(checked){const mark=document.createElement('span');mark.className='card-menu-check';mark.setAttribute('aria-hidden','true');b.append(mark);}
    b.addEventListener('click',e=>{e.stopPropagation();Promise.resolve(action()).catch(onError);});
    return b;
  }
  function close(){if(menu.matches(':popover-open'))menu.hidePopover();}
  function newCategoryField(){
    const form=document.createElement('form');form.className='card-menu-new';
    const input=document.createElement('input');input.type='text';input.placeholder='Category name';input.maxLength=40;input.setAttribute('aria-label','New category name');input.autocomplete='off';input.spellcheck=false;
    form.append(input);
    form.addEventListener('submit',async e=>{
      e.preventDefault();const name=input.value.trim();if(!name)return;input.disabled=true;
      try{const id=itemId;close();await onCreate(name,id);}catch(err){onError(err);}
    });
    input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();build();focusAt(-1);}});
    return {form,input};
  }
  function build(){
    menu.replaceChildren();
    const state=getState(),item=state?.captures.find(i=>i.id===itemId);if(!item)return;
    const list=categoryOptions(state.website_categories),current=categoryOf(item,list);
    const heading=document.createElement('p');heading.className='card-menu-heading';heading.textContent='Category';heading.setAttribute('aria-hidden','true');
    const group=document.createElement('div');group.setAttribute('role','group');group.setAttribute('aria-label','Category');
    for(const c of list)group.append(row(c.name,{role:'menuitemradio',checked:c.id===current,action:()=>{close();if(c.id!==current)return onAssign(item.id,c.id);}}));
    group.append(row('Unfiled',{role:'menuitemradio',checked:!current,action:()=>{close();if(current)return onAssign(item.id,null);}}));
    const add=row('New category…',{cls:'card-menu-add',action:()=>{const {form,input}=newCategoryField();add.replaceWith(form);input.focus();}});
    const divider=document.createElement('hr');divider.className='card-menu-divider';
    const trash=row('Move to Trash',{cls:'card-menu-danger',action:()=>{close();return onTrash(item.id);}});
    menu.append(heading,group,add,divider,trash);
  }
  function place(){
    if(!anchor?.isConnected){close();return;}
    // Layout size, not the on-screen box: the menu is scaled while it animates in.
    const r=anchor.getBoundingClientRect(),m={width:menu.offsetWidth,height:menu.offsetHeight},gap=6,edge=8;
    let left=Math.min(r.right-m.width,innerWidth-m.width-edge);left=Math.max(edge,left);
    let top=r.bottom+gap,side='bottom';if(top+m.height>innerHeight-edge&&r.top-gap-m.height>=edge){top=r.top-gap-m.height;side='top';}
    menu.dataset.side=side;
    menu.style.left=`${Math.round(left)}px`;menu.style.top=`${Math.round(top)}px`;
  }
  menu.addEventListener('keydown',e=>{
    if(e.target.tagName==='INPUT')return;
    const list=items(),index=list.indexOf(document.activeElement);
    if(e.key==='ArrowDown'){e.preventDefault();focusAt(index+1);}
    else if(e.key==='ArrowUp'){e.preventDefault();focusAt(index-1);}
    else if(e.key==='Home'){e.preventDefault();focusAt(0);}
    else if(e.key==='End'){e.preventDefault();focusAt(-1);}
    else if(e.key==='Tab'){e.preventDefault();close();}
  });
  menu.addEventListener('toggle',e=>{
    if(e.newState==='open'){place();return;}
    anchor?.setAttribute('aria-expanded','false');closedAnchor=anchor;closedAt=performance.now();
    if(menu.contains(document.activeElement))anchor?.focus({preventScroll:true});
  });
  // Phone keyboards resize the viewport height; only a width change closes the menu.
  let lastWidth=innerWidth;addEventListener('resize',()=>{if(innerWidth!==lastWidth){lastWidth=innerWidth;close();}else if(menu.matches(':popover-open'))place();});
  addEventListener('scroll',()=>{if(menu.matches(':popover-open'))place();},{passive:true});

  return {
    button(item){
      const b=document.createElement('button');b.type='button';b.className='card-menu-button';
      b.setAttribute('aria-label',`Options for ${item.title}`);b.setAttribute('aria-haspopup','menu');b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls','card-menu');b.title='Category and options';
      const dots=document.createElement('span');dots.className='card-menu-dots';dots.setAttribute('aria-hidden','true');b.append(dots);
      b.addEventListener('click',e=>{
        e.preventDefault();e.stopPropagation();
        // A click on the open menu's own button light-dismisses it first; keep it closed.
        if(menu.matches(':popover-open')&&anchor===b){close();return;}
        if(closedAnchor===b&&performance.now()-closedAt<300)return;
        anchor=b;itemId=item.id;build();menu.showPopover();place();b.setAttribute('aria-expanded','true');
        const checked=menu.querySelector('[aria-checked="true"]');(checked||items()[0])?.focus({preventScroll:true});
      });
      b.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();b.click();}});
      return b;
    },
    close
  };
}
