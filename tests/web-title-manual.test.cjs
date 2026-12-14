'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const esbuild=require('esbuild');
class View{constructor(file,editor){this.file=file;this.editor=editor;this.mode='source'}getMode(){return this.mode}}
const notices=[],infoField={};
const load=Module._load;
const out=esbuild.buildSync({entryPoints:[path.join(__dirname,'../src/web-links/manual.ts')],
  bundle:true,platform:'node',format:'cjs',write:false,external:['obsidian']});
Module._load=function(name,...args){if(name==='obsidian')return {MarkdownView:View,Notice:class{constructor(t){notices.push(t)}},
  editorInfoField:infoField,getLanguage:()=> 'en'};return load.call(this,name,...args)};
const mod=new Module('web-title-manual',module);
try{mod._compile(out.outputFiles[0].text,'web-title-manual.cjs')}finally{Module._load=load}
const {ManualWebTitleController}=mod.exports;
const A='https://example.com/a';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(text=A,cursor=3){
  notices.length=0;
  let content=text,selection={from:cursor,to:cursor},busy=false,lookup;
  const file={path:'fixture.md',extension:'md'},calls=[],waits=[],commands={},events={};
  const settings={language:'en',automaticWebTitles:false,webTitleContextMenu:true};
  const editor={getValue:()=>content,listSelections:()=>[selection],
    getCursor:key=>({line:0,ch:selection[key]}),posToOffset:pos=>pos.ch,
    offsetToPos:offset=>({line:0,ch:offset}),
    transaction:({changes})=>{assert.equal(changes.length,1);const c=changes[0];content=content.slice(0,c.from.ch)+c.text+content.slice(c.to.ch)}};
  const view=new View(file,editor),leaves=[{view}];lookup=file;
  const app={workspace:{getLeavesOfType:()=>leaves,on:(event,fn)=>{events[event]=fn;return event}},
    vault:{getAbstractFileByPath:p=>p===file.path?lookup:null}};
  const controller=new ManualWebTitleController(app,()=>settings,{getTitle:(url,fresh)=>{
    calls.push({url,fresh});return new Promise(resolve=>waits.push(resolve));
  }},()=>busy);
  controller.register({addCommand:c=>{commands[c.id]=c},registerEvent(){}});
  const invoke=(action='fetch',checking=false)=>commands[action+'-web-title'].editorCheckCallback(checking,editor,view);
  const menu=()=>{
    const items=[];
    events['editor-menu']({addItem:fn=>{const item={setTitle(t){this.title=t;return this},setIcon(){return this},onClick(f){this.click=f;return this}};fn(item);items.push(item)}},editor,view);
    return items;
  };
  return {settings,file,view,editor,leaves,controller,calls,waits,invoke,menu,
    get content(){return content},edit:v=>{content=v},select:(from,to)=>{selection={from,to}},
    busy:v=>{busy=v},lookup:v=>{lookup=v},undoUpdate:()=>controller.onUpdate({
      startState:{field:()=>({file,editor})},state:{field:()=>({file,editor})},docChanged:true})};
}
const tests=[
  async()=>{const f=fixture();assert.equal(f.invoke('fetch',true),true);assert.equal(f.invoke('refresh',true),false);
    assert.deepEqual(f.calls,[]);assert.equal(f.invoke(),true);assert.deepEqual(f.calls,[{url:A,fresh:false}]);
    f.waits[0]('Page');await tick();assert.equal(f.content,'[Page]('+A+')');f.controller.dispose()},
  async()=>{const f=fixture('[Old](<'+A+'> "description")',2);assert.equal(f.invoke('fetch',true),false);
    assert.equal(f.invoke('refresh'),true);assert.deepEqual(f.calls,[{url:A,fresh:true}]);
    f.waits[0]('New [title]');await tick();assert.equal(f.content,'[New \\[title\\]](<'+A+'> "description")');f.controller.dispose()},
  async()=>{const f=fixture();f.invoke();f.edit(A+' changed');f.waits[0]('Old');await tick();assert.equal(f.content,A+' changed');
    assert.match(notices.at(-1),/changed/);f.controller.dispose()},
  async()=>{const f=fixture();f.invoke();f.undoUpdate();f.waits[0]('Old');await tick();assert.equal(f.content,A);f.controller.dispose()},
  async()=>{const f=fixture();f.invoke();f.file.path='renamed.md';f.waits[0]('Old');await tick();assert.equal(f.content,A);f.controller.dispose()},
  async()=>{const f=fixture();f.invoke();f.view.mode='preview';f.waits[0]('Old');await tick();assert.equal(f.content,A);f.controller.dispose()},
  async()=>{const f=fixture();f.invoke();f.leaves.push({view:new View(f.file,{})});f.waits[0]('Old');await tick();
    assert.equal(f.content,A);f.controller.dispose()},
  async()=>{const f=fixture();f.invoke();f.waits[0](null);await tick();assert.equal(f.content,A);
    assert.match(notices.at(-1),/could not retrieve/);f.controller.dispose()},
  async()=>{const f=fixture();f.invoke();f.controller.dispose();f.waits[0]('Old');await tick();assert.equal(f.content,A);assert.deepEqual(notices,[])},
  async()=>{const f=fixture();f.settings.webTitleContextMenu=false;assert.deepEqual(f.menu(),[]);assert.equal(f.invoke('fetch',true),true);
    f.settings.webTitleContextMenu=true;const [item]=f.menu();assert.equal(item.title,'Fetch web link title');assert.deepEqual(f.calls,[]);
    item.click();f.waits[0]('Menu');await tick();assert.equal(f.content,'[Menu]('+A+')');f.controller.dispose()},
  async()=>{const f=fixture();const [item]=f.menu();f.edit(A+' newer');item.click();await tick();assert.deepEqual(f.calls,[]);f.controller.dispose()},
  async()=>{for(const text of ['http://127.0.0.1/','![]('+A+')','~~~\n'+A+'\n~~~']){
    const f=fixture(text,5);assert.equal(f.invoke('fetch',true),false);assert.equal(f.invoke('refresh',true),false);
    assert.deepEqual(f.menu(),[]);f.controller.dispose()}},
  async()=>{const f=fixture(A+' '+A);f.select(0,f.content.length);assert.equal(f.invoke('fetch',true),false);
    f.select(0,A.length);assert.equal(f.invoke('fetch',true),true);f.busy(true);assert.equal(f.invoke('fetch',true),false);f.controller.dispose()}
];
(async()=>{for(const [i,test] of tests.entries()){try{await test()}catch(e){console.error('Manual web title case '+(i+1)+' failed');throw e}}
console.log('Manual web title actions: '+tests.length+' cases passed.')})().catch(e=>{console.error(e);process.exitCode=1});
