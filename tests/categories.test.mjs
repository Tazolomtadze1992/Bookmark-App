import test from 'node:test';
import assert from 'node:assert/strict';
import {categoryOptions,addCategory,renameCategory,removeCategory,categoryOf,inCategory,validCategorySelection,cleanName} from '../web/categories.js';
import {stateFromRows} from '../cloud/library-state.js';

const list=[{id:'aaaaaaaaaaaa',name:'Portfolios'},{id:'bbbbbbbbbbbb',name:'Marketing'}];
const site=(category)=>({kind:'website',website_category:category});

test('category list ignores malformed, duplicate and blank entries',()=>{
  assert.deepEqual(categoryOptions([...list,{id:'aaaaaaaaaaaa',name:'Dup'},{id:'x',name:'Short id'},{id:'cccccccccccc',name:'   '},null]),list);
  assert.deepEqual(categoryOptions('nope'),[]);
});
test('names are trimmed, collapsed and capped',()=>{
  assert.equal(cleanName('  Marketing   sites '),'Marketing sites');
  assert.equal(cleanName('x'.repeat(60)).length,40);
});
test('adding reuses an existing name regardless of case',()=>{
  const same=addCategory(list,'  marketing ');
  assert.equal(same.category.id,'bbbbbbbbbbbb');assert.equal(same.list.length,2);
  const fresh=addCategory(list,'Reading');
  assert.equal(fresh.list.length,3);assert.match(fresh.category.id,/^[a-z0-9]{8,32}$/);assert.equal(fresh.category.name,'Reading');
  assert.throws(()=>addCategory(list,'   '),/name/);
});
test('rename refuses a clash and delete removes only that category',()=>{
  assert.throws(()=>renameCategory(list,'aaaaaaaaaaaa','MARKETING'),/exists/);
  assert.equal(renameCategory(list,'aaaaaaaaaaaa','Folios')[0].name,'Folios');
  assert.deepEqual(removeCategory(list,'aaaaaaaaaaaa').map(c=>c.id),['bbbbbbbbbbbb']);
});
test('websites with deleted or missing categories count as Unfiled',()=>{
  assert.equal(categoryOf(site('bbbbbbbbbbbb'),list),'bbbbbbbbbbbb');
  assert.equal(categoryOf(site('gone12345678'),list),null);
  assert.equal(categoryOf(site(undefined),list),null);
});
test('filtering: empty is All, several categories combine, Unfiled works',()=>{
  assert.ok(inCategory(site(null),[],list));
  assert.ok(inCategory(site('aaaaaaaaaaaa'),['aaaaaaaaaaaa','bbbbbbbbbbbb'],list));
  assert.ok(!inCategory(site('aaaaaaaaaaaa'),['bbbbbbbbbbbb'],list));
  assert.ok(inCategory(site('gone12345678'),['unfiled'],list));
  assert.ok(!inCategory(site('aaaaaaaaaaaa'),['unfiled'],list));
});
test('selection drops categories that no longer exist',()=>{
  assert.deepEqual(validCategorySelection(['aaaaaaaaaaaa','gone12345678','unfiled','unfiled'],list),['aaaaaaaaaaaa','unfiled']);
  assert.deepEqual(validCategorySelection(['unfiled'],[]),[]);
});
test('library rows expose a website category but never on X posts',()=>{
  const id='a'.repeat(32),xid='b'.repeat(32);
  const state=stateFromRows([
    {id,record:{id,kind:'website',url:'https://example.com/'},metadata:{website_category:'aaaaaaaaaaaa'}},
    {id:xid,record:{id:xid,kind:'x_post',url:'https://x.com/i/status/1',post_id:'1'},metadata:{website_category:'aaaaaaaaaaaa'}}
  ]);
  assert.equal(state.captures[0].website_category,'aaaaaaaaaaaa');
  assert.equal(state.captures[1].website_category,undefined);
});
