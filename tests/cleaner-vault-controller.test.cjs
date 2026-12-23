'use strict';
const assert=require('node:assert/strict');
const Module=require('node:module');
const {buildSync}=require('esbuild');
let opened, deferredOpen=false, openFailure, renderFailure;
const notices=[];
class Element {
  constructor(text='',cls=''){this.text=text;this.cls=cls;this.children=[];this.settings=[];this.scrollTop=0}
  empty(){if(renderFailure!==undefined){const error=renderFailure;renderFailure=undefined;throw error;}this.children=[];this.settings=[]}
  createEl(_tag,opts={}){const el=new Element(opts.text,opts.cls);el.attrs=opts.attr;this.children.push(el);return el}
  createDiv(opts){return this.createEl('div',opts)}
  createSpan(opts){return this.createEl('span',opts)}
  addClass(cls){this.cls+=' '+cls}
  setAttribute(name,value){(this.attrs??={})[name]=value}
  prepend(el){this.children.unshift(el)}
  setText(text){this.text=text}
}
class Control {
  constructor(){this.buttonEl=new Element();this.inputEl=new Element()}
  setIcon(icon){this.icon=icon;return this}
  setTooltip(text){this.tooltip=text;return this}
  setPlaceholder(text){this.placeholder=text;return this}
  setButtonText(text){this.text=text;return this}
  setValue(value){this.value=value;return this}
  setDisabled(value){this.disabled=value;return this}
  setCta(){return this}
  onChange(fn){this.change=fn;return this}
  onClick(fn){this.callback=fn;return this}
  click(){if(!this.disabled)this.callback()}
}
class Setting {
  constructor(el){el.settings.push(this);this.settingEl=new Element();this.nameEl=new Element();this.descEl=new Element();this.controls=[];
    this.controlEl={createEl:()=>{const control=new Control();this.controls.push(control);
      control.addEventListener=(_event,fn)=>{control.change=value=>{control.checked=value;control.indeterminate=false;fn()}};return control}}}
  setName(name){this.name=name;this.nameEl.setText(name);return this}
  setDesc(desc){this.desc=desc;return this}
  addButton(fn){const control=new Control();this.controls.push(control);fn(control);return this}
  addToggle(fn){return this.addButton(fn)}
  addText(fn){return this.addButton(fn)}
}
class Modal {
  constructor(){this.contentEl=new Element();this.modalEl=new Element()}
  open(){
    opened=this;
    if(openFailure!==undefined)throw openFailure;
    // The host may save selection state when opening a modal. Subclasses
    // must not use that generic property for their application state.
    this.selection={anchorNode:null};
    if(deferredOpen)setImmediate(()=>{if(opened===this)this.onOpen()});
    else this.onOpen();
  }
  close(){if(opened===this){opened=undefined;this.onClose()}}
}
class View {
  constructor(file,editor){this.file=file;this.editor=editor}
  getMode(){return 'source'}
}
const bundle=buildSync({entryPoints:['src/web-links/cleaner/vault.ts'],bundle:true,platform:'node',format:'cjs',write:false,external:['obsidian']});
const original=Module._load;
Module._load=function(name,...args){if(name==='obsidian')return {Modal,Setting,MarkdownView:View,
  Notice:class{constructor(text){notices.push(text)}},getLanguage:()=> 'en'};return original.call(this,name,...args)};
const mod=new Module('vault-cleaner-controller',module);
try{mod._compile(bundle.outputFiles[0].text,'vault-cleaner-controller.cjs')}finally{Module._load=original}
const {VaultCleanerController}=mod.exports;
const A='https://example.com/a?id=42&utm_source=fixture';
const AC='https://example.com/a?id=42';
const B='[Label](https://example.org/b?fbclid=x&x=2)';
const BC='[Label](https://example.org/b?x=2)';
const raw=A+'\n'+B;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function waitFor(predicate,message){
  for(let i=0;i<100;i++){if(predicate())return;await tick()}
  throw Error(message+'; notices: '+notices.join(' | '));
}
function fixture(){
  notices.length=0;opened=undefined;deferredOpen=false;openFailure=undefined;renderFailure=undefined;
  const settings={language:'en',cleaner:{enabled:true,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]}};
  const files=[{path:'a.md',extension:'md'},{path:'b.md',extension:'md'}];
  const contents=new Map(files.map(file=>[file,raw]));
  const editor={text:raw,getValue(){return this.text}};
  const views=[{view:new View(files[0],editor)}];
  const writes=[],commands={};let busy=false,transactions=0,reads=0;
  const app={vault:{getMarkdownFiles:()=>files,getAbstractFileByPath:p=>files.find(f=>f.path===p)||null,
    read:async f=>{reads++;return contents.get(f)},process:async(f,fn)=>{contents.set(f,fn(contents.get(f)));writes.push(f.path)}},
    workspace:{getLeavesOfType:()=>views}};
  const conversion={get isBusy(){return busy},beginConversion(){assert.equal(busy,false);busy=true;return()=>{busy=false}},
    applyEditor(e,{edits}){assert.equal(busy,true);transactions++;for(const edit of [...edits].reverse())e.text=e.text.slice(0,edit.from)+edit.insert+e.text.slice(edit.to)}};
  const controller=new VaultCleanerController(app,()=>settings,conversion);
  controller.register({addCommand:c=>{commands[c.id]=c}});
  const invoke=(checking=false)=>commands['clean-entire-vault'].checkCallback(checking);
  const allSettings=el=>[...el.settings,...el.children.flatMap(allSettings)];
  const control=label=>opened&&allSettings(opened.contentEl).flatMap(row=>row.controls).find(c=>c.text===label||c.buttonEl.attrs?.['aria-label']===label);
  const rows=()=>opened?allSettings(opened.contentEl.children.find(el=>el.cls==='linker-cleaner-batch-list')):[];
  const review=()=>waitFor(()=>!!control('Continue'),'Review missing');
  const report=()=>waitFor(()=>!!control('Close'),'Report missing');
  const released=()=>waitFor(()=>!busy,'Lock not released');
  return {settings,files,contents,editor,writes,controller,invoke,control,rows,review,report,released,
    get busy(){return busy},get reads(){return reads},get transactions(){return transactions}};
}
(async()=>{
  {
    const f=fixture();assert.equal(f.invoke(true),true);assert.equal(opened,undefined);assert.equal(f.invoke(),true);
    await f.review();assert.equal(f.control('Continue').disabled,true);assert.equal(f.invoke(true),false);
    assert.deepEqual(f.rows().map(row=>row.name),['a.md','b.md']);assert.deepEqual(f.writes,[]);
    assert.equal(f.control('Deselect all').disabled,true);
    f.control('Select all notes').click();
    assert.equal(f.control('Select all notes').disabled,true);
    assert.equal(f.control('Deselect all').disabled,false);
    f.control('Deselect all').click();
    assert.equal(f.control('Deselect all').disabled,true);
    const a=f.rows()[0];a.controls[0].click(); // Select links
    assert.deepEqual(f.rows().map(row=>row.name),['Line 1','Line 2']);
    assert.equal(f.control('Deselect all').disabled,true);
    f.control('Select all').click();assert.equal(f.control('Select all').disabled,true);
    f.control('Deselect all').click();assert.equal(f.control('Deselect all').disabled,true);
    f.rows()[1].controls[0].change(true);assert.equal(f.control('Deselect all').disabled,false);
    assert.equal(f.control('Continue'),undefined,'Detail can apply vault changes');
    assert.equal(f.transactions,0);assert.deepEqual(f.writes,[]);
    f.control('Cancel').click();assert.equal(f.rows()[0].controls[1].indeterminate,false);
    f.rows()[0].controls[0].click();f.rows()[1].controls[0].change(true);
    f.control('Confirm selection').click();assert.equal(f.rows()[0].controls[1].indeterminate,true);
    f.rows()[1].controls[1].change(true);f.control('Continue').click();
    assert.equal(f.transactions,0);assert.deepEqual(f.writes,[]);
    f.control('Back to notes').click();assert.equal(f.rows()[0].controls[1].indeterminate,true);
    assert.equal(f.rows()[1].controls[1].checked,true);f.control('Continue').click();
    f.control('Clean 3 links').click();
    await f.report();assert.equal(f.editor.text,A+'\n'+BC);assert.equal(f.transactions,1);
    assert.equal(f.contents.get(f.files[1]),AC+'\n'+BC);assert.deepEqual(f.writes,['b.md']);
    assert.equal(f.contents.get(f.files[0]),raw);f.control('Close').click();await f.released();
  }
  {
    const f=fixture();f.invoke();await f.review();
    f.rows()[0].controls[0].click();f.rows()[0].controls[0].change(true);f.control('Back to notes').click();
    assert.equal(f.rows()[0].controls[1].indeterminate,true);
    f.control('Continue').click();f.control('Cancel').click();await f.released();
    assert.equal(f.editor.text,raw);assert.equal(f.transactions,0);assert.deepEqual(f.writes,[]);
  }
  {
    const f=fixture();deferredOpen=true;f.invoke();assert.equal(f.reads,0,'Scan started before onOpen');
    await f.review();assert.ok(f.reads>0);f.control('Cancel').click();await f.released();assert.deepEqual(f.writes,[]);
  }
  {
    const f=fixture();deferredOpen=true;f.invoke();opened.close();await f.released();assert.equal(f.reads,0);
  }
  {
    const f=fixture();f.invoke();await f.review();f.controller.dispose();await f.released();assert.deepEqual(f.writes,[]);
  }
  // Both an immediate host-open error and a deferred render failure
  // must release the shared lock without scanning or changing files.
  for(const failure of ['open','render']){
    const f=fixture(), errors=[], log=console.error;
    console.error=(...args)=>errors.push(args);
    try{
      if(failure==='open')openFailure=new TypeError('fixture');
      else {deferredOpen=true;renderFailure='arbitrary rejected value'}
      f.invoke();await f.released();
      assert.equal(f.reads,0);assert.equal(f.transactions,0);assert.deepEqual(f.writes,[]);
      assert.equal(opened,undefined);assert.equal(f.invoke(true),true);
      assert.match(notices.at(-1),/could not clean/);
      assert.deepEqual(errors,[['Linker: vault cleaning failed during open',failure==='open'?'TypeError':'Error']]);
    }finally{console.error=log}
  }
  console.log('Vault cleaner controller: host selection isolation, deferred onOpen, review/apply and cancellation passed.');
})().catch(err=>{console.error(err);process.exitCode=1});
