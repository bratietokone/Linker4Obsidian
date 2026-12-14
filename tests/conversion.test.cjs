'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const commands = {}, notices = [];
let modal, leaves = [], files = [], contents = new Map(), writes = [], beforeProcess = null, readError = false, lookup = null;
class View {
  constructor(file, editor) { this.file = file; this.editor = editor; }
  getMode() { return 'source'; }
}
class Editor {
  constructor(text) { this.text = text; this.transactions = []; }
  getValue() { return this.text; }
  offsetToPos(offset) {
    const lines = this.text.slice(0,offset).split('\n');
    return {line:lines.length-1,ch:lines.at(-1).length};
  }
  transaction(spec) {
    this.transactions.push(spec);
    const offset = p => this.text.split('\n').slice(0,p.line).reduce((n,l)=>n+l.length+1,0)+p.ch;
    const edits = spec.changes.map(c=>({from:offset(c.from),to:offset(c.to),text:c.text}));
    for (const c of edits.reverse()) this.text=this.text.slice(0,c.from)+c.text+this.text.slice(c.to);
  }
  setValue() { throw Error('Must not replace the entire editor buffer'); }
}
class Modal {
  constructor() {
    this.buttons = {};
    this.toggles = {};
    this.contentEl = {modal:this,empty(){},createEl(){return this;},setText(){}};
  }
  open() { modal=this; this.onOpen(); }
  close() { this.onClose(); }
}
class Setting {
  constructor(el) { this.el=el; }
  setName(name){this.name=name;return this;}
  setDesc(){return this;}
  addToggle(fn){const control={setValue(){return this},onChange:f=>{this.el.modal.toggles[this.name]=f;return control}};fn(control);return this;}
  addButton(fn) {
    const button={label:'',setButtonText(text){this.label=text;return this;},setCta(){return this;},setDisabled(){return this;},
      onClick:callback=>{this.el.modal.buttons[button.label]=callback;return button;}};
    fn(button);return this;
  }
}
class Plugin {
  async loadData(){return {language:'en'};}
  addSettingTab(){}
  registerEditorExtension(){}
  registerDomEvent(){}
  registerEvent(){}
  register(){}
  addCommand(c){commands[c.id]=c;}
  addRibbonIcon(){return {classList:{add(){}},style:{setProperty(){},getPropertyValue(){return '';},getPropertyPriority(){return '';},removeProperty(){}}};}
}
const original = Module._load;
Module._load = function(request,parent,isMain) {
  if(request==='obsidian') return {Plugin,Modal,Setting,MarkdownView:View,PluginSettingTab:class {},
    Notice:class{constructor(text){notices.push(text);}},getLanguage:()=> 'en'};
  if(request==='@codemirror/view') return {
    EditorView:class{static updateListener={of:f=>f};static decorations={from:()=>[]};},
    ViewPlugin:{fromClass:()=>({})},WidgetType:class{},
    Decoration:{none:[],replace:()=>({range:()=>({})}),set:()=>[]}};
  return original.call(this,request,parent,isMain);
};
const {default:Linker}=require('../main.js');
Module._load=original;
const plugin=new Linker();
plugin.app={
  metadataCache:{getFirstLinkpathDest:()=>lookup},
  workspace:{getLeavesOfType:()=>leaves,on:()=>({}),onLayoutReady:()=>{}},
  vault:{
    getMarkdownFiles:()=>files.slice(),
    getAbstractFileByPath:p=>files.find(f=>f.path===p)||null,
    cachedRead:async f=>{if(readError)throw Error('fixture read failure');return contents.get(f);},
    process:async (f,fn)=>{if(beforeProcess)beforeProcess(f);const out=fn(contents.get(f));contents.set(f,out);writes.push(f.path);}
  }
};
const file=(path,text)=>{const f={path,extension:'md'};files.push(f);contents.set(f,text);return f;};
const open=(f,text)=>{const e=new Editor(text);const v=new View(f,e);leaves.push({view:v});return v;};
const current=v=>commands['convert-current-note'].editorCallback(v.editor,v);
const entire=()=>commands['convert-entire-vault'].callback();
const apply=()=>modal.buttons.Apply();
const cancel=()=>modal.buttons.Cancel();
const reset=()=>{modal=null;leaves=[];files=[];contents=new Map();writes=[];notices.length=0;beforeProcess=null;readError=false;lookup=null;};
(async()=>{
  await plugin.onload();
  let f=file('a.md','disk');let v=open(f,'[[a.png]]\nunchanged\n[[b.pdf]]');
  current(v);const first=modal;
  await entire();assert.equal(modal,first);assert.match(notices.at(-1),/already in progress/);
  await apply();
  assert.equal(v.editor.text,'![[a.png]]\nunchanged\n![[b.pdf]]');
  assert.equal(v.editor.transactions.length,1);
  assert.equal(v.editor.transactions[0].changes.length,2);
  assert.equal(contents.get(f),'disk');
  await first.buttons.Apply();assert.equal(v.editor.transactions.length,1);
  reset();f=file('a.md','disk');v=open(f,'[[a.png]] keep [[b.pdf]]');
  current(v);await apply();
  assert.equal(v.editor.text,'![[a.png]] keep ![[b.pdf]]');
  assert.deepEqual(v.editor.transactions[0].changes,[
    {from:{line:0,ch:0},to:{line:0,ch:0},text:'!'},
    {from:{line:0,ch:15},to:{line:0,ch:15},text:'!'}
  ]);
  reset();f=file('a.md','disk');v=open(f,'[[a.png]] keep [[b.pdf]]');
  await entire();await apply();
  assert.equal(v.editor.text,'![[a.png]] keep ![[b.pdf]]');
  assert.equal(v.editor.transactions[0].changes.length,2);
  assert.deepEqual(writes,[]);
  reset();f=file('a.md','[[a.png]]');v=open(f,'[[a.png]]');
  current(v);cancel();assert.equal(v.editor.transactions.length,0);current(v);
  v.editor.text+=' newly typed';await apply();
  assert.equal(v.editor.text,'[[a.png]] newly typed');assert.match(notices.at(-1),/Run preview again/);
  current(v);plugin.settings.rules.image='link';await apply();assert.equal(v.editor.transactions.length,0);
  plugin.settings.rules.image='embed';
  current(v);f.path='renamed.md';await apply();assert.equal(v.editor.transactions.length,0);
  current(v);v.file=file('other.md','');await apply();assert.equal(v.editor.transactions.length,0);
  reset();f=file('a.md','[[a.png]]');v=open(f,'[[a.png]]');
  current(v);open(f,'another editor');await apply();assert.equal(v.editor.transactions.length,0);
  reset();
  const stable=file('stable.md','[[a.png]]');
  const stale=file('stale.md','[[b.png]]');
  const deleted=file('deleted.md','[[c.png]]');
  const opened=file('opened.md','[[d.png]]');
  const live=file('live.md','disk');
  const liveView=open(live,'[[e.png]]');
  await entire();
  contents.set(stale,'[[b.png]] new content');files=files.filter(f=>f!==deleted);
  beforeProcess=f=>{if(f===opened)open(f,'[[d.png]]');};
  await apply();
  assert.deepEqual(writes,['stable.md']);
  assert.equal(contents.get(stable),'![[a.png]]');
  assert.equal(contents.get(stale),'[[b.png]] new content');
  assert.equal(contents.get(opened),'[[d.png]]');
  assert.equal(liveView.editor.text,'![[e.png]]');
  assert.match(notices.at(-1),/converted 2 links/);
  assert.match(notices.at(-1),/Skipped 3/);
  reset();f=file('a.md','[[a.png]]');await entire();cancel();assert.deepEqual(writes,[]);
  await entire();plugin.settings.automaticWiki=false;await apply();assert.deepEqual(writes,[]);
  plugin.settings.automaticWiki=true;
  await entire();beforeProcess=f=>contents.set(f,'[[a.png]] later');await apply();
  assert.deepEqual(writes,[]);assert.equal(contents.get(f),'[[a.png]] later');
  reset();f=file('a.md','[[a]] [[b]]');lookup={extension:'png'};
  await entire();lookup={extension:'md'};await apply();assert.deepEqual(writes,[]);
  reset();f=file('a.md','[[a.png]]');readError=true;await entire();
  assert.match(notices.at(-1),/conversion failed/);readError=false;await entire();await apply();
  assert.deepEqual(writes,['a.md']);
  // Current-note web titles share the original preview lock and write guard.
  reset();plugin.settings.currentNoteWebTitles=true;plugin.settings.automaticYouTube=false;
  const url='https://example.com/current-note-fixture';
  const original=plugin.webTitleService.getTitle.bind(plugin.webTitleService);
  const titleCalls=[];plugin.webTitleService.getTitle=async value=>{titleCalls.push(value);return 'Page'};
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  f=file('mixed.md','disk');v=open(f,'[[a.png]]\n'+url);
  current(v);assert.deepEqual(titleCalls,[]);assert.ok(modal.buttons['Prepare preview']);
  cancel();await tick();assert.deepEqual(titleCalls,[]);assert.equal(v.editor.transactions.length,0);
  current(v);modal.toggles['Wiki links and attachments (1)'](false);modal.buttons['Prepare preview']();await tick();
  assert.deepEqual(titleCalls,[url]);assert.equal(v.editor.text,'[[a.png]]\n'+url);
  await apply();assert.equal(v.editor.text,'[[a.png]]\n[Page]('+url+')');assert.equal(v.editor.transactions.length,1);
  reset();f=file('mixed.md','disk');v=open(f,'[[a.png]]\n'+url);
  current(v);modal.toggles['Web page titles (1)'](false);modal.buttons['Prepare preview']();await tick();
  await apply();assert.equal(v.editor.text,'![[a.png]]\n'+url);assert.equal(titleCalls.length,1);
  reset();f=file('mixed.md','disk');v=open(f,url);
  current(v);modal.buttons['Prepare preview']();await tick();v.editor.text+=' changed';await apply();
  assert.equal(v.editor.text,url+' changed');assert.match(notices.at(-1),/Run preview again/);
  reset();f=file('mixed.md',url);await entire();assert.equal(titleCalls.length,2);
  assert.match(notices.at(-1),/no changes needed/);
  plugin.webTitleService.getTitle=original;plugin.settings.currentNoteWebTitles=false;plugin.settings.automaticYouTube=true;
  console.log('Confirmed conversion, stale-plan rejection, editor transactions and vault race checks passed.');
})().catch(err=>{console.error(err);process.exitCode=1;});
