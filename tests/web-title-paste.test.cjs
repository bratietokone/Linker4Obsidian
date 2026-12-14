'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const {EditorState,StateField}=require('@codemirror/state');
const esbuild=require('esbuild');
const infoField=StateField.define({create:()=>null,update:v=>v});
const load=Module._load;
const out=esbuild.buildSync({entryPoints:[path.join(__dirname,'../src/web-links/paste.ts')],
  bundle:true,platform:'node',format:'cjs',write:false,external:['obsidian']});
Module._load=function(name,...args){if(name==='obsidian')return {editorInfoField:infoField};return load.call(this,name,...args)};
const mod=new Module('web-title-paste',module);
try{mod._compile(out.outputFiles[0].text,'web-title-paste.cjs')}finally{Module._load=load}
const {WebTitlePasteController}=mod.exports;
const A='https://example.com/a',B='https://example.org/b',YT='https://youtu.be/dQw4w9WgXcQ';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(doc='',selection=0){
  const settings={automaticWebTitles:true,automaticWiki:false,automaticYouTube:false,pasteYouTube:true};
  const file={path:'fixture.md',extension:'md'},editor={};
  let info={file,editor},busy=false,lookup=file;
  const calls=[],waits=[];
  const provider={getTitle(url){calls.push(url);return new Promise(resolve=>waits.push(resolve))}};
  const app={vault:{getAbstractFileByPath:p=>p===file.path?lookup:null},metadataCache:{getFirstLinkpathDest:()=>null}};
  const controller=new WebTitlePasteController(app,()=>settings,provider,()=>busy);
  const view={state:EditorState.create({doc,selection:typeof selection==='number'?{anchor:selection}:selection}),
    dom:{isConnected:true},hasFocus:true};
  // Actual CodeMirror transactions and change mappings, with a minimal
  // view adapter supplying the originating Obsidian file/editor identity.
  const adapt=state=>new Proxy(state,{get(target,key){if(key==='field')return f=>f===infoField?info:target.field(f,false);
    return Reflect.get(target,key,target)}});
  let state=view.state;view.state=adapt(state);
  view.dispatch=spec=>{
    const startState=state,tx=state.update(spec);state=tx.state;view.state=adapt(state);
    controller.onUpdate({view,state:view.state,startState:adapt(startState),transactions:[tx],
      changes:tx.changes,docChanged:tx.docChanged});
  };
  return {settings,file,editor,view,controller,calls,waits,
    get text(){return state.doc.toString()},
    paste:(from,to,insert)=>view.dispatch({changes:{from,to,insert},userEvent:'input.paste'}),
    edit:(from,to,insert,userEvent='input.type')=>view.dispatch({changes:{from,to,insert},userEvent}),
    busy:v=>{busy=v},origin:v=>{info=v},lookup:v=>{lookup=v}};
}
const tests=[
  async()=>{const f=fixture();f.paste(0,0,A);assert.equal(f.text,A);await tick();assert.deepEqual(f.calls,[A]);
    f.waits[0]('Page');await tick();assert.equal(f.text,'[Page]('+A+')');f.controller.dispose()},
  async()=>{const f=fixture('old '+B+'\n');const start=f.text.length;f.paste(start,start,A);
    await tick();assert.deepEqual(f.calls,[A]);f.edit(0,0,'prefix ');f.edit(f.text.length,f.text.length,'\nnew prose');
    f.waits[0]('Page');await tick();assert.equal(f.text,'prefix old '+B+'\n[Page]('+A+')\nnew prose');f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.edit(A.length-1,A.length,'x');
    f.waits[0]('Old');await tick();assert.equal(f.text,A.slice(0,-1)+'x');f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.edit(A.length,A.length,'more');
    f.waits[0]('Old');await tick();assert.equal(f.text,A+'more');f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.edit(0,A.length,'','undo');f.edit(0,0,A,'redo');
    f.waits[0]('Old');await tick();assert.equal(f.text,A);assert.deepEqual(f.calls,[A]);f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.settings.automaticWebTitles=false;f.controller.settingsChanged();
    f.settings.automaticWebTitles=true;f.waits[0]('Old');await tick();assert.equal(f.text,A);f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.file.path='renamed.md';
    f.waits[0]('Old');await tick();assert.equal(f.text,A);f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.origin({file:{path:'other.md'},editor:{}});
    f.waits[0]('Old');await tick();assert.equal(f.text,A);f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.view.dom.isConnected=false;
    f.waits[0]('Old');await tick();assert.equal(f.text,A);f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.busy(true);
    f.waits[0]('Old');await tick();assert.equal(f.text,A);f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A);await tick();f.controller.dispose();
    f.waits[0]('Old');await tick();assert.equal(f.text,A)},
  async()=>{const f=fixture();f.settings.automaticWebTitles=false;f.paste(0,0,A);await tick();
    assert.deepEqual(f.calls,[]);assert.equal(f.text,A);f.controller.dispose()},
  async()=>{const f=fixture();f.edit(0,0,A);await tick();assert.deepEqual(f.calls,[]);f.controller.dispose()},
  async()=>{const f=fixture('~~~\n\n~~~');f.paste(4,4,A);await tick();assert.deepEqual(f.calls,[]);f.controller.dispose()},
  async()=>{const f=fixture('my label',{anchor:0,head:8});f.paste(0,8,A);await tick();
    assert.equal(f.text,'[my label]('+A+')');assert.deepEqual(f.calls,[]);f.controller.dispose()},
  async()=>{const f=fixture();f.settings.automaticYouTube=true;f.paste(0,0,YT);await tick();
    assert.deepEqual(f.calls,[]);f.controller.dispose()},
  async()=>{const f=fixture();f.settings.automaticYouTube=true;f.paste(0,0,'Watch '+YT);await tick();
    assert.deepEqual(f.calls,[YT]);f.waits[0]('Video');await tick();assert.equal(f.text,'Watch [Video]('+YT+')');f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,A+'\n'+B+'\n'+A+'\n'+B);await tick();
    assert.equal(f.calls.length,3);f.waits[1]('B');await tick();assert.equal(f.calls.length,4);
    f.waits[0]('A');f.waits[2]('A');f.waits[3](null);await tick();
    assert.equal(f.text,'[A]('+A+')\n[B]('+B+')\n[A]('+A+')\n'+B);f.controller.dispose()},
  async()=>{const f=fixture();f.paste(0,0,[A,B,A,B].join('\n'));await tick();f.settings.automaticWebTitles=false;
    f.controller.settingsChanged();for(const resolve of f.waits)resolve('Old');await tick();
    assert.equal(f.calls.length,3);assert.equal(f.text,[A,B,A,B].join('\n'));f.controller.dispose()}
];
(async()=>{for(const [i,test] of tests.entries()){try{await test()}catch(e){console.error('Paste title case '+(i+1)+' failed');throw e}}
console.log('Web-title paste coordination: '+tests.length+' cases passed.')})().catch(e=>{console.error(e);process.exitCode=1});
