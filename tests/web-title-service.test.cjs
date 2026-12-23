'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');
function load(name) {
  const out = esbuild.buildSync({entryPoints:[path.join(__dirname,'../src/web-links/'+name+'.ts')],
    bundle:true,platform:'node',format:'cjs',write:false});
  const mod = new Module('title-'+name,module);
  mod._compile(out.outputFiles[0].text,'title-'+name+'.cjs');
  return mod.exports;
}
const {titleRequestUrl} = load('network-policy');
const {WebTitleService} = load('service');
const {extractWebTitle} = load('extract');
const A='https://example.com/a', B='https://example.com/b', C='https://example.com/c', D='https://example.com/d';
const response=(text='Title',status=200,type='text/html; charset=utf-8',size=10)=>({
  status,headers:{'Content-Type':type},arrayBuffer:new ArrayBuffer(size),text
});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
// Mirror the browser timer's numeric handle and assert that the service
// cancels the very handle that it obtained from window.
const timers=new Map();let nextTimer=0;
global.window={
  setTimeout(callback,delay){
    const id=++nextTimer;
    timers.set(id,setTimeout(callback,delay));
    return id;
  },
  clearTimeout(id){
    assert.ok(timers.has(id),'Unknown browser timer');
    clearTimeout(timers.get(id));timers.delete(id);
  }
};
const cases=[
  async()=>assert.equal(titleRequestUrl(A+'#section'),A),
  async()=>assert.equal(titleRequestUrl('HTTPS://EXAMPLE.COM:443/a'),A),
  async()=>{for(const url of ['http://localhost','http://foo.localhost.','http://host.local','http://server.lan',
    'http://host.internal','http://host.home.arpa','http://intranet','http://127.1','http://0x7f000001',
    'http://[::1]','http://192.168.1.1','http://8.8.8.8','http://user:pass@example.com',
    'file:///tmp/x','ftp://example.com','http://example.com\\@localhost'])
    assert.equal(titleRequestUrl(url),null,url)},
  async()=>{let calls=0;const s=new WebTitleService(async()=>{calls++;return response()},x=>x);
    try{assert.equal(await s.getTitle('http://localhost'),null);assert.equal(calls,0)}finally{s.dispose()}},
  async()=>{let calls=0;const s=new WebTitleService(async()=>{calls++;return response(' \n A  title ')},x=>x);
    try{assert.equal(await s.getTitle(A),'A title');assert.equal(await s.getTitle(A+'#part'),'A title');assert.equal(calls,1);
      assert.equal(await s.getTitle(A,true),'A title');assert.equal(calls,2)}finally{s.dispose()}},
  async()=>{let now=0,calls=0;const s=new WebTitleService(async()=>response('T'+(++calls)),x=>x,{cacheTtlMs:10,cacheEntries:2},()=>now);
    try{assert.equal(await s.getTitle(A),'T1');now=11;assert.equal(await s.getTitle(A),'T2');
      await s.getTitle(B);await s.getTitle(A);await s.getTitle(C);assert.equal(await s.getTitle(A),'T2');
      assert.equal(await s.getTitle(B),'T5')}finally{s.dispose()}},
  async()=>{let calls=0;const d=deferred();const s=new WebTitleService(()=>{calls++;return d.promise},x=>x);
    try{const a=s.getTitle(A),b=s.getTitle(A+'#fragment',true);assert.equal(a,b);assert.equal(calls,1);
      d.resolve(response());assert.deepEqual(await Promise.all([a,b]),['Title','Title'])}finally{s.dispose()}},
  async()=>{for(const r of [response('No',404),response('No',302),response('No',200,'application/pdf'),
    response('No',200,'text/html',11),response('  ')]){const s=new WebTitleService(async()=>r,x=>x,{maxResponseBytes:10});
      try{assert.equal(await s.getTitle(A),null)}finally{s.dispose()}}},
  async()=>{let calls=0;const s=new WebTitleService(async()=>{calls++;throw Error('network')},x=>x);
    try{assert.equal(await s.getTitle(A),null);assert.equal(await s.getTitle(A),null);assert.equal(calls,2)}finally{s.dispose()}},
  async()=>{let parsed=0;const r=response('No',200,'text/html',11);
    Object.defineProperty(r,'text',{get(){throw Error('Oversized response accessed')}});
    const s=new WebTitleService(async()=>r,()=>{parsed++;return 'Bad'},{maxResponseBytes:10});
    try{assert.equal(await s.getTitle(A),null);assert.equal(parsed,0)}finally{s.dispose()}},
  async()=>{const calls=[];const waits=[deferred(),deferred(),deferred(),deferred()];
    const s=new WebTitleService(url=>{calls.push(url);return waits[calls.length-1].promise},x=>x,{concurrency:3});
    try{const jobs=[A,B,C,D].map(url=>s.getTitle(url));assert.deepEqual(calls,[A,B,C]);
      waits[1].resolve(response('B'));assert.equal(await jobs[1],'B');assert.deepEqual(calls,[A,B,C,D]);
      waits[0].resolve(response('A'));waits[2].resolve(response('C'));waits[3].resolve(response('D'));
      assert.deepEqual(await Promise.all(jobs),['A','B','C','D'])}finally{s.dispose()}},
  async()=>{const calls=[];const d=deferred();
    const s=new WebTitleService(url=>{calls.push(url);return url===A?d.promise:Promise.resolve(response('B'))},x=>x,{concurrency:1,timeoutMs:15});
    try{const a=s.getTitle(A),b=s.getTitle(B);assert.deepEqual(await Promise.all([a,b]),[null,null]);
      assert.deepEqual(calls,[A]);assert.equal(await s.getTitle(C),null);assert.equal(await s.getTitle(A),null);
      d.resolve(response('Too late'));await d.promise;await Promise.resolve();
      assert.equal(await s.getTitle(B),'B');assert.deepEqual(calls,[A,B])}finally{s.dispose()}},
  async()=>{const d=deferred();let calls=0,parsed=0;
    const s=new WebTitleService(()=>{calls++;return d.promise},x=>{parsed++;return x},{concurrency:1});
    const a=s.getTitle(A),b=s.getTitle(B);s.dispose();assert.deepEqual(await Promise.all([a,b]),[null,null]);
    d.resolve(response());await d.promise;await Promise.resolve();assert.equal(parsed,0);
    assert.equal(await s.getTitle(C),null);assert.equal(calls,1)},
  async()=>{const s=new WebTitleService(async()=>response(),()=>{throw Error('parser')});
    try{assert.equal(await s.getTitle(A),null)}finally{s.dispose()}},
  async()=>{assert.throws(()=>new WebTitleService(async()=>response(),x=>x,{concurrency:0}),/limits/)},
  // The actual inert HTML parser will be tested in real Obsidian. This mock
  // checks extraction precedence and normalization, not browser parsing.
  async()=>{let input;
    const mock=(title,metas)=>({set innerHTML(value){input=value},content:{
      querySelector:()=>title===null?null:{textContent:title},
      querySelectorAll:()=>metas.map(attrs=>({getAttribute:key=>attrs[key]??null}))
    }});
    const previous=global.createEl;
    try{
      global.createEl=tag=>{assert.equal(tag,'template');return mock('  Page\n Title ',[{property:'og:title',content:'OG'}])};
      assert.equal(extractWebTitle('<title>fixture</title>'),'Page Title');assert.equal(input,'<title>fixture</title>');
      global.createEl=()=>mock(' ',[{name:'twitter:title',content:'Twitter'},{property:'OG:TITLE',content:' Open   Graph '}]);
      assert.equal(extractWebTitle('fixture'),'Open Graph');
      global.createEl=()=>mock(null,[{name:'og:title',content:' '},{name:'twitter:title',content:'Twitter'}]);
      assert.equal(extractWebTitle('fixture'),'Twitter');
      global.createEl=()=>mock(null,[]);
      assert.equal(extractWebTitle('fixture'),null);
    }finally{if(previous===undefined)delete global.createEl;else global.createEl=previous}
  }
];
(async()=>{for(const [i,test] of cases.entries()){try{await test()}catch(error){console.error('Title service case '+(i+1)+' failed');throw error}}
  assert.equal(timers.size,0,'Browser timers leaked');
  console.log('Title request policy, service and extraction: '+cases.length+' cases passed.')
})().catch(error=>{console.error(error);process.exitCode=1});
