import {categoryOptions,addCategory,renameCategory,removeCategory} from '../web/categories.js';

// Owner-only reads and writes through the signed-in Supabase session (RLS).
// Category names live in user metadata; each website keeps its category id in
// library_references.metadata.website_category, which captures never overwrite.
export function createCategoryStore(db){
  async function read(){
    const {data,error}=await db.auth.getUser();
    if(error||!data?.user)throw Error('Sign in again to continue.');
    return categoryOptions(data.user.user_metadata?.website_categories);
  }
  async function save(list){
    const {error}=await db.auth.updateUser({data:{website_categories:categoryOptions(list)}});
    if(error)throw Error(error.message||'Could not save categories.');
    return categoryOptions(list);
  }
  async function readMetadata(id){
    const {data,error}=await db.from('library_references').select('metadata,record').eq('id',id).is('deleted_at',null).maybeSingle();
    if(error)throw Error(error.message||'Could not read the website.');
    return data;
  }
  async function writeMetadata(id,metadata){
    const {error}=await db.from('library_references').update({metadata}).eq('id',id);
    if(error)throw Error(error.message||'Could not update the website.');
  }
  return {
    read,
    async create(name){
      const current=await read();
      const {list,category}=addCategory(current,name);
      if(list.length!==current.length)await save(list);
      return {list,category};
    },
    async rename(id,name){return save(renameCategory(await read(),id,name));},
    async remove(id){
      const list=await save(removeCategory(await read(),id));
      const {data,error}=await db.from('library_references').select('id,metadata').eq('metadata->>website_category',id);
      if(error)throw Error(error.message||'Category removed, but some websites still need refreshing.');
      for(const row of data||[]){const metadata={...(row.metadata||{})};delete metadata.website_category;await writeMetadata(row.id,metadata);}
      return list;
    },
    // categoryId null moves the website to Unfiled.
    async assign(id,categoryId){
      if(!/^[a-f0-9]{32}$/.test(id||''))throw Error('Unknown website.');
      const row=await readMetadata(id);
      if(!row)return {found:false};
      if(row.record?.kind!=='website')throw Error('Categories apply to websites. X posts use their X folders.');
      const metadata={...(row.metadata||{})};
      if(categoryId)metadata.website_category=categoryId;else delete metadata.website_category;
      await writeMetadata(id,metadata);
      return {found:true};
    }
  };
}
