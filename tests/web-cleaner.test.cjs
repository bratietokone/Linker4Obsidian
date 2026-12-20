'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');
function loadSource(source) {
 const result = esbuild.buildSync({entryPoints:[path.join(__dirname,'../src',source)],bundle:true,platform:'node',format:'cjs',write:false});
 const isolated = new Module(source, module);
 isolated._compile(result.outputFiles[0].text,source+'.cjs');
 return isolated.exports;
}
const {cleanWebUrl: clean} = loadSource('web-links/cleaner/clean.ts');
const a = 'https://example.com/a';
const cases = [
 [a+'?utm_source=x', a],
 [a+'?id=42&utm_medium=x#chapter', a+'?id=42#chapter'],
 [a+'?q=a%20b&fbclid=x&q=a+b&empty=', a+'?q=a%20b&q=a+b&empty='],
 [a+'?UTM_SOURCE=x&%66bclid=y', a],
 [a+'?ref=x&source=y&id=2', a+'?ref=x&source=y&id=2'],
 ['https://youtu.be/abc?t=120&si=x','https://youtu.be/abc?t=120'],
 ['https://www.youtube.com/watch?v=abc&si=x','https://www.youtube.com/watch?v=abc'],
 ['https://youtube.com.example.org/?si=x','https://youtube.com.example.org/?si=x'],
 [a+'?utm_source=x&X-Amz-Signature=y',a+'?utm_source=x&X-Amz-Signature=y'],
 [a+'?utm_source=x&token=y',a+'?utm_source=x&token=y'],
 [a+'?utm_source=x&%73ig=y',a+'?utm_source=x&%73ig=y'],
 [a+'?utm_source=x&bad=%ZZ',a+'?utm_source=x&bad=%ZZ'],
 [a+'?utm_source=x;id=2',a+'?utm_source=x;id=2'],
 [a+'?utm_source=x&&id=2',a+'?utm_source=x&&id=2'],
 [a+'#?utm_source=x',a+'#?utm_source=x'],
 ['file:///tmp/a?utm_source=x','file:///tmp/a?utm_source=x'],
 ['https://user:pass@example.com/?utm_source=x','https://user:pass@example.com/?utm_source=x'],
 ['HTTPS://EXAMPLE.COM:443/a%2Fb?utm_source=x&x=%2f#Z','HTTPS://EXAMPLE.COM:443/a%2Fb?x=%2f#Z'],
 [a+'?utm_source=x',a+'?utm_source=x',{disabledBuiltinIds:['tracking']}],
 [a+'?utm_source=x',a+'?utm_source=x',{excludedDomains:['example.com']}],
 [a+'?utm_source=x&ref=y',a+'?utm_source=x',{customRules:[{id:'custom',domains:['example.com'],remove:['ref'],keep:['utm_source']}]}],
 [a+'?token=x&utm_source=y',a+'?token=x&utm_source=y',{customRules:[{id:'custom',domains:[],remove:['token']}]}],
 [a+'?id=x',a+'?id=x',{customRules:[{id:'custom',domains:[],remove:['*']}]}],
];
for (const [source, expected, options] of cases) {
 const actual=clean(source,options);
 assert.equal(actual.url,expected,source);
 assert.equal(clean(actual.url,options).url,expected,'idempotence');
}
assert.deepEqual(clean(a+'?utm_source=x&fbclid=y').removed,['utm_source','fbclid']);
assert.equal(clean(a+'?token=x').status,'protected');
assert.equal(clean(a+'?utm_source=x',{excludedDomains:['example.com']}).status,'excluded');
console.log('Web cleaner: '+cases.length+' URL cases and status checks passed.');


const {validateCleanerField, validateCleanerDraft} = loadSource('web-links/cleaner/validation.ts');
const {parseList, validDomain, validPattern} = loadSource('web-links/cleaner/settings.ts');
const {TRANSLATIONS} = loadSource('locales/index.ts');

const domains = [
 ['123','cleanerDomainInvalid'],
 ['HTTPS://example.COM','cleanerDomainProtocol'],
 ['example.com/page','cleanerDomainPath'],
 ['example.com?ref=1','cleanerDomainPath'],
 ['example.com#fragment','cleanerDomainPath'],
 ['*.example.com','cleanerDomainWildcard'],
 ['*','cleanerDomainWildcard'],
 ['example.com:443','cleanerDomainPort'],
 ['-example.com','cleanerDomainInvalid'],
];
const patterns = [
 ['*','cleanerPatternAll'],
 ['ref=123','cleanerPatternValue'],
 ['?ref','cleanerPatternValue'],
 ['ref&foo','cleanerPatternValue'],
 ['*utm','cleanerPatternWildcard'],
 ['utm**','cleanerPatternWildcard'],
 ['utm_*_source','cleanerPatternWildcard'],
 ['my param','cleanerPatternInvalid'],
 ['a/b','cleanerPatternInvalid'],
];
for (const [kind, samples] of [['domain',domains],['pattern',patterns]]) {
 for (const [value, code] of samples) {
  assert.deepEqual(validateCleanerField(value,kind).issues,[{value,code}]);
  for (const locale of Object.values(TRANSLATIONS)) assert.ok(locale[code],code);
 }
}
for (const locale of Object.values(TRANSLATIONS)) assert.ok(locale.cleanerRuleRequired);
assert.deepEqual(validateCleanerField('Example.COM, 123, HTTPS://example.COM, 123, https://example.com','domain'),{
 values:['example.com','123','https://example.com'],
 issues:[{value:'123',code:'cleanerDomainInvalid'},{value:'HTTPS://example.COM',code:'cleanerDomainProtocol'}],
});
assert.deepEqual(validateCleanerDraft('custom-1',' EXAMPLE.org, example.org ','123, Ref, ref, campaign_*',' ID ').rule,
 {id:'custom-1',domains:['example.org'],remove:['123','ref','campaign_*'],keep:['id']});
assert.deepEqual(validateCleanerDraft('custom-1','','','id').rule,{id:'custom-1',domains:[],remove:[],keep:['id']});
assert.equal(validateCleanerDraft('custom-1','example.org',' , ',' ').empty,true);
assert.equal(validateCleanerDraft('custom-1','example.org',' , ',' ').rule,null);
assert.equal(validateCleanerDraft('custom-1','123','123','').rule,null);

// These are UI diagnostics, not a new domain/pattern grammar.
const domainInputs = ['',', ,','EXAMPLE.org, sub.example.org','127.0.0.1','xn--e1afmkfd.xn--p1ai','example.com.',
 'example.com, 123',...domains.map(([value])=>value)];
const patternInputs = ['',', ,','123','com','UTM_*, ref','_.*','a~b-c_1','ref=1, valid',...patterns.map(([value])=>value)];
for (const domain of domainInputs) for (const remove of patternInputs) for (const keep of patternInputs) {
 const d=parseList(domain), r=parseList(remove), k=parseList(keep);
 const expected=d.every(validDomain)&&r.every(validPattern)&&k.every(validPattern)&&(r.length||k.length)
  ? {id:'custom-1',domains:d,remove:r,keep:k} : null;
 assert.deepEqual(validateCleanerDraft('custom-1',domain,remove,keep).rule,expected);
}
console.log('Cleaner validation: '+(domains.length+patterns.length)+' diagnostics and '+(domainInputs.length*patternInputs.length**2)+' draft grammar parity cases passed.');

const {findCleanerTarget, planManualCleaning} = loadSource('web-links/cleaner/manual-plan.ts');
const {normalizeCleanerSettings} = loadSource('web-links/cleaner/settings.ts');
const enabled = normalizeCleanerSettings({enabled:true});
const tracked = a+'?id=42&utm_source=fixture&fbclid=demo#section';
const cleaned = a+'?id=42#section';
const manualCases = [
 ['Before '+tracked+' after', 'Before '+cleaned+' after', 9],
 ['('+tracked+').', '('+cleaned+').', 3],
 ['<'+tracked+'>', '<'+cleaned+'>', 0],
 ['[A title]('+tracked+')','[A title]('+cleaned+')',3],
 ['[A title](  <'+tracked+'> "description")','[A title](  <'+cleaned+'> "description")',3],
 ['['+tracked+']('+tracked+' "'+tracked+'")',
  '['+tracked+']('+cleaned+' "'+tracked+'")',3],
 ['[A](\t'+tracked+" 'description')",'[A](\t'+cleaned+" 'description')",0],
 ['First '+tracked+'\nSecond '+tracked,'First '+tracked+'\nSecond '+cleaned,tracked.length+15],
 ['['+a+']('+a+'?q=a%20b&fbclid=x&q=a+b&empty=#Z)', '['+a+']('+a+'?q=a%20b&q=a+b&empty=#Z)',1],
];
for (const [source, expected, cursor] of manualCases) {
 const target=findCleanerTarget(source,{from:cursor,to:cursor});
 assert.ok(target,source);
 const plan=planManualCleaning(source,target,enabled);
 assert.equal(plan.status,'cleaned',source);
 const {from,to,insert}=plan.edit;
 assert.equal(source.slice(from,to),target.url);
 assert.equal(source.slice(0,from)+insert+source.slice(to),expected);
}
const labeled='[Title](<'+tracked+'> "description")';
assert.equal(findCleanerTarget(labeled,{from:0,to:labeled.length}).url,tracked);
assert.equal(findCleanerTarget(tracked+' '+tracked,{from:0,to:tracked.length*2+1}),null);
assert.equal(findCleanerTarget('prefix '+tracked,{from:0,to:9}),null);
for (const source of [
 '`'+tracked+'`', '~~~\n'+tracked+'\n~~~', '---\nu: '+tracked+'\n---',
 '%% '+tracked+' %%', '<!-- '+tracked+' -->', '[ref]: '+tracked, '![image]('+tracked+')',
 '[[ '+tracked+' ]]', '<a href="'+tracked+'">label</a>', 'file:///tmp/file?utm_source=x',
 'https://user:pass@example.com/?utm_source=x', a+"?utm_source=x&ref='y'&token=secret",
]) {
 const cursor=source.indexOf('://')+3;
 assert.equal(findCleanerTarget(source,{from:cursor,to:cursor}),null,source);
}
function status(source,settings=enabled) {
 const target=findCleanerTarget(source,{from:1,to:1});
 assert.ok(target,source);
 return planManualCleaning(source,target,settings).status;
}
assert.equal(status(tracked,{...enabled,enabled:false}),'disabled');
assert.equal(status(tracked,{...enabled,disabledBuiltinIds:['tracking']}),'unchanged');
assert.equal(status(tracked,{...enabled,excludedDomains:['example.com']}),'excluded');
assert.equal(status(a+'?utm_source=x&token=y'),'protected');
assert.equal(status(a+'?utm_source=x&bad=%ZZ'),'protected');
assert.equal(status('[Label]('+a+'?utm_source=(&id=))'),'protected');
assert.equal(status(a+'?id=end.&utm_source=x'),'protected');
const ruleSettings={...enabled,customRules:[{id:'custom-1',domains:['example.com'],remove:['ref'],keep:['utm_source']}]};
const custom=a+'?ref=x&utm_source=y';
const customTarget=findCleanerTarget(custom,{from:0,to:custom.length});
assert.equal(planManualCleaning(custom,customTarget,ruleSettings).edit.insert,a+'?utm_source=y');
assert.equal(planManualCleaning(custom+' changed',customTarget,ruleSettings).status,'cleaned');
assert.equal(planManualCleaning('x'+custom,customTarget,ruleSettings).status,'stale');
console.log('Manual cleaning: exact destination edits, syntax guards, selection and rule checks passed.');
