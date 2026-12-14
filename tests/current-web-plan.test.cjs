'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const Module=require('node:module');
const esbuild=require('esbuild');
const result=esbuild.buildSync({entryPoints:[path.join(__dirname,'../src/conversion/current-web-plan.ts')],
  bundle:true,platform:'node',format:'cjs',write:false});
const mod=new Module('current-web-plan',module);
mod._compile(result.outputFiles[0].text,'current-web-plan.cjs');
const {currentOptions,selectedCurrentResult,resolveCurrentTitles}=mod.exports;
const A='https://example.com/a',B='https://example.org/b',YT='https://youtu.be/dQw4w9WgXcQ';
const pathName='fixture.md';
const app={metadataCache:{getFirstLinkpathDest:()=>null}};
const settings={automaticWiki:true,automaticYouTube:true,currentNoteWebTitles:true,
  rules:{markdown:'link',image:'embed',pdf:'embed',video:'embed',audio:'embed',other:'link'},
  additionalEmbedExtensions:'',additionalLinkExtensions:''};
const source='[[a.png]]\n'+YT+'\n'+A+'\n[old]('+B+')\n~~~\n'+B+'\n~~~\nhttp://127.0.0.1/';
const embed='![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';
const opts=()=>currentOptions(source,pathName,app,settings);
const selected=(categories,titleEdits=[])=>({categories,titleEdits,failed:0});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const cases=[
  async()=>{const o=opts();assert.deepEqual(o.counts,{wiki:1,youtube:1,web:1});assert.deepEqual(o.links.map(l=>l.url),[A])},
  async()=>assert.equal(currentOptions(source,pathName,app,{...settings,currentNoteWebTitles:false}).counts.web,0),
  async()=>assert.deepEqual(currentOptions(source,pathName,app,{...settings,automaticYouTube:false}).links.map(l=>l.url),[YT,A]),
  async()=>{const o=opts();const fetched=await resolveCurrentTitles(o.links,{getTitle:async()=> 'Title'},()=>true,()=>{});
    const result=selectedCurrentResult(source,pathName,app,settings,{categories:{wiki:true,youtube:true,web:true},...fetched});
    assert.equal(result.changes,3);assert.equal(result.text,source.replace('[[a.png]]','![[a.png]]').replace(YT,embed).replace(A,'[Title]('+A+')'));
    assert.equal(result.edits.length,3)},
  async()=>{const result=selectedCurrentResult(source,pathName,app,settings,selected({wiki:false,youtube:true,web:false}));
    assert.equal(result.text,source.replace(YT,embed));assert.equal(result.changes,1)},
  async()=>{const o=opts();const fetched=await resolveCurrentTitles(o.links,{getTitle:async()=>null},()=>true,()=>{});
    assert.deepEqual(fetched,{titleEdits:[],failed:1});
    assert.equal(selectedCurrentResult(source,pathName,app,settings,{categories:{wiki:false,youtube:false,web:true},...fetched}).text,source)},
  async()=>{const text=[A,B,A,B].join('\n'),o=currentOptions(text,pathName,app,settings);
    const calls=[],waits=[],progress=[];
    const pending=resolveCurrentTitles(o.links,{getTitle:url=>{calls.push(url);return new Promise(resolve=>waits.push(resolve))}},
      ()=>true,(done,total)=>progress.push([done,total]));
    assert.equal(calls.length,3);waits[1]('B');await tick();assert.equal(calls.length,4);
    waits[0]('A');waits[2](null);waits[3]('B');const result=await pending;
    assert.equal(result.failed,1);assert.equal(result.titleEdits.length,3);
    assert.deepEqual(progress,[[1,4],[2,4],[3,4],[4,4]]);
    assert.equal(selectedCurrentResult(text,pathName,app,settings,{categories:{wiki:false,youtube:false,web:true},...result}).text,
      '[A]('+A+')\n[B]('+B+')\n'+A+'\n[B]('+B+')')},
  async()=>{const text=[A,B,A,B].join('\n'),o=currentOptions(text,pathName,app,settings);
    let active=true;const waits=[];const pending=resolveCurrentTitles(o.links,{getTitle:()=>new Promise(resolve=>waits.push(resolve))},()=>active,()=>{});
    assert.equal(waits.length,3);active=false;for(const done of waits)done('Late');
    assert.deepEqual(await pending,{titleEdits:[],failed:0});assert.equal(waits.length,3)},
  async()=>{const fetched=await resolveCurrentTitles(opts().links,{getTitle:async()=>{throw Error('fixture')}},()=>true,()=>{});
    assert.deepEqual(fetched,{titleEdits:[],failed:1})},
  async()=>{assert.throws(()=>selectedCurrentResult(source,pathName,app,settings,selected({wiki:false,youtube:true,web:true},
    [{from:source.indexOf(YT),to:source.indexOf(YT)+YT.length,insert:'conflict'}])),/Overlapping/)}
];
(async()=>{for(const [i,test] of cases.entries()){try{await test()}catch(error){console.error('Current note title case '+(i+1)+' failed');throw error}}
  console.log('Current note title planning: '+cases.length+' cases passed.')})().catch(error=>{console.error(error);process.exitCode=1});
