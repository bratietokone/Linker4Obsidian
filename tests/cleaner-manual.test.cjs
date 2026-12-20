'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const esbuild=require('esbuild');
class View {
  constructor(file,editor){this.file=file;this.editor=editor;this.mode='source'}
  getMode(){return this.mode}
}
const notices=[];
const load=Module._load;
const out=esbuild.buildSync({entryPoints:[path.join(__dirname,'../src/web-links/cleaner/manual.ts')],
  bundle:true,platform:'node',format:'cjs',write:false,external:['obsidian']});
Module._load=function(name,...args){
  if(name==='obsidian')return {MarkdownView:View,Notice:class{constructor(t){notices.push(t)}},getLanguage:()=> 'en'};
  return load.call(this,name,...args);
};
const mod=new Module('manual-cleaner',module);
try{mod._compile(out.outputFiles[0].text,'manual-cleaner.cjs')}finally{Module._load=load}
const {ManualCleanerController}=mod.exports;
const A='https://example.com/a?id=42&utm_source=x', B='https://example.com/a?id=42';
function fixture(text=A,cursor=3){
  notices.length=0;
  let content=text,selection={from:cursor,to:cursor},busy=false,lookup;
  let selectionCount=1,transactions=0;
  const file={path:'fixture.md',extension:'md'},commands={},events={};
  const settings={language:'en',cleaner:{enabled:true,disabledBuiltinIds:[],excludedDomains:[],customRules:[]}};
  const editor={getValue:()=>content,listSelections:()=>Array(selectionCount).fill(selection),
    getCursor:key=>({line:0,ch:selection[key]}),posToOffset:pos=>pos.ch,
    offsetToPos:offset=>({line:0,ch:offset}),
    transaction:({changes})=>{
      assert.equal(controller.isApplying,true);
      assert.equal(changes.length,1);const c=changes[0];
      transactions++;content=content.slice(0,c.from.ch)+c.text+content.slice(c.to.ch);
    }};
  const view=new View(file,editor),leaves=[{view}];lookup=file;
  const app={workspace:{getLeavesOfType:()=>leaves,on:(event,fn)=>{events[event]=fn;return event}},
    vault:{getAbstractFileByPath:()=>lookup}};
  const controller=new ManualCleanerController(app,()=>settings,()=>busy);
  controller.register({addCommand:c=>{commands[c.id]=c},registerEvent(){}});
  const invoke=(checking=false)=>commands['clean-web-link'].editorCheckCallback(checking,editor,view);
  const menu=()=>{
    const items=[];
    events['editor-menu']({addItem:fn=>{
      const item={setTitle(t){this.title=t;return this},setIcon(){return this},onClick(f){this.click=f;return this}};
      fn(item);items.push(item);
    }},editor,view);
    return items;
  };
  return {settings,file,view,editor,leaves,controller,invoke,menu,
    get content(){return content},get transactions(){return transactions},
    edit:v=>{content=v},select:(from,to)=>{selection={from,to}},multi:()=>{selectionCount=2},
    busy:v=>{busy=v},lookup:v=>{lookup=v}};
}
const tests=[
  ()=>{const f=fixture();assert.equal(f.invoke(true),true);assert.equal(f.transactions,0);
    assert.deepEqual(notices,[]);assert.equal(f.invoke(),true);assert.equal(f.content,B);
    assert.equal(f.transactions,1);assert.equal(f.controller.isApplying,false);assert.match(notices.at(-1),/Removed parameters: 1/);
    f.invoke();assert.equal(f.transactions,1);assert.match(notices.at(-1),/no changes/);},
  ()=>{const original='[Title](<'+A+'> "description")';const f=fixture(original);
    const [item]=f.menu();assert.equal(item.title,'Clean web link');assert.equal(f.content,original);item.click();
    assert.equal(f.content,'[Title](<'+B+'> "description")');assert.equal(f.transactions,1);},
  ()=>{const f=fixture();f.settings.cleaner.enabled=false;assert.equal(f.invoke(true),false);
    assert.equal(f.invoke(),false);assert.deepEqual(f.menu(),[]);assert.equal(f.content,A);},
  ()=>{const f=fixture();const [item]=f.menu();f.settings.cleaner.enabled=false;item.click();
    assert.equal(f.transactions,0);assert.match(notices.at(-1),/disabled/);},
  ()=>{const f=fixture();const [item]=f.menu();f.settings.cleaner.excludedDomains=['example.com'];item.click();
    assert.equal(f.transactions,0);assert.match(notices.at(-1),/excluded/);},
  ()=>{const f=fixture();const [item]=f.menu();f.settings.cleaner.disabledBuiltinIds=['tracking'];item.click();
    assert.equal(f.transactions,0);assert.match(notices.at(-1),/no changes/);},
  ()=>{const f=fixture(A+'&token=fixture');assert.equal(f.invoke(),true);
    assert.equal(f.transactions,0);assert.match(notices.at(-1),/protected or ambiguous/);},
  ()=>{for(const stale of [f=>f.edit(A+' changed'),f=>f.select(1,1),f=>f.multi(),f=>f.busy(true),
    f=>{f.file.path='renamed.md'},f=>{f.view.mode='preview'},f=>f.lookup({}),f=>f.leaves.push({view:new View(f.file,{})})]){
      const f=fixture();const [item]=f.menu();stale(f);item.click();assert.equal(f.transactions,0);
      assert.match(notices.at(-1),/changed/);
    }},
  ()=>{const f=fixture();const [item]=f.menu();f.controller.dispose();item.click();
    assert.equal(f.transactions,0);assert.deepEqual(notices,[]);assert.equal(f.invoke(true),false);},
  ()=>{const f=fixture(A+' '+A);f.select(0,f.content.length);assert.equal(f.invoke(true),false);
    assert.deepEqual(f.menu(),[]);f.select(0,A.length);assert.equal(f.invoke(),true);assert.equal(f.content,B+' '+A);},
  ()=>{for(const text of ['`'+A+'`','![]('+A+')','~~~\n'+A+'\n~~~']){
    const f=fixture(text,6);assert.equal(f.invoke(true),false);assert.deepEqual(f.menu(),[]);}},
  ()=>{const f=fixture();f.multi();assert.equal(f.invoke(true),false);assert.deepEqual(f.menu(),[]);}
];
for (const [i,test] of tests.entries()){
  try {test()} catch(e){console.error('Manual cleaner controller case '+(i+1)+' failed');throw e}
}
console.log('Manual cleaner controller: '+tests.length+' cases passed.');
