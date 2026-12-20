'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
execFileSync('node', [path.join(__dirname, '..', 'scripts', 'build.cjs')], { stdio: 'inherit' });
const load = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'obsidian') return { App: class {}, Editor: class {}, MarkdownView: class {}, Modal: class {}, Notice: class {}, Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, TFile: class {}, getLanguage: () => 'en' };
  if (request === '@codemirror/view') return { EditorView: class {} };
  return load.call(this, request, parent, isMain);
};
const { __test } = require('../main.js');
Module._load = load;
const defaults = {
  language: 'auto',
  automaticWiki: true, automaticYouTube: true, pasteYouTube: true,
  rules: { markdown: 'link', image: 'embed', pdf: 'embed', video: 'embed', audio: 'embed', other: 'link' },
  additionalEmbedExtensions: '', additionalLinkExtensions: ''
};
const app = { metadataCache: { getFirstLinkpathDest: target => {
  if (target === 'Notes/My note') return {extension:'md'};
  if (target === 'pic') return {extension:'png'};
  return null;
}}};
const transform = (text, s = defaults, touch) => __test.transformText(text, 'Inbox/test.md', app, s, touch);
function eq(input, expected, s = defaults, touch) {
  const outcome = transform(input, s, touch);
  assert.equal(outcome.text, expected, '\nInput: ' + JSON.stringify(input));
  return outcome;
}
const tests = [
  () => {
    const normalize = value => __test.normalizeSettings(value).cleaner;
    assert.deepEqual(normalize(null), {enabled:false,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]});
    const valid = {id:'custom-1',domains:['EXAMPLE.COM'],remove:['ref'],keep:['utm_*']};
    const settings = normalize({cleaner:{enabled:true,disabledBuiltinIds:['tracking','unknown'],excludedDomains:['EXAMPLE.COM','https://bad'],customRules:[valid,{...valid,id:'custom-2',domains:['bad domain']},valid]}});
    assert.deepEqual(settings,{enabled:true,cleanOnPaste:false,disabledBuiltinIds:['tracking'],excludedDomains:['example.com'],customRules:[{...valid,domains:['example.com']}]});
    assert.deepEqual(normalize({cleaner:settings}),settings);
    assert.equal(normalize({cleaner:{enabled:'true',cleanOnPaste:'true'}}).enabled,false);
    assert.equal(normalize({cleaner:{cleanOnPaste:'true'}}).cleanOnPaste,false);
    assert.equal(normalize({cleaner:{cleanOnPaste:true}}).cleanOnPaste,true);
    settings.disabledBuiltinIds.push('youtube-share');
    assert.deepEqual(normalize(null).disabledBuiltinIds,[]);
  },
  // The domain transformer must load without Obsidian or Electron.
  () => {
    const esbuild = require('esbuild');
    const output = esbuild.buildSync({
      entryPoints: [path.join(__dirname, '../src/conversion/transform.ts')],
      bundle: true, platform: 'node', format: 'cjs', write: false, metafile: true
    });
    assert.equal(Object.keys(output.metafile.inputs).some(name =>
      name.includes('node_modules/') || name.endsWith('src/main.ts') ||
      name.endsWith('src/externalLinks.ts')), false);
    const isolated = new Module('linker-domain-fixture', module);
    isolated._compile(output.outputFiles[0].text, 'linker-domain-fixture.cjs');
    const result = isolated.exports.transformText('[[x.png]]', 'fixture.md', app, defaults);
    assert.deepEqual(result, {text:'![[x.png]]',changes:1,edits:[{from:0,to:0,insert:'!'}]});
  },
  // Extension overrides are prepared for each call and retain precedence.
  () => {
    const s = {...defaults, additionalEmbedExtensions:' .RAW, .pdf; raw ',
      additionalLinkExtensions:'PDF; .XYZ'};
    const input = '[[a.raw]] [[b.PDF]] [[c.xyz]] [[pic]]';
    eq(input, '![[a.raw]] [[b.PDF]] [[c.xyz]] ![[pic]]', s);
    s.additionalEmbedExtensions = 'xyz';
    s.additionalLinkExtensions = 'raw';
    eq(input, '[[a.raw]] ![[b.PDF]] ![[c.xyz]] ![[pic]]', s);
  },
  () => {
    const url = 'https://youtu.be/dQw4w9WgXcQ';
    const input = '[[old.png]]\n'+url+'\n[[other.pdf]]';
    const delimiter = input.indexOf(url)+url.length;
    eq(input, '[[old.png]]\n![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)\n[[other.pdf]]',
      defaults, {from:delimiter,to:delimiter+1});
  },
  () => {
    const input = '%%\n[[a.png]]\n%%\n[[b.png]]';
    const from = input.indexOf('[[a');
    eq(input,input,defaults,{from,to:from+9});
  },
  // Exact ranges and exact edit coordinates, including adjacent delimiters.
  () => eq('[[a.png]] [[old.png]] [[b.pdf]]', '![[a.png]] [[old.png]] ![[b.pdf]]', defaults,
    [{from:2,to:7},{from:24,to:29}]),
  () => eq('[[a.png]] [[b.pdf]]', '[[a.png]] [[b.pdf]]', defaults, {from:9,to:10}),
  () => eq('[[a.png]]', '[[a.png]]', defaults, []),
  () => eq('[[a.png]]', '[[a.png]]', defaults, {from:3,to:3}),
  () => {
    const input = '[[a.png]]\nunchanged\n[[b.pdf]]';
    const out = transform(input,defaults,[{from:2,to:7},{from:22,to:27}]);
    assert.deepEqual(out.edits,[{from:0,to:0,insert:'!'},{from:20,to:20,insert:'!'}]);
    const {EditorState} = require('@codemirror/state');
    const state = EditorState.create({doc:input});
    assert.equal(state.update({changes:out.edits}).state.doc.toString(),out.text);
  },
  () => {
    const input = '  https://youtu.be/dQw4w9WgXcQ  ';
    const out = transform(input);
    assert.deepEqual(out.edits,[{from:2,to:input.length-2,insert:'![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'}]);
  },
  () => {
    const input = '[[a.png]]\r\n[[old.png]]\r\n[[b.pdf]]';
    const last = input.lastIndexOf('[[');
    const out = transform(input,defaults,[{from:2,to:7},{from:last+2,to:last+7}]);
    assert.equal(out.text,'![[a.png]]\r\n[[old.png]]\r\n![[b.pdf]]');
    assert.deepEqual(out.edits,[{from:0,to:0,insert:'!'},{from:last,to:last,insert:'!'}]);
  },

  // Indented marker and continuation-fence regressions.
  () => eq("    - [[x.pdf]]\n[[x.pdf]]", "    - [[x.pdf]]\n![[x.pdf]]"),
  () => eq("    > [[x.pdf]]\n[[x.pdf]]", "    > [[x.pdf]]\n![[x.pdf]]"),
  () => eq(">     - [[x.pdf]]\n> [[x.pdf]]", ">     - [[x.pdf]]\n> ![[x.pdf]]"),
  () => eq("-     [[x.pdf]]\n[[x.pdf]]", "-     [[x.pdf]]\n![[x.pdf]]"),
  () => eq("- item\n    ```md\n  [[x.pdf]]\n    ```\n[[x.pdf]]", "- item\n    ```md\n  [[x.pdf]]\n    ```\n![[x.pdf]]"),
  () => eq("1. item\n     ~~~\n   [[x.pdf]]\n     ~~~\n[[x.pdf]]", "1. item\n     ~~~\n   [[x.pdf]]\n     ~~~\n![[x.pdf]]"),
  () => eq("> - item\n>     ```\n>   [[x.pdf]]\n>     ```\n[[x.pdf]]", "> - item\n>     ```\n>   [[x.pdf]]\n>     ```\n![[x.pdf]]"),
  () => eq("- item\n    ```\n  [[x.pdf]]\n- [[x.pdf]]", "- item\n    ```\n  [[x.pdf]]\n- ![[x.pdf]]"),
  () => eq("- item\n\n[[x.pdf]]", "- item\n\n![[x.pdf]]"),
  // Shared block protection and multiline code-span regressions.
  () => eq("    [[x.pdf]]\n[[x.pdf]]", "    [[x.pdf]]\n![[x.pdf]]"),
  () => eq("\t[[x.pdf]]\n[[x.pdf]]", "\t[[x.pdf]]\n![[x.pdf]]"),
  () => eq("- item\n    [[x.pdf]]\n\n[[x.pdf]]", "- item\n    [[x.pdf]]\n\n![[x.pdf]]"),
  () => eq("> ```md\n> [[x.pdf]]\n> ```\n[[x.pdf]]", "> ```md\n> [[x.pdf]]\n> ```\n![[x.pdf]]"),
  () => eq("> > ~~~\n> > [[x.pdf]]\n> > ~~~\n> [[x.pdf]]", "> > ~~~\n> > [[x.pdf]]\n> > ~~~\n> ![[x.pdf]]"),
  () => eq("> ```\n> [[x.pdf]]\n[[x.pdf]]", "> ```\n> [[x.pdf]]\n![[x.pdf]]"),
  () => eq("- ```md\n  [[x.pdf]]\n  ```\n[[x.pdf]]", "- ```md\n  [[x.pdf]]\n  ```\n![[x.pdf]]"),
  () => eq("1. ```\n   [[x.pdf]]\n   ```\n[[x.pdf]]", "1. ```\n   [[x.pdf]]\n   ```\n![[x.pdf]]"),
  () => eq("> - ```\n>   [[x.pdf]]\n>   ```\n[[x.pdf]]", "> - ```\n>   [[x.pdf]]\n>   ```\n![[x.pdf]]"),
  () => eq("- ```\n  [[x.pdf]]\n- [[x.pdf]]", "- ```\n  [[x.pdf]]\n- ![[x.pdf]]"),
  () => eq("```\n[[x.pdf]]\n````\n[[x.pdf]]", "```\n[[x.pdf]]\n````\n![[x.pdf]]"),
  () => eq("````\n```\n[[x.pdf]]\n````\n[[x.pdf]]", "````\n```\n[[x.pdf]]\n````\n![[x.pdf]]"),
  () => eq("prefix `code\n[[x.pdf]]\nend` [[x.pdf]]", "prefix `code\n[[x.pdf]]\nend` ![[x.pdf]]"),
  () => eq("prefix ``code\n` [[x.pdf]]\nend`` [[x.pdf]]", "prefix ``code\n` [[x.pdf]]\nend`` ![[x.pdf]]"),
  () => eq("prefix `unclosed\n[[x.pdf]]\n\n[[x.pdf]]", "prefix `unclosed\n[[x.pdf]]\n\n![[x.pdf]]"),
  () => eq("prefix `unclosed\n- [[x.pdf]]", "prefix `unclosed\n- ![[x.pdf]]"),
  () => eq("﻿---\nvalue: [[x.pdf]]\n---\n[[x.pdf]]", "﻿---\nvalue: [[x.pdf]]\n---\n![[x.pdf]]"),
  () => eq("---\n  ---\n[[x.pdf]]\n...\n[[x.pdf]]", "---\n  ---\n[[x.pdf]]\n...\n![[x.pdf]]"),
  () => eq("+++\n---\n[[x.pdf]]\n+++\n[[x.pdf]]", "+++\n---\n[[x.pdf]]\n+++\n![[x.pdf]]"),
  () => eq("---\n+++\n[[x.pdf]]\n---\n[[x.pdf]]", "---\n+++\n[[x.pdf]]\n---\n![[x.pdf]]"),
  () => eq("    ---\n[[x.pdf]]", "    ---\n![[x.pdf]]"),
  () => eq("%%\n> ```\n[[x.pdf]]\n%%\n[[x.pdf]]", "%%\n> ```\n[[x.pdf]]\n%%\n![[x.pdf]]"),
  () => eq("`<!--` [[x.pdf]]\n[[x.pdf]]", "`<!--` ![[x.pdf]]\n![[x.pdf]]"),
  () => eq("```md\r\n[[x.pdf]]\r\n```\r\n[[x.pdf]]", "```md\r\n[[x.pdf]]\r\n```\r\n![[x.pdf]]"),
  () => eq("- [[x.pdf]]\n> [[x.pdf]]", "- ![[x.pdf]]\n> ![[x.pdf]]"),
  () => eq("prefix `code\nhttps://youtu.be/dQw4w9WgXcQ\nend`\n[[x.pdf]]", "prefix `code\nhttps://youtu.be/dQw4w9WgXcQ\nend`\n![[x.pdf]]"),
  () => eq("prefix `code\nhttps://youtu.be/dQw4w9WgXcQ\nend`\nhttps://youtu.be/dQw4w9WgXcQ", "prefix `code\nhttps://youtu.be/dQw4w9WgXcQ\nend`\n![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)"),
  () => eq("`a [[x.pdf]]` [[x.pdf]]", "`a [[x.pdf]]` ![[x.pdf]]"),
  // Regression: native comments, consecutive comments, and fence markers inside comments.
  () => eq("%% [[x.pdf]] %%\n[[x.pdf]]", "%% [[x.pdf]] %%\n![[x.pdf]]"),
  () => eq("%%\n[[x.pdf]]\n%%\n[[x.pdf]]", "%%\n[[x.pdf]]\n%%\n![[x.pdf]]"),
  () => eq("%%\n```\n[[x.pdf]]\n%%\n[[x.pdf]]", "%%\n```\n[[x.pdf]]\n%%\n![[x.pdf]]"),
  () => eq("<!-- done --> <!--\n[[x.pdf]]\n-->\n[[x.pdf]]", "<!-- done --> <!--\n[[x.pdf]]\n-->\n![[x.pdf]]"),
  () => eq("<!--\n```\n[[x.pdf]]\n-->\n[[x.pdf]]", "<!--\n```\n[[x.pdf]]\n-->\n![[x.pdf]]"),
  () => eq("`%%` [[x.pdf]]\n[[x.pdf]]", "`%%` ![[x.pdf]]\n![[x.pdf]]"),
  () => eq("`<!--` [[x.pdf]]\n[[x.pdf]]", "`<!--` ![[x.pdf]]\n![[x.pdf]]"),
  () => eq("```\n%%\n<!--\n```\n[[x.pdf]]", "```\n%%\n<!--\n```\n![[x.pdf]]"),
  () => eq("%%\nhttps://youtu.be/dQw4w9WgXcQ\n%%\nhttps://youtu.be/dQw4w9WgXcQ", "%%\nhttps://youtu.be/dQw4w9WgXcQ\n%%\n![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)"),
  () => eq("%%\r\n[[x.pdf]]\r\n%%\r\n[[x.pdf]]", "%%\r\n[[x.pdf]]\r\n%%\r\n![[x.pdf]]"),
  () => eq('[[Notes/My note]]', '[[Notes/My note]]'),
  () => eq('[[note.md|Name]]', '[[note.md|Name]]'),
  () => eq('[[pic]]', '![[pic]]'),
  () => eq('[[Images/photo.webp|400]]', '![[Images/photo.webp|400]]'),
  () => eq('[[file.pdf#page=12]]', '![[file.pdf#page=12]]'),
  () => eq('[[foo.mp4]]\n[[a.mp3]]\n[[x.zip]]', '![[foo.mp4]]\n![[a.mp3]]\n[[x.zip]]'),
  () => eq('![[file.pdf]]', '![[file.pdf]]'),
  () => eq('![[note.md]]', '![[note.md]]'), // intentional embed preserved
  () => eq('hello [[image.png]] there', 'hello ![[image.png]] there'),
  () => eq('`[[image.png]]`', '`[[image.png]]`'),
  () => eq('before `hello` [[image.png]]', 'before `hello` ![[image.png]]'),
  () => eq('\\[[image.png]]', '\\[[image.png]]'),
  () => eq('---\ntitle: "[[image.png]]"\n---\n[[x.pdf]]', '---\ntitle: "[[image.png]]"\n---\n![[x.pdf]]'),
  () => eq('```md\n[[x.pdf]]\n```\n[[x.pdf]]', '```md\n[[x.pdf]]\n```\n![[x.pdf]]'),
  () => eq('~~~~\n[[x.pdf]]\n~~~~\n[[x.pdf]]', '~~~~\n[[x.pdf]]\n~~~~\n![[x.pdf]]'),
  () => eq('<!-- [[x.pdf]] -->\n[[x.pdf]]', '<!-- [[x.pdf]] -->\n![[x.pdf]]'),
  () => eq('start <!--\n[[x.pdf]]\n-->\n[[x.pdf]]', 'start <!--\n[[x.pdf]]\n-->\n![[x.pdf]]'),
  () => eq('[[x.pdf]]\r\n[[n.md]]\r\n', '![[x.pdf]]\r\n[[n.md]]\r\n'),
  () => eq('[[foo.epub]]', '![[foo.epub]]', {...defaults, additionalEmbedExtensions: 'epub'}),
  () => eq('[[foo.pdf]]', '[[foo.pdf]]', {...defaults, additionalLinkExtensions: 'pdf'}),
  () => eq('[[foo.pdf]]', '[[foo.pdf]]', {...defaults, rules: {...defaults.rules, pdf:'link'}}),
  () => eq('[[a.png]] and [[b.pdf]]', '[[a.png]] and ![[b.pdf]]', defaults, {from: 18, to: 19}),
  () => eq('https://www.youtube.com/watch?v=dQw4w9WgXcQ', '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'),
  () => eq('https://youtu.be/dQw4w9WgXcQ', '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'),
  () => eq('https://www.youtube.com/shorts/dQw4w9WgXcQ', '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'),
  () => eq('[Video](https://www.youtube.com/watch?v=dQw4w9WgXcQ)', '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'),
  () => eq('Here is https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'Here is https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
  () => eq('https://notyoutube.com/watch?v=dQw4w9WgXcQ', 'https://notyoutube.com/watch?v=dQw4w9WgXcQ'),
  () => eq('https://www.youtube.com/watch?v=BAD', 'https://www.youtube.com/watch?v=BAD'),
  () => eq('![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)', '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'),
  () => eq('```\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n```', '```\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n```'),
  () => eq('[[a.jpg]]', '[[a.jpg]]', {...defaults, automaticWiki: false}),
  () => eq('https://youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', {...defaults, automaticYouTube: false}),
  // Manual Ctrl+P conversion remains available even when automatic insertion is disabled.
  () => eq('https://youtu.be/dQw4w9WgXcQ', '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)', {...defaults, pasteYouTube: false}),
  () => eq('https://youtu.be/dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', {...defaults, automaticYouTube: false, pasteYouTube: false}),
  () => assert.equal(__test.tr({...defaults, language: 'ru'}, 'pasteYouTube'), 'Автоматически встраивать при вставке и вводе'),
  () => assert.equal(__test.youtubeEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12'), '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12)'),
  () => assert.equal(__test.youtubeEmbed('https://youtube.com.evil.tld/watch?v=dQw4w9WgXcQ'), null),
  () => assert.equal(__test.youtubeEmbed('javascript:alert(1)'), null),
  () => assert.equal(__test.inInlineCode('prefix `code` after', 14), false),
  () => assert.equal(__test.resolvedLocale(defaults), 'en'),
  () => assert.equal(__test.resolvedLocale({ ...defaults, language: 'ru' }), 'ru'),
  () => assert.equal(__test.tr({ ...defaults, language: 'en' }, 'apply'), 'Apply'),
  () => assert.equal(__test.tr({ ...defaults, language: 'ru' }, 'apply'), 'Применить'),
  () => assert.equal(__test.tr({ ...defaults, language: 'es' }, 'apply'), 'Aplicar'),
  () => assert.equal(__test.tr({ ...defaults, language: 'zh-CN' }, 'apply'), '应用'),
  () => assert.equal(__test.resolvedLocale({ ...defaults, language: 'es' }), 'es'),
  () => assert.equal(__test.resolvedLocale({ ...defaults, language: 'zh-CN' }), 'zh-CN'),
  () => assert.equal(__test.localeFromLanguage('es-MX'), 'es'),
  () => assert.equal(__test.tr({ ...defaults, language: 'ru' }, 'tabExternal'), 'Внешние файлы и папки'),
  () => assert.equal(__test.tr({ ...defaults, language: 'es' }, 'externalBrowse'), 'Examinar…'),
  () => assert.equal(__test.tr({ ...defaults, language: 'zh-CN' }, 'externalInsertFolder'), '插入外部文件夹链接'),
  () => assert.equal(__test.resolveExternalTarget('external:/tmp/My%20Files/report.pdf'), '/tmp/My Files/report.pdf'),
  () => assert.equal(__test.resolveExternalTarget('file:///tmp/My%20Files/report.pdf'), '/tmp/My Files/report.pdf'),
  () => assert.equal(__test.resolveExternalTarget('https://example.com/a'), null),
  () => assert.equal(__test.resolveExternalTarget('file://otherhost/tmp/a'), null),
  () => assert.equal(__test.resolveExternalTarget('external:../relative'), null),
  () => assert.equal(__test.createExternalLink('/tmp/My Files/report.pdf', 'My report', 'markdown'), '[My report](<file:///tmp/My%20Files/report.pdf>)'),
  () => assert.equal(__test.createExternalLink('/tmp/My Files/report.pdf', 'My report', 'wiki'), '[[external:/tmp/My Files/report.pdf|My report]]'),
  () => assert.equal(__test.readExternalLinkFromWiki('external:/tmp/My Files/report.pdf|My report')?.label, 'My report'),
  () => assert.equal(__test.isExecutablePath('/tmp/install.sh'), true),
  () => assert.equal(__test.isExecutablePath('/tmp/report.pdf'), false),
  () => eq('[[external:/tmp/My Files/report.pdf]]', '[[external:/tmp/My Files/report.pdf]]'),
  () => assert.equal(__test.localeFromLanguage('zh-Hans'), 'zh-CN'),
  () => assert.equal(__test.localeFromLanguage('zh-TW'), 'en'),
  () => assert.equal(__test.localeFromLanguage('de-DE'), 'en'),
  () => assert.equal(__test.tr({ ...defaults, language: 'ru' }, 'applied', { count: 3 }), 'Linker: применено 3 изменений.'),
  () => assert.equal(__test.tr({ ...defaults, language: 'en' }, 'applied', { count: 3 }), 'Linker: applied 3 changes.')
];
for (let i = 0; i < tests.length; i++) {
  try { tests[i](); }
  catch (error) { console.error(`FAIL ${i+1}`, error); process.exitCode = 1; }
}
if (!process.exitCode) console.log(`${tests.length} tests passed.`);
