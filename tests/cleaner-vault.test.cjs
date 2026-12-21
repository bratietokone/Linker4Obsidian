'use strict';
const assert=require('node:assert/strict');
const Module=require('node:module');
const {buildSync}=require('esbuild');
class View {
  constructor(file,editor,mode='source'){this.file=file;this.editor=editor;this.mode=mode}
  getMode(){return this.mode}
}
const original=Module._load;
const out=buildSync({entryPoints:['src/web-links/cleaner/vault-operation.ts'],bundle:true,platform:'node',format:'cjs',write:false,external:['obsidian']});
Module._load=function(name,...args){if(name==='obsidian')return {MarkdownView:View};return original.call(this,name,...args)};
const mod=new Module('vault-cleaner',module);
try{mod._compile(out.outputFiles[0].text,'vault-cleaner.cjs')}finally{Module._load=original}
const {scanVaultCleaning,applyVaultCleaning}=mod.exports;
const A='https://example.com/a?id=42&utm_source=fixture#part', AC='https://example.com/a?id=42#part';
const B='[Label](<https://example.org/b?fbclid=x&x=2> "Title")', BC='[Label](<https://example.org/b?x=2> "Title")';
const signed=A.replace('#part','&token=demo#part');
const raw=[A,B,signed,'`'+A+'`'].join('\n');
const options=()=>({enabled:true,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]});
function fixture(){
  const files=[],contents=new Map(),leaves=[],writes=[],transactions=[];
  const settings=options();let running=true,beforeRead,beforeProcess,readError,processError;
  const app={vault:{
    getAbstractFileByPath:path=>files.find(f=>f.path===path)||null,
    read:async file=>{if(readError===file)throw Error('fixture read failure');beforeRead?.(file);return contents.get(file)},
    process:async(file,fn)=>{if(processError===file)throw Error('fixture process failure');beforeProcess?.(file);const result=fn(contents.get(file));contents.set(file,result);writes.push(file.path)}
  },workspace:{getLeavesOfType:()=>leaves}};
  const add=(path,text=raw)=>{const file={path,extension:'md'};files.push(file);contents.set(file,text);return file};
  const open=(file,text=contents.get(file),mode='source')=>{const editor={text,getValue(){return this.text}};const view=new View(file,editor,mode);leaves.push({view});return editor};
  const scan=()=>scanVaultCleaning(app,files,settings,()=>running,()=>{});
  const apply=(notes,selection)=>applyVaultCleaning(app,notes,selection,settings,()=>running,(editor,edits)=>{
    transactions.push(edits);
    for(const edit of [...edits].reverse())editor.text=editor.text.slice(0,edit.from)+edit.insert+editor.text.slice(edit.to);
  },()=>{});
  const all=notes=>new Map(notes.map((note,index)=>[index,new Set(note.changes.map((_,i)=>i))]));
  return {app,files,contents,leaves,writes,transactions,settings,add,open,scan,apply,all,
    stop:()=>{running=false},beforeRead:fn=>{beforeRead=fn},beforeProcess:fn=>{beforeProcess=fn},
    readError:f=>{readError=f},processError:f=>{processError=f}};
}
const tests=[
  async()=>{const f=fixture();const a=f.add('a.md'),b=f.add('b.md'),c=f.add('c.md',AC);const editor=f.open(a,raw+'\nunsaved');
    const scan=await f.scan();assert.deepEqual(scan.notes.map(n=>n.path),['a.md','b.md']);assert.deepEqual(scan.notes[0].lines,[1,2]);
    assert.ok(!('text' in scan.notes[0]));assert.deepEqual(f.writes,[]);assert.deepEqual(f.transactions,[]);
    const report=await f.apply(scan.notes,new Map([[0,new Set([1])],[1,new Set([0])]]));
    assert.deepEqual(report,{links:2,files:2,issues:[],remaining:0});
    assert.equal(editor.text,raw.replace(B,BC)+'\nunsaved');assert.equal(f.contents.get(a),raw);
    assert.deepEqual(f.transactions.map(t=>t.length),[1]);assert.equal(f.contents.get(b),raw.replace(A,AC));
    assert.equal(f.contents.get(c),AC);assert.deepEqual(f.writes,['b.md']);},
  async()=>{const f=fixture();f.add('a.md');const scan=await f.scan();assert.deepEqual(await f.apply(scan.notes,new Map()),{links:0,files:0,issues:[],remaining:0});assert.deepEqual(f.writes,[]);},
  async()=>{const f=fixture();const a=f.add('a.md'),b=f.add('b.md'),c=f.add('c.md');const scan=await f.scan();
    f.contents.set(a,raw+'\nnew');b.path='renamed.md';
    const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.files,1);assert.equal(report.links,2);
    assert.deepEqual(report.issues,[{path:'a.md',reason:'stale'},{path:'b.md',reason:'stale'}]);assert.deepEqual(f.writes,['c.md']);
    assert.equal(f.contents.get(a),raw+'\nnew');assert.equal(f.contents.get(b),raw);assert.equal(f.contents.get(c),raw.replace(A,AC).replace(B,BC));},
  async()=>{const f=fixture();const a=f.add('a.md');const scan=await f.scan();f.beforeProcess(()=>f.contents.set(a,raw+'\nchanged inside process'));
    const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.files,0);assert.equal(report.issues[0].reason,'stale');assert.deepEqual(f.writes,[]);},
  async()=>{const f=fixture();const a=f.add('a.md');const scan=await f.scan();f.beforeProcess(()=>f.open(a));
    const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.files,0);assert.deepEqual(f.writes,[]);assert.equal(report.issues[0].reason,'stale');},
  async()=>{const f=fixture();const a=f.add('a.md');const b=f.add('b.md');const c=f.add('c.md');f.open(a);f.open(a);f.readError(b);const scan=await f.scan();
    assert.deepEqual(scan.notes.map(n=>n.path),['c.md']);assert.deepEqual(scan.issues,[{path:'a.md',reason:'stale'},{path:'b.md',reason:'error'}]);
    f.processError(c);const report=await f.apply(scan.notes,f.all(scan.notes));assert.deepEqual(report.issues,[{path:'c.md',reason:'error'}]);assert.deepEqual(f.writes,[]);},
  async()=>{const f=fixture();const a=f.add('a.md');f.add('b.md');const scan=await f.scan();f.stop();
    const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.remaining,2);assert.deepEqual(f.writes,[]);},
  async()=>{const f=fixture();const a=f.add('a.md');f.add('b.md');const scan=await f.scan();f.beforeProcess(()=>f.stop());
    const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.remaining,1);assert.equal(report.files,0);assert.deepEqual(f.writes,[]);},
  async()=>{const f=fixture();const a=f.add('a.md');const scan=await f.scan();f.settings.customRules.push({id:'custom-1',domains:[],remove:['id']});
    const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.files,0);assert.equal(report.issues[0].reason,'stale');assert.deepEqual(f.writes,[]);},
  async()=>{const f=fixture();const a=f.add('a.md');const scan=await f.scan();const report=await f.apply(scan.notes,new Map([[0,new Set([99])]]));assert.equal(report.remaining,1);assert.deepEqual(f.writes,[]);},
  async()=>{const f=fixture();const a=f.add('a.md');f.open(a,raw,'preview');const scan=await f.scan();
    const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.files,1);assert.deepEqual(f.writes,['a.md']);assert.deepEqual(f.transactions,[]);},
  async()=>{const f=fixture();const a=f.add('a.md');const scan=await f.scan();f.files.splice(0,1);const replacement=f.add('a.md');const report=await f.apply(scan.notes,f.all(scan.notes));assert.equal(report.files,0);assert.equal(report.issues[0].reason,'stale');assert.equal(f.contents.get(replacement),raw);},
  async()=>{const f=fixture();const a=f.add('a.md');f.beforeRead(()=>f.stop());const scan=await f.scan();assert.deepEqual(scan.notes,[]);assert.deepEqual(f.writes,[]);}
];
(async()=>{for(const test of tests)await test();console.log('Vault cleaner: '+tests.length+' selection, atomicity, stale/race, cancellation and error cases passed.')})().catch(err=>{console.error(err);process.exitCode=1});
