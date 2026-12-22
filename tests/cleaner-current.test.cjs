'use strict';
const assert=require('node:assert/strict');
const Module=require('node:module');
const esbuild=require('esbuild');
const {buildSync}=esbuild;
const notices=[];
let opened;
class Element {
  constructor(text='',cls=''){this.text=text;this.cls=cls;this.children=[];this.settings=[];this.scrollTop=0}
  empty(){this.children=[];this.settings=[]}
  createEl(_tag,opts={}){const e=new Element(opts.text,opts.cls);e.attrs=opts.attr;this.children.push(e);return e}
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
  addButton(fn){const control=new Control();this.controls.push(control);fn(control);return this}
  addToggle(fn){return this.addButton(fn)}
}
class Modal {
  constructor(){this.contentEl=new Element();this.modalEl=new Element()}
  open(){opened=this;this.onOpen()}
  close(){if(opened===this){opened=undefined;this.onClose()}}
}
class View {
  constructor(file,editor){this.file=file;this.editor=editor;this.mode='source'}
  getMode(){return this.mode}
}
function load(entry){
  const out=buildSync({entryPoints:[entry],bundle:true,platform:'node',format:'cjs',write:false,external:['obsidian']});
  const orig=Module._load;
  Module._load=function(name,...args){if(name==='obsidian')return {Modal,Setting,MarkdownView:View,
    Notice:class{constructor(text){notices.push(text)}},getLanguage:()=> 'en'};return orig.call(this,name,...args)};
  const mod=new Module(entry,module);
  try{mod._compile(out.outputFiles[0].text,entry)}finally{Module._load=orig}
  return mod.exports;
}
const {planCleaningBatch,selectCleaningBatch,validCleaningBatch}=load('src/web-links/cleaner/batch-plan.ts');
const {previewSegments}=load('src/web-links/cleaner/preview-row.ts');
for(const [before,after] of [
  ['https://example.com/a?utm_a=x&id=42#part','https://example.com/a?id=42#part'],
  ['https://example.com/a?id=42&utm_a=x#part','https://example.com/a?id=42#part'],
  ['https://example.com/a?utm_a=x&utm_b=y&id=42&utm_c=z&q=a%20b#part','https://example.com/a?id=42&q=a%20b#part'],
  ['https://example.com/a?utm_a=x&utm_a=y#part','https://example.com/a#part'],
  ['https://example.com/a?id=1&id=1&%75tm_a=x&q=a+b','https://example.com/a?id=1&id=1&q=a+b'],
  ['https://example.com/a?utm_a=x&id=42&utm_a=x','https://example.com/a?id=42']
]){
  const segments=previewSegments(before,after);
  assert.equal(segments.map(s=>s.text).join(''),before);
  assert.equal(segments.filter(s=>!s.removed).map(s=>s.text).join(''),after);
  assert.ok(segments.some(s=>s.removed),'Removed fields not highlighted');
}
assert.deepEqual(previewSegments('https://example.com/a?id=1','https://example.com/b?id=1'),
  [{text:'https://example.com/a?id=1',removed:false}]);
const {CurrentCleanerController}=load('src/web-links/cleaner/current.ts');
const A='https://example.com/a?id=42&utm_source=x#part', AC='https://example.com/a?id=42#part';
const B='https://example.org/b?fbclid=x&x=2', BC='https://example.org/b?x=2';
const signed=A.replace('#part','&token=demo#part');
const labeled='[Title](<'+B+'> "Description")';
const labeledClean='[Title](<'+BC+'> "Description")';
const C='https://excluded.example/c?utm_source=x';
const raw=[A,labeled,signed,'`'+A+'`',C,'~~~',''+B,'~~~'].join('\n');
const options=()=>({enabled:true,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:['excluded.example'],customRules:[]});
function apply(text,changes){for(const {edit} of [...changes].reverse())text=text.slice(0,edit.from)+edit.insert+text.slice(edit.to);return text}
{
  const settings=options(),plan=planCleaningBatch(raw,settings);
  assert.deepEqual(plan.map(c=>[c.target.url,c.edit.insert,c.removed]),[[A,AC,['utm_source']],[B,BC,['fbclid']]]);
  assert.equal(apply(raw,selectCleaningBatch(raw,settings,plan,new Set([1]))),raw.replace(labeled,labeledClean));
  assert.equal(apply(raw,selectCleaningBatch(raw,settings,plan,new Set([0,1]))),raw.replace(A,AC).replace(labeled,labeledClean));
  assert.deepEqual(selectCleaningBatch(raw,settings,plan,new Set()),[]);
  assert.equal(selectCleaningBatch(raw,settings,plan,new Set([2])),null);
  assert.equal(selectCleaningBatch(raw,{...settings,disabledBuiltinIds:['tracking']},plan,new Set([0])),null);
  assert.equal(selectCleaningBatch(raw,{...settings,enabled:false},plan,new Set([0])),null);
  assert.equal(validCleaningBatch('prefix '+raw,plan),false);
  assert.equal(validCleaningBatch(raw,[plan[1],plan[0]]),false);
  assert.deepEqual(planCleaningBatch(raw,{...settings,enabled:false}),[]);
  assert.deepEqual(planCleaningBatch(raw,{...settings,excludedDomains:['example.com','example.org','excluded.example']}),[]);
  assert.equal(planCleaningBatch([A,A,A].join('\n'),settings).length,3);
  assert.equal(planCleaningBatch(A+"'",settings).length,0);
  assert.equal(planCleaningBatch('https://example.com/path?utm_a=x#fragment',settings)[0].edit.insert,'https://example.com/path#fragment');
  assert.equal(planCleaningBatch('https://example.com/path?ref=x&id=42',{...settings,customRules:[{id:'custom-1',domains:['example.com'],remove:['ref']}]}).length,1);
}
function fixture(initial=raw){
  let text=initial,busy=false,writes=0,lookup;
  const settings={language:'en',cleaner:options()}, file={path:'fixture.md',extension:'md'},commands={};
  const editor={getValue:()=>text,offsetToPos:offset=>({line:text.slice(0,offset).split('\n').length-1,ch:offset})};
  const view=new View(file,editor),leaves=[{view}];lookup=file;
  const app={vault:{getAbstractFileByPath:()=>lookup},workspace:{getLeavesOfType:()=>leaves}};
  const conversion={get isBusy(){return busy},beginConversion(){assert.equal(busy,false);busy=true;return()=>{busy=false}},
    applyEditor(e,{edits}){assert.equal(e,editor);assert.equal(busy,true);writes++;for(const edit of [...edits].reverse())text=text.slice(0,edit.from)+edit.insert+text.slice(edit.to)}};
  const controller=new CurrentCleanerController(app,()=>settings,conversion);
  controller.register({addCommand:c=>{commands[c.id]=c}});
  const invoke=(checking=false)=>commands['clean-current-note'].editorCheckCallback(checking,editor,view);
  const allSettings=el=>[...el.settings,...el.children.flatMap(allSettings)];
  const control=label=>allSettings(opened.contentEl).flatMap(row=>row.controls).find(c=>c.text===label||c.buttonEl.attrs?.['aria-label']===label);
  const rows=()=>allSettings(opened.contentEl.children.find(el=>el.cls==='linker-cleaner-batch-list'));
  const close=()=>opened?.close();
  notices.length=0;
  return {settings,file,view,editor,leaves,controller,invoke,control,rows,close,
    edit:v=>{text=v},lookup:v=>{lookup=v},busy:v=>{busy=v},
    get isBusy(){return busy},get text(){return text},get writes(){return writes}};
}
const tests=[
  ()=>{const f=fixture();assert.equal(f.invoke(true),true);assert.equal(opened,undefined);assert.equal(f.invoke(),true);
    assert.equal(f.isBusy,true);assert.equal(f.invoke(true),false);assert.equal(f.text,raw);
    assert.equal(f.rows().length,2);assert.equal(f.rows()[0].name,'Line 1');assert.equal(f.rows()[1].name,'Line 2');
    assert.equal(f.control('Select all').disabled,true);
    assert.equal(f.rows()[0].nameEl.children[0].attrs.for,f.rows()[0].controls[0].id);
    assert.notEqual(f.rows()[0].controls[0].id,f.rows()[1].controls[0].id);
    f.rows()[0].controls[0].change(false);assert.equal(f.control('Select all').disabled,false);
    f.control('Apply').click();
    assert.equal(f.text,raw.replace(labeled,labeledClean));assert.equal(f.writes,1);assert.equal(f.isBusy,false);
    assert.match(notices.at(-1),/cleaned 1 links/);},
  ()=>{const f=fixture();f.invoke();f.control('Deselect all').click();assert.equal(f.control('Apply').disabled,true);
    assert.equal(f.control('Deselect all').disabled,true);assert.equal(f.control('Select all').disabled,false);
    f.control('Select all').click();assert.equal(f.control('Apply').disabled,false);
    assert.equal(f.control('Select all').disabled,true);assert.equal(f.control('Deselect all').disabled,false);
    f.control('Cancel').click();assert.equal(f.text,raw);assert.equal(f.writes,0);assert.equal(f.isBusy,false);},
  ()=>{const f=fixture();f.invoke();f.close();assert.equal(f.writes,0);assert.equal(f.isBusy,false);},
  ()=>{const f=fixture();f.settings.cleaner.enabled=false;assert.equal(f.invoke(true),false);assert.equal(f.invoke(),false);assert.equal(f.writes,0);},
  ()=>{const f=fixture();f.invoke();f.settings.cleaner.enabled=false;f.control('Apply').click();assert.equal(f.writes,0);assert.match(notices.at(-1),/disabled/);},
  ()=>{for(const stale of [f=>f.edit(raw+'\nnew text'),f=>f.settings.cleaner.customRules.push({id:'custom-1',domains:[],remove:['id']}),
    f=>f.settings.cleaner.excludedDomains.push('other.example'),f=>f.file.path='new.md',f=>f.lookup({}),
    f=>f.view.mode='preview',f=>f.leaves.push({view:new View(f.file,{})})]){
      const f=fixture();f.invoke();stale(f);f.control('Apply').click();assert.equal(f.writes,0);assert.equal(f.isBusy,false);
      assert.match(notices.at(-1),/changed/);
    }},
  ()=>{const f=fixture();f.invoke();f.controller.dispose();assert.equal(opened,undefined);assert.equal(f.isBusy,false);assert.equal(f.invoke(),false);},
  ()=>{const f=fixture(AC);f.invoke();assert.equal(opened,undefined);assert.equal(f.isBusy,false);assert.equal(f.writes,0);},
  ()=>{const f=fixture(Array(51).fill(A).join('\n'));f.invoke();assert.equal(f.rows().length,50);
    f.control('Deselect all').click();f.control('Next').click();assert.equal(f.rows().length,1);
    f.rows()[0].controls[0].change(true);f.control('Previous').click();assert.equal(f.rows().length,50);
    f.control('Apply').click();assert.equal(f.text,Array(50).fill(A).concat(AC).join('\n'));assert.equal(f.writes,1);}
];
for(const test of tests)test();
console.log('Current cleaner: batch planner, selectable preview, pagination, cancel/stale/lock guards passed ('+tests.length+' controller cases).');
