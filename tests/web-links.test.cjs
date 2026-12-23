'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const esbuild = require('esbuild');

function load(name) {
  const result = esbuild.buildSync({
    entryPoints: [path.join(__dirname, '../src/web-links/' + name + '.ts')],
    bundle: true, platform: 'node', format: 'cjs', write: false
  });
  const isolated = new Module('web-links-' + name, module);
  isolated._compile(result.outputFiles[0].text, 'web-links-' + name + '.cjs');
  return isolated.exports;
}
const { collectWebLinks, collectLabeledWebLinks, parseWebUrl } = load('candidates');
const { formatWebLink, formatWebLabel, normalizeWebTitle } = load('format');
const urls = (text, touched) => collectWebLinks(text, touched).map(link => link.url);
const a = 'https://example.com/a';
const b = 'https://example.org/b';
const cases = [
  () => {
    const text='😀 [custom](<'+a+'> "description") '+b;
    const [link]=collectLabeledWebLinks(text);
    assert.equal(link.url,a);assert.equal(text.slice(link.from,link.to),'[custom](<'+a+'> "description")');
    assert.equal(text.slice(link.labelFrom,link.labelTo),'custom');
    assert.deepEqual(urls(text),[b]);
  },
  () => {
    const text='[escaped \\] label](https://example.com/a(b))';
    const [link]=collectLabeledWebLinks(text);
    assert.equal(link.url,'https://example.com/a(b)');
    assert.equal(text.slice(link.labelFrom,link.labelTo),'escaped \\] label');
  },
  () => {
    const text='![]('+a+') ![image]('+a+') [['+a+']] [wiki][ref] [local](file:///tmp/x)';
    assert.deepEqual(collectLabeledWebLinks(text),[]);
  },
  () => assert.deepEqual(collectLabeledWebLinks('~~~\n[code]('+a+')\n~~~\n%% [comment]('+a+') %%'),[]),
  () => assert.deepEqual(collectLabeledWebLinks('[broken](https://example.com/a(b)'),[]),
  () => assert.deepEqual(collectLabeledWebLinks('[label](https://example.com/a "unterminated)'),[]),
  () => assert.equal(formatWebLabel(' Title [x] '),'Title \\[x\\]'),
  () => assert.deepEqual(urls(a), [a]),
  () => assert.deepEqual(urls('Intro: ' + a + '\n- ' + b), [a,b]),
  () => assert.deepEqual(urls('See (' + a + '), then ' + b + '.'), [a,b]),
  () => assert.deepEqual(urls('https://example.com/wiki/Foo_(bar).'), ['https://example.com/wiki/Foo_(bar)']),
  () => assert.deepEqual(urls('<'+a+'>'), [a]),
  () => assert.deepEqual(urls('[custom]('+a+') '+b), [b]),
  () => assert.deepEqual(urls('[['+a+'|alias]] '+b), [b]),
  () => assert.deepEqual(urls('![]('+a+') '+b), [b]),
  () => assert.deepEqual(urls('[nested [label]](<'+a+'> "title") '+b), [b]),
  () => assert.deepEqual(urls('[ref]: '+a+'\n'+b), [b]),
  () => assert.deepEqual(urls('---\nurl: '+a+'\n---\n'+b), [b]),
  () => assert.deepEqual(urls('~~~md\n'+a+'\n~~~\n'+b), [b]),
  () => assert.deepEqual(urls('    '+a+'\n'+b), [b]),
  () => assert.deepEqual(urls('\x60'+a+'\x60 '+b), [b]),
  () => assert.deepEqual(urls('%% '+a+' %%\n'+b), [b]),
  () => assert.deepEqual(urls('<!-- '+a+' -->\n'+b), [b]),
  () => assert.deepEqual(urls('<a href="'+a+'">label</a>\n'+b), [b]),
  () => assert.deepEqual(urls('<div>\n'+a+'\n</div>\n\n'+b), [b]),
  () => assert.deepEqual(urls('file:///tmp/test.md\nftp://example.com\n'+b), [b]),
  () => assert.deepEqual(urls('prefixhttps://example.com '+b), [b]),
  () => assert.deepEqual(urls('https://name:secret@example.com '+b), [b]),
  () => assert.deepEqual(urls(a+'\n'+b,{from:a.length+1,to:a.length+1+b.length}), [b]),
  () => assert.deepEqual(urls(a,{from:1,to:a.length}), []),
  () => assert.deepEqual(urls(a,{from:0,to:a.length-1}), []),
  () => {
    const text='😀 <'+a+'>\r\n'+b;
    for(const link of collectWebLinks(text)) assert.equal(text.slice(link.from,link.to),link.source);
    assert.deepEqual(urls(text),[a,b]);
  },
  () => assert.deepEqual(urls('https://example.com/path[ambiguous] '+b),[b]),
  () => assert.equal(parseWebUrl('javascript:alert(1)'),null),
  () => assert.equal(parseWebUrl('https://user@example.com'),null),
  () => assert.equal(parseWebUrl('https://example.com/a b'),null),
  () => assert.equal(parseWebUrl('https://example.com/a\\b'),null),
  () => assert.equal(normalizeWebTitle(' \tTitle\r\n name \u202e '),'Title name'),
  () => {
    // All raw ASCII control characters must be rejected before URL
    // normalization. C1 is kept as before; percent escapes are not decoded.
    for (let cp=0;cp<=0x9f;cp++) {
      const ch=String.fromCharCode(cp);
      const raw=a+ch+'b';
      const rejected=/[\s<>"\\|\u0000-\u001f\u007f]/u.test(raw);
      const expected=rejected?null:new URL(raw).href;
      assert.equal(parseWebUrl(raw)?.href??null,expected,'URL U+'+cp.toString(16));
    }
    for (const escape of ['%00','%09','%0A','%1F','%7F','%85','%9F'])
      assert.equal(parseWebUrl(a+escape)?.href,a+escape);
    for (const ch of ['\u00a0','\u1680','\u2000','\u2028','\u2029','\u202f','\u3000','\ufeff'])
      assert.equal(parseWebUrl(a+ch+'b'),null);
    assert.equal(parseWebUrl(a+'中文😀')?.href,new URL(a+'中文😀').href);
  },
  () => {
    // Compare every BMP code unit with the previous exact normalization
    // policy; also check supplementary characters and mixed whitespace runs.
    const previous=value=>value.replace(/[\u0000-\u001f\u007f-\u009f\s]+/gu,' ')
      .replace(/[\u202a-\u202e\u2066-\u2069]/g,'').trim();
    for(let cp=0;cp<=0xffff;cp++){
      const input=' A'+String.fromCharCode(cp)+'B ';
      assert.equal(normalizeWebTitle(input),previous(input),'Title U+'+cp.toString(16));
    }
    const mixed=' \u0000\u0085\u009f\u00a0 A\u202e\t\n😀\u2066 中文 \u007f ';
    assert.equal(normalizeWebTitle(mixed),previous(mixed));
    assert.equal(normalizeWebTitle('\u0000\u0085\u009f'),'');
  },
  () => assert.equal(formatWebLink(a,'Title'), '[Title]('+a+')'),
  () => assert.equal(formatWebLink(a,'[x] *y* <tag> |'), '[\\[x\\] \\*y\\* \\<tag\\> \\|]('+a+')'),
  () => assert.equal(formatWebLink('https://example.com/a(b)','Title'),'[Title](<https://example.com/a(b)>)'),
  () => assert.equal(formatWebLink(a,' \n '),null),
  () => assert.equal(formatWebLink('file:///tmp/a','Title'),null)
];
for (const [i, test] of cases.entries()) {
  try { test(); } catch (error) { console.error('Web-link case '+(i+1)+' failed'); throw error; }
}
console.log('Web-link discovery and formatting: '+cases.length+' cases passed.');
