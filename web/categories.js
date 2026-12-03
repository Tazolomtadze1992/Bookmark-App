// Website categories belong to the owner, unlike X folders, which mirror X.
// The list lives in the account's user metadata; each website stores one id.
export const CATEGORY_LIMIT=40;
export const NAME_LIMIT=40;

export function cleanName(value){
  return typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,NAME_LIMIT):'';
}

export function categoryOptions(list){
  if(!Array.isArray(list))return [];
  const seen=new Set();
  return list.filter(c=>c&&typeof c.id==='string'&&/^[a-z0-9]{8,32}$/.test(c.id)&&cleanName(c.name)&&!seen.has(c.id)&&seen.add(c.id))
    .map(c=>({id:c.id,name:cleanName(c.name)})).slice(0,CATEGORY_LIMIT);
}

export function newCategoryId(){
  const bytes=crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map(b=>b.toString(36).padStart(2,'0')).join('').slice(0,12);
}

// Adds a category, or returns the existing one with the same name (case-insensitive).
export function addCategory(list,name){
  const clean=cleanName(name);
  if(!clean)throw Error('Type a category name.');
  const options=categoryOptions(list);
  const existing=options.find(c=>c.name.toLocaleLowerCase()===clean.toLocaleLowerCase());
  if(existing)return {list:options,category:existing};
  if(options.length>=CATEGORY_LIMIT)throw Error(`You can have up to ${CATEGORY_LIMIT} categories.`);
  const category={id:newCategoryId(),name:clean};
  return {list:[...options,category],category};
}

export function renameCategory(list,id,name){
  const clean=cleanName(name);
  if(!clean)throw Error('Type a category name.');
  const options=categoryOptions(list);
  if(options.some(c=>c.id!==id&&c.name.toLocaleLowerCase()===clean.toLocaleLowerCase()))throw Error('A category with that name already exists.');
  return options.map(c=>c.id===id?{...c,name:clean}:c);
}

export function removeCategory(list,id){
  return categoryOptions(list).filter(c=>c.id!==id);
}

// A website whose stored id no longer exists counts as Unfiled.
export function categoryOf(item,list){
  const id=item?.website_category;
  return categoryOptions(list).some(c=>c.id===id)?id:null;
}

// Empty selection means All. Several selected categories combine (OR), like X folders.
export function inCategory(item,selection,list){
  if(!Array.isArray(selection)||!selection.length)return true;
  const id=categoryOf(item,list);
  return selection.some(value=>value==='unfiled'?!id:value===id);
}

export function validCategorySelection(selection,list){
  const available=new Set(categoryOptions(list).map(c=>c.id));
  if(available.size)available.add('unfiled');
  return [...new Set(selection)].filter(id=>available.has(id));
}
