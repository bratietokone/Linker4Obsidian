'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const {EditorState, StateField, EditorSelection, Transaction, StateEffect} = require('@codemirror/state');
const esbuild = require('esbuild');
const file = {path:'paste.md',extension:'md'}, editor = {};
const infoField = StateField.define({create:()=>({file,editor}),update:v=>v});
function bundle(entry) {
  const output = esbuild.buildSync({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',write:false,
    external:['obsidian','@codemirror/state']});
  const original = Module._load;
  Module._load = function(name,...args) {return name==='obsidian'?{editorInfoField:infoField}:original.call(this,name,...args)};
  const mod = new Module(entry,module);
  mod.paths = module.paths;
  try {mod._compile(output.outputFiles[0].text,entry)} finally {Module._load=original}
  return mod.exports;
}
const {planPasteCleaning} = bundle('src/web-links/cleaner/paste-plan.ts');
const {cleanerPasteExtension} = bundle('src/web-links/cleaner/paste-filter.ts');
const {WebTitlePasteController} = bundle('src/web-links/paste.ts');
const base = {enabled:true,cleanOnPaste:true,disabledBuiltinIds:[],excludedDomains:[],customRules:[]};
const tracked = 'https://example.com/a?id=42&utm_source=demo#part';
const clean = 'https://example.com/a?id=42#part';
function apply(text, ranges=[{from:0,to:text.length}], settings=base) {
  for (const edit of planPasteCleaning(text,ranges,settings).reverse())
    text=text.slice(0,edit.from)+edit.insert+text.slice(edit.to);
  return text;
}
const signed=tracked.replace('#part','&token=demo#part');
const cases=[
  [tracked,clean],
  ['['+tracked+'](<'+tracked+'> "Title")','['+tracked+'](<'+clean+'> "Title")'],
  ['<'+tracked+'>\n'+tracked+'\n'+signed,'<'+clean+'>\n'+clean+'\n'+signed],
  ['`'+tracked+'`\n'+tracked,'`'+tracked+'`\n'+clean],
  ['---\nlink: '+tracked+'\n---\n'+tracked,'---\nlink: '+tracked+'\n---\n'+clean],
  ['```md\n'+tracked+'\n```\n'+tracked,'```md\n'+tracked+'\n```\n'+clean],
  ['[ref]: '+tracked+'\n![]('+tracked+')\n'+tracked,'[ref]: '+tracked+'\n![]('+tracked+')\n'+clean],
  [tracked+"'",tracked+"'"],
  [tracked,tracked,[{from:10,to:tracked.length}]],
  ['[Old label]('+tracked+')','[Old label]('+tracked+')',[{from:12,to:12+tracked.length}]],
  [tracked+'\n'+tracked,tracked+'\n'+clean,[{from:tracked.length+1,to:tracked.length*2+1}]],
  [tracked,tracked,undefined,{...base,enabled:false}],
  [tracked,tracked,undefined,{...base,cleanOnPaste:false}],
  [tracked,tracked,undefined,{...base,excludedDomains:['example.com']}],
  [tracked,tracked,undefined,{...base,disabledBuiltinIds:['tracking']}],
  [tracked,tracked,undefined,{...base,customRules:[{id:'custom-1',domains:[],remove:[],keep:['utm_*']}]}],
  ['https://youtu.be/dQw4w9WgXcQ?t=30&si=demo','https://youtu.be/dQw4w9WgXcQ?t=30'],
  ['https://example.org/a?ref=x&id=42','https://example.org/a?id=42',undefined,{...base,customRules:[{id:'custom-1',domains:['example.org'],remove:['ref']}]}]
];
for(const [input,expected,ranges,settings] of cases) assert.equal(apply(input,ranges,settings),expected,input);
(async()=>{
  let settings={...base}, busy=false, lookup=file;
  const app={vault:{getAbstractFileByPath:p=>p===file.path?lookup:null},metadataCache:{getFirstLinkpathDest:()=>null}};
  const extension=cleanerPasteExtension(app,()=>settings,()=>busy);
  const make=(doc='',extensions=[])=>EditorState.create({doc,extensions:[infoField,extension,EditorState.allowMultipleSelections.of(true),...extensions]});
  const paste=(state,insert=tracked,from=0,to=from,userEvent='input.paste')=>state.update({changes:{from,to,insert},selection:{anchor:from+insert.length},userEvent});
  let state=make();
  const effect=StateEffect.define();
  let tx=state.update({changes:{from:0,insert:tracked},selection:{anchor:tracked.length},userEvent:'input.paste',
    effects:effect.of('kept'),annotations:Transaction.addToHistory.of(true)});
  assert.equal(tx.newDoc.toString(),clean);
  assert.equal(tx.newSelection.main.head,clean.length);
  assert.ok(tx.isUserEvent('input.paste'));
  assert.equal(tx.annotation(Transaction.addToHistory),true);
  assert.equal(tx.effects[0].value,'kept');
  // The merged changes are a single reversible insertion, not a second rewrite.
  assert.equal(tx.changes.invert(state.doc).apply(tx.newDoc).toString(),'');
  assert.equal(tx.changes.apply(state.doc).toString(),clean);
  for(const event of ['input.type','undo','redo','input.drop']) assert.equal(paste(state,tracked,0,0,event).newDoc.toString(),tracked);
  settings.cleanOnPaste=false;assert.equal(paste(state).newDoc.toString(),tracked);
  settings.cleanOnPaste=true;settings.enabled=false;assert.equal(paste(state).newDoc.toString(),tracked);
  settings.enabled=true;busy=true;assert.equal(paste(state).newDoc.toString(),tracked);busy=false;
  lookup=null;assert.equal(paste(state).newDoc.toString(),tracked);lookup=file;
  assert.equal(paste(make('',[EditorState.readOnly.of(true)])).newDoc.toString(),tracked);
  assert.equal(paste(EditorState.create({extensions:[extension]})).newDoc.toString(),tracked);
  state=make('left\nright');
  tx=state.update({changes:[{from:0,insert:tracked+' '},{from:5,insert:tracked+' '}],
    selection:EditorSelection.create([EditorSelection.cursor(tracked.length),EditorSelection.cursor(5+tracked.length*2+1)]),
    userEvent:'input.paste'});
  assert.equal(tx.newDoc.toString(),clean+' left\n'+clean+' right');
  assert.equal(tx.newSelection.ranges.length,2);

  // The actual title controller receives the cleaned URL and retains the
  // selected label. Never request the tracked destination.
  const calls=[];
  const titleSettings={automaticWebTitles:true,automaticYouTube:false,pasteYouTube:true,automaticWiki:false};
  const controller=new WebTitlePasteController(app,()=>titleSettings,{async getTitle(url){calls.push(url);return 'Fetched'}},()=>false);
  state=make('Keep label');
  state=state.update({selection:{anchor:0,head:10}}).state;
  const view={state,dom:{isConnected:true},hasFocus:true};
  view.dispatch=spec=>{
    const startState=view.state, tx=startState.update(spec); view.state=tx.state;
    controller.onUpdate({view,state:view.state,startState,transactions:[tx],changes:tx.changes,docChanged:tx.docChanged});
  };
  view.dispatch({changes:{from:0,to:10,insert:tracked},selection:{anchor:tracked.length},userEvent:'input.paste'});
  assert.equal(view.state.doc.toString(),clean);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[]); // selected label is preserved without a title request
  assert.equal(view.state.doc.toString(),'[Keep label]('+clean+')');
  view.dispatch({changes:{from:view.state.doc.length,insert:'\n'+tracked},userEvent:'input.paste'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[clean]);
  assert.ok(view.state.doc.toString().endsWith('[Fetched]('+clean+')'));
  controller.dispose();
  console.log('Paste cleaner: '+cases.length+' planner cases, transaction/history guards and title ordering passed.');
})().catch(err=>{console.error(err);process.exitCode=1});
