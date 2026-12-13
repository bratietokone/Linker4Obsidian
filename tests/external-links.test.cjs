'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const originalLoad = Module._load;
const called = { open: [], reveal: [], notices: [] };
let externalWidgetClass = null;
const electron = {
  shell: {
    openPath: async file => { called.open.push(file); return ''; },
    showItemInFolder: file => { called.reveal.push(file); }
  }
};
Module._load = function(request, parent, isMain) {
  if (request === 'obsidian') {
    return {
      App: class {}, Editor: class {}, MarkdownView: class {}, Modal: class {},
      Notice: class { constructor(text) { called.notices.push(text); } },
      Plugin: class {}, PluginSettingTab: class {}, Setting: class {},
      TFile: class {}, getLanguage: () => 'en'
    };
  }
  if (request === '@codemirror/view') {
    return { EditorView: class { static decorations = { from: () => [] }; }, WidgetType: class {},
      ViewPlugin: {fromClass: (cls) => { externalWidgetClass = cls; return {external:true}; }}, Decoration: {none: [], replace: (options) => ({range:(from,to)=>({from,to,widget:options.widget})}), set:(decorations)=>decorations} };
  }
  if (request === 'electron') return electron;
  return originalLoad.call(this, request, parent, isMain);
};
const {__test} = require('../main.js');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'linker4obsidian-test-'));
const file = path.join(base, 'report file.pdf');
const executable = path.join(base, 'script.sh');
const executableNoExt = path.join(base, 'program');
const executableLink = path.join(base, 'safe-name.txt');
fs.writeFileSync(file, 'dummy content');
fs.writeFileSync(executable, '#!/bin/sh\nexit 0\n', {mode:0o755});
fs.writeFileSync(executableNoExt, '#!/bin/sh\nexit 0\n', {mode:0o755});
fs.symlinkSync(executable, executableLink);
const t = (key, params={}) => key + (params.path || '');

(async () => {
  const fileLink = __test.createExternalLink(file, 'Report', 'markdown');
  assert.match(fileLink, /^\[Report\]\(<file:\/\/\//);
  await __test.openExternalTarget(__test.createExternalLink(file, '', 'wiki')
    .match(/\[\[(.+?)\|/)[1], 'open', t);
  assert.deepEqual(called.open, [file]);

  await __test.openExternalTarget('external:' + base, 'open', t);
  assert.deepEqual(called.open, [file, base]);

  await __test.openExternalTarget('external:' + file, 'reveal', t);
  assert.deepEqual(called.reveal, [file]);

  // Shell must never execute a runnable file, even if clicked deliberately.
  await __test.openExternalTarget('external:' + executable, 'open', t);
  await __test.openExternalTarget('external:' + executableNoExt, 'open', t);
  await __test.openExternalTarget('external:' + executableLink, 'open', t);
  assert.deepEqual(called.reveal, [file, executable, executableNoExt, executableLink]);
  assert.deepEqual(called.open, [file, base]);

  await __test.openExternalTarget('external:' + path.join(base, 'missing.pdf'), 'open', t);
  await __test.openExternalTarget('https://example.com/test.pdf', 'open', t);
  assert.equal(called.notices.length, 2);
  assert.deepEqual(called.open, [file, base]);


  // Local URI safety: reject network shares, other schemes and unsafe encodings.
  assert.equal(__test.resolveExternalTarget('external:../../relative.md'), null);
  assert.equal(__test.resolveExternalTarget('external://remote/share/report.pdf'), null);
  assert.equal(__test.resolveExternalTarget('external:%2F%2Fremote%2Fshare'), null);
  assert.equal(__test.resolveExternalTarget('external:%00/tmp/test'), null);
  assert.equal(__test.resolveExternalTarget('file://remote/tmp/file.pdf'), null);
  assert.equal(__test.resolveExternalTarget('file:///tmp/a.pdf?x=1'), null);
  assert.equal(__test.resolveExternalTarget('file:///tmp/a.pdf#fragment'), null);
  assert.equal(__test.resolveExternalTarget('https://example.com/a'), null);
  assert.equal(__test.resolveExternalTarget('file:///tmp/My%20Report.pdf'), '/tmp/My Report.pdf');

  // Test the pure path boundary on both path grammars without using a
  // Windows shell or changing the running process's platform.
  const pathModule = path.join(base, 'path-rules.cjs');
  require('esbuild').buildSync({
    entryPoints: [path.join(__dirname, '../src/external-links/paths.ts')],
    bundle: true, platform: 'node', format: 'cjs', outfile: pathModule
  });
  const {normalizeLocalPath} = require(pathModule);
  for (const input of ['C:\\Data\\report.pdf','C:/Data/report.pdf','D:\\']) {
    assert.equal(normalizeLocalPath(input,'win32'),path.win32.normalize(input));
  }
  for (const input of ['C:report.pdf','\\report.pdf','/report.pdf','\\\\server\\share\\x',
    '//server/share/x','\\/server/share/x','\\\\?\\C:\\x','\\\\.\\NUL',
    'C:\\Data\\file.pdf:stream','C:\\Data\\CON.txt','C:\\Data\\NUL',
    'C:\\Data\\COM1.pdf','C:\\Data\\LPT².txt','C:\\Data\\file.pdf.','C:\\Data\\name ',
    'C:\\Data\\x?y','C:\\Data\\x\0y']) {
    assert.equal(normalizeLocalPath(input,'win32'),null,input);
  }
  for (const input of ['relative.pdf','//remote/share/x','/tmp/x\0y','/tmp/x\ny']) {
    assert.equal(normalizeLocalPath(input,'linux'),null,input);
  }
  assert.equal(normalizeLocalPath('/tmp/a\\b.pdf','linux'),'/tmp/a\\b.pdf');

  // Round trips of unusual but valid POSIX filenames. These are link strings,
  // not files opened on the user's system.
  for (const filename of ['/tmp/A # 100% [x]| report.pdf','/tmp/a\\b.pdf','/tmp/end ',
    '/tmp/\x60code\x60.pdf','/tmp/ä 中.pdf']) {
    const wiki = __test.createExternalLink(filename,'Fixture','wiki');
    const target = __test.readExternalLinkFromWiki(wiki.slice(2,-2)).target;
    assert.equal(__test.resolveExternalTarget(target),filename);
    const markdownLink = __test.createExternalLink(filename,'Fixture','markdown');
    assert.equal(__test.resolveExternalTarget(markdownLink.match(/<([^>]+)>/)[1]),filename);
  }
  for (const input of ['//remote/share/x','relative.pdf','/tmp/x\0y','/tmp/x\ny']) {
    for (const format of ['wiki','markdown']) assert.throws(()=>__test.createExternalLink(input,'Fixture',format));
  }
  assert.equal(__test.resolveExternalTarget('file:///tmp/x\ny'),null);

  // A harmless symlink opens its checked real target; special files do not
  // reach Electron. All fixtures are local and shell methods remain mocked.
  const documentLink = path.join(base,'document-link.pdf');
  fs.symlinkSync(file,documentLink);
  await __test.openExternalTarget('external:' + documentLink,'open',t);
  assert.equal(called.open.at(-1),fs.realpathSync(file));
  const {execFileSync} = require('node:child_process');
  const fifo = path.join(base,'fixture-fifo');
  execFileSync('mkfifo',[fifo]);
  const openCount = called.open.length, revealCount = called.reveal.length;
  const noticeCount = called.notices.length;
  for (const mode of ['open','reveal']) await __test.openExternalTarget('external:' + fifo,mode,t);
  assert.equal(called.open.length,openCount);
  assert.equal(called.reveal.length,revealCount);
  assert.equal(called.notices.length,noticeCount+2);

  // Source-mode Markdown protected spans must not become clickable widgets.
  const markdown = [
    '---',
    'banner: [[external:/tmp/frontmatter.png]]',
    '---',
    '[Visible](<file:///tmp/report.pdf>)',
    '```md',
    '[[external:/tmp/fenced.png]]',
    '```',
    'A `[[external:/tmp/inline.png]]` link',
    '<!-- [[external:/tmp/comment.png]] -->',
    '[[external:/tmp/visible.png|Visible image]]'
  ].join('\n');
  const rendered = __test.collectRenderableExternalLinks(markdown);
  assert.deepEqual(rendered.map(match => match.label), ['Visible', 'Visible image']);

  const commentMarkdown = [
    '%% [[external:/tmp/hidden.pdf|Hidden]] %% [[external:/tmp/visible.pdf|Visible]]',
    '%%',
    '\x60\x60\x60',
    '[[external:/tmp/hidden.pdf|Hidden]]',
    '%%',
    '<!-- done --> <!--',
    '[[external:/tmp/hidden.pdf|Hidden]]',
    '-->',
    '\x60%%\x60 [[external:/tmp/visible.pdf|Visible after inline code]]',
    '\x60\x60\x60',
    '%%',
    '\x60\x60\x60',
    '[[external:/tmp/visible.pdf|Visible after fence]]'
  ].join('\n');
  const commentLinks = __test.collectRenderableExternalLinks(commentMarkdown);
  assert.deepEqual(commentLinks.map(link => link.label),
    ['Visible', 'Visible after inline code', 'Visible after fence']);
  for (const link of commentLinks) {
    assert.equal(commentMarkdown.slice(link.from, link.to),
      '[[external:/tmp/visible.pdf|' + link.label + ']]');
  }

  // Run the same block-shape regressions against the real external collector.
  const protectedFixtures = [
    {
      "source": "    [[external:/tmp/x.pdf|Visible]]\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": "\t[[external:/tmp/x.pdf|Visible]]\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": "- item\n    [[external:/tmp/x.pdf|Visible]]\n\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "> ```md\n> [[external:/tmp/x.pdf|Visible]]\n> ```\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "> > ~~~\n> > [[external:/tmp/x.pdf|Visible]]\n> > ~~~\n> [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "> ```\n> [[external:/tmp/x.pdf|Visible]]\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        2
      ]
    },
    {
      "source": "- ```md\n  [[external:/tmp/x.pdf|Visible]]\n  ```\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "1. ```\n   [[external:/tmp/x.pdf|Visible]]\n   ```\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "> - ```\n>   [[external:/tmp/x.pdf|Visible]]\n>   ```\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "- ```\n  [[external:/tmp/x.pdf|Visible]]\n- [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        2
      ]
    },
    {
      "source": "```\n[[external:/tmp/x.pdf|Visible]]\n````\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "````\n```\n[[external:/tmp/x.pdf|Visible]]\n````\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "prefix `code\n[[external:/tmp/x.pdf|Visible]]\nend` [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        2
      ]
    },
    {
      "source": "prefix ``code\n` [[external:/tmp/x.pdf|Visible]]\nend`` [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        2
      ]
    },
    {
      "source": "prefix `unclosed\n[[external:/tmp/x.pdf|Visible]]\n\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "prefix `unclosed\n- [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": "﻿---\nvalue: [[external:/tmp/x.pdf|Visible]]\n---\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "---\n  ---\n[[external:/tmp/x.pdf|Visible]]\n...\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "+++\n---\n[[external:/tmp/x.pdf|Visible]]\n+++\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "---\n+++\n[[external:/tmp/x.pdf|Visible]]\n---\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "    ---\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": "%%\n> ```\n[[external:/tmp/x.pdf|Visible]]\n%%\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "`<!--` [[external:/tmp/x.pdf|Visible]]\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        0,
        1
      ]
    },
    {
      "source": "```md\r\n[[external:/tmp/x.pdf|Visible]]\r\n```\r\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "- [[external:/tmp/x.pdf|Visible]]\n> [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        0,
        1
      ]
    },
    {
      "source": "prefix `code\nhttps://youtu.be/dQw4w9WgXcQ\nend`\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    }
  ];
  protectedFixtures.push(...[
    {
      "source": "    - [[external:/tmp/x.pdf|Visible]]\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": "    > [[external:/tmp/x.pdf|Visible]]\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": ">     - [[external:/tmp/x.pdf|Visible]]\n> [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": "-     [[external:/tmp/x.pdf|Visible]]\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        1
      ]
    },
    {
      "source": "- item\n    ```md\n  [[external:/tmp/x.pdf|Visible]]\n    ```\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "1. item\n     ~~~\n   [[external:/tmp/x.pdf|Visible]]\n     ~~~\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "> - item\n>     ```\n>   [[external:/tmp/x.pdf|Visible]]\n>     ```\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        4
      ]
    },
    {
      "source": "- item\n    ```\n  [[external:/tmp/x.pdf|Visible]]\n- [[external:/tmp/x.pdf|Visible]]",
      "lines": [
        3
      ]
    },
    {
      "source": "- item\n\n[[external:/tmp/x.pdf|Visible]]",
      "lines": [
        2
      ]
    }
  ]);
  for (const fixture of protectedFixtures) {
    const links = __test.collectRenderableExternalLinks(fixture.source);
    assert.deepEqual(links.map(link => fixture.source.slice(0, link.from).split('\n').length - 1), fixture.lines, fixture.source);
    for (const link of links) {
      assert.equal(fixture.source.slice(link.from, link.to), '[[external:/tmp/x.pdf|Visible]]');
    }
  }
  assert.deepEqual(__test.collectRenderableExternalLinks('\\[[external:/tmp/x.pdf|Escaped]]'), []);
  assert.deepEqual(__test.collectRenderableExternalLinks('[[external:/tmp/x.pdf|A `literal` label]]'), []);

  // A state-level decoration provider must rebuild in BOTH directions,
  // even without doc/selection changes. The view's actual DOM is tested in E2E.
  const config = {externalEnabled:true, externalFormat:'wiki', externalOpenMode:'open'};
  const controller = __test.getExternalEditorExtension(() => config, t);
  const { EditorState } = require('@codemirror/state');
  const field = controller.extension[0];
  const view = {
    state: EditorState.create({doc: markdown, extensions: [field]}),
    dispatch(spec) {
      assert.equal(spec.selection, undefined, 'Refresh must never move the cursor');
      this.state = this.state.update(spec).state;
      this.dispatchCount++;
    },
    dispatchCount: 0
  };
  const trackedView = new externalWidgetClass(view);
  const activeDecorations = () => view.state.field(field);
  assert.equal(activeDecorations().length, 2);
  config.externalEnabled = false;
  controller.refresh();
  assert.equal(view.dispatchCount, 1);
  assert.deepEqual(activeDecorations(), []);
  config.externalEnabled = true;
  controller.refresh();
  assert.equal(view.dispatchCount, 2);
  assert.equal(activeDecorations().length, 2, 'Widgets should return after re-enabling');
  trackedView.destroy();
  controller.refresh();
  assert.equal(view.dispatchCount, 2);

  // A09: cursor-only transactions reuse the parsed document, but a text
  // change (including a fence before a link) must invalidate all ranges.
  const cacheSource = 'Intro\n[[external:/tmp/cache.pdf|Cache]]\nEnd';
  const cacheController = __test.getExternalEditorExtension(() => config, t);
  const cacheField = cacheController.extension[0];
  let cacheState = EditorState.create({doc:cacheSource,extensions:[cacheField]});
  assert.equal(cacheState.field(cacheField).length,1);
  const originalDoc = cacheState.doc;
  const originalToString = originalDoc.toString;
  let serializations = 0;
  Object.defineProperty(originalDoc,'toString',{configurable:true,value:function(){
    serializations++; return originalToString.call(this);
  }});
  try {
    cacheState = cacheState.update({selection:{anchor:cacheSource.indexOf('external:')+2}}).state;
    assert.equal(cacheState.doc,originalDoc);
    assert.deepEqual(cacheState.field(cacheField),[]);
    cacheState = cacheState.update({selection:{anchor:0}}).state;
    assert.equal(cacheState.field(cacheField).length,1);
    assert.equal(serializations,0,'Cursor movement must not rescan or serialize unchanged text');
  } finally { delete originalDoc.toString; }
  cacheState = cacheState.update({changes:{from:0,insert:'~~~md\n'}}).state;
  assert.deepEqual(cacheState.field(cacheField),[],'New opening fence must hide cached link');
  cacheState = cacheState.update({changes:{from:0,to:6}}).state;
  assert.equal(cacheState.field(cacheField).length,1);
  const prefix = 'New paragraph\n';
  cacheState = cacheState.update({changes:{from:0,insert:prefix}}).state;
  assert.equal(cacheState.field(cacheField)[0].from,prefix.length+cacheSource.indexOf('[['));
  // A separately opened document cannot inherit another document's ranges.
  const another = EditorState.create({doc:'No links',extensions:[cacheField]});
  assert.deepEqual(another.field(cacheField),[]);
  // Disabled-state edits must also be recognized when re-enabled.
  config.externalEnabled=false;
  cacheState=cacheState.update({changes:{from:0,to:cacheState.doc.length,insert:'No links'}}).state;
  assert.deepEqual(cacheState.field(cacheField),[]);
  config.externalEnabled=true;
  cacheState=cacheState.update({selection:{anchor:1}}).state;
  assert.deepEqual(cacheState.field(cacheField),[]);

  // A09.2: compare the incremental path with a fresh full scan after
  // every edit. Exercise neutral text in and outside protected contexts,
  // multi-range edits, changed line structure, and Markdown delimiters.
  const neutralFixture = [
    'Introduction', '[[external:/tmp/one.pdf|One]]', '',
    '~~~md', 'Code paragraph', '[[external:/tmp/hidden.pdf|Hidden]]', '~~~',
    '%%', 'Comment paragraph', '[[external:/tmp/hidden2.pdf|Hidden]]', '%%',
    'Final paragraph', '[[external:/tmp/two.pdf|Two]]', 'Tail'
  ].join('\n');
  let incremental = EditorState.create({doc:neutralFixture,extensions:[cacheField]});
  const assertFresh = state => {
    const cursor = state.selection.main.head;
    const expected = __test.collectRenderableExternalLinks(state.doc.toString())
      .filter(link => !(cursor >= link.from-1 && cursor <= link.to+1))
      .map(({from,to,target,label})=>({from,to,target,label}));
    const actual = state.field(cacheField).map(({from,to,widget})=>
      ({from,to,target:widget.target,label:widget.label}));
    assert.deepEqual(actual,expected);
  };
  assertFresh(incremental);
  function editAndCompare(changes, expectReuse) {
    // Count serialization of the NEW immutable document specifically.
    const tx = incremental.update({changes,selection:{anchor:0}});
    const doc = tx.newDoc;
    const toString = doc.toString;
    let reads=0;
    Object.defineProperty(doc,'toString',{configurable:true,value:function(){
      reads++; return toString.call(this);
    }});
    try {
      incremental=tx.state;
      incremental.field(cacheField);
      assert.equal(reads===0,expectReuse,'Unexpected scan/reuse path');
    } finally {delete doc.toString;}
    assertFresh(incremental);
  }
  editAndCompare([{from:0,to:1,insert:'New i'},
    {from:incremental.doc.line(5).from+4,insert:' text'},
    {from:incremental.doc.line(9).from+7,insert:' updated'}],true);
  editAndCompare({from:incremental.doc.line(12).from+5,insert:' extra'},true);
  editAndCompare({from:0,insert:'~~~md\n'},false);
  editAndCompare({from:0,to:6},false);
  editAndCompare({from:0,insert:'<!--'},false);
  editAndCompare({from:0,to:4},false);
  editAndCompare({from:incremental.doc.line(2).from+2,insert:'x'},false);
  editAndCompare({from:incremental.doc.line(3).from,insert:'A new line\n'},false);
  // A change elsewhere in a transaction must not conceal a structural edit.
  editAndCompare([{from:0,to:1,insert:'Z'},
    {from:incremental.doc.line(4).from,insert:'>'}],false);
  // Line endings, blankness and list/frontmatter transitions are not neutral.
  for (const [before,after] of [
    ['Plain',''],['Plain','  Plain'],['Plain','1. Plain'],
    ['Plain','> Plain'],['Plain','---'],['Plain','%% Plain'],
    ['Plain','Plain '+String.fromCharCode(96)],['Plain','Plain\nMore']
  ]) {
    incremental=EditorState.create({doc:before+'\n[[external:/tmp/last.pdf|Last]]',extensions:[cacheField]});
    editAndCompare({from:0,to:before.length,insert:after},false);
  }
  console.log('External range remapping and full-scan equivalence checks passed.');

  // Reading View-only delegation: never intercept an unrelated sidebar link.
  const wasElement = global.Element;
  global.Element = class {};
  try {
    const anchor = {getAttribute:(key)=> key === 'href' ? 'file:///tmp/report.pdf' : null};
    const target = new global.Element();
    target.nodeType = 1;
    target.closest = (selector)=>selector === 'a' ? anchor : null;
    const event = {target,button:0,defaultPrevented:false,
      preventDefault(){throw Error('Should not intercept');},
      stopImmediatePropagation(){throw Error('Should not intercept');}};
    assert.equal(__test.handleExternalAnchorClick(event,config,t),false);
    config.externalEnabled=true;
    assert.equal(__test.handleExternalAnchorClick(event,config,t),false);
  } finally { global.Element = wasElement; }

  // A foreign-window element must be recognized without a global
  // Element constructor. No real shell launch: the fixture is missing.
  const foreignTarget = {nodeType:1,closest:selector => selector==='a' ?
    {getAttribute:key=>key==='href' ? __test.createExternalLink(path.join(base,'missing.pdf'),'x','markdown').match(/<([^>]+)>/)[1] : null} : {}};
  let intercepted = 0;
  assert.equal(__test.handleExternalAnchorClick({target:foreignTarget,button:0,defaultPrevented:false,
    preventDefault(){intercepted++;},stopImmediatePropagation(){intercepted++;}},config,t),true);
  assert.equal(intercepted,2);
  assert.equal(__test.handleExternalAnchorClick({target:{nodeType:3},button:0,defaultPrevented:false},config,t),false);

  // The registration lifecycle includes restored and newly opened windows.
  function fakeWindow() {
    const handlers = new Set();
    const win = {document:{addEventListener(type,fn,capture){
      assert.equal(type,'click');assert.equal(capture,true);assert.ok(!handlers.has(fn));handlers.add(fn);
    },removeEventListener(type,fn,capture){
      assert.equal(type,'click');assert.equal(capture,true);assert.ok(handlers.delete(fn));
    }},handlers};
    win.document.defaultView=win;
    return win;
  }
  const mainWin=fakeWindow(), restored=fakeWindow(), opened=fakeWindow();
  const events={}, disposals=[];
  let ready;
  const host={app:{workspace:{
    containerEl:{ownerDocument:mainWin.document},
    iterateAllLeaves:fn=>[mainWin,restored,restored].forEach(win=>fn({view:{containerEl:{ownerDocument:win.document}}})),
    onLayoutReady:fn=>{ready=fn;},
    on:(name,fn)=>{events[name]=fn;return name;}
  }},registerEvent(){},register:fn=>disposals.push(fn)};
  const listener=()=>{};
  __test.registerReadingViewClicks(host,listener);
  events['window-open']({},opened);
  ready();
  events['window-open']({},restored);
  assert.deepEqual([mainWin,restored,opened].map(win=>win.handlers.size),[1,1,1]);
  events['window-close']({},opened);
  assert.equal(opened.handlers.size,0);
  disposals.forEach(fn=>fn());
  assert.deepEqual([mainWin,restored,opened].map(win=>win.handlers.size),[0,0,0]);
  ready();
  events['window-open']({},opened);
  assert.deepEqual([mainWin,restored,opened].map(win=>win.handlers.size),[0,0,0]);

  // A native chooser may not exist; still preserve manual entry as a fallback.
  assert.equal(await __test.pickLocalPath('file'), null);
  electron.remote = {dialog:{showOpenDialog:async()=>{throw Error('fixture rejection');}}};
  assert.equal(await __test.pickLocalPath('file'),null);
  electron.remote.dialog.showOpenDialog = async()=>({canceled:false,filePaths:[42]});
  assert.equal(await __test.pickLocalPath('file'),null);
  electron.remote.dialog.showOpenDialog = async()=>({canceled:true,filePaths:[]});
  assert.equal(await __test.pickLocalPath('directory'),null);
  electron.remote.dialog.showOpenDialog = async options=>{
    assert.deepEqual(options.properties,['openFile']);
    return {canceled:false,filePaths:[file]};
  };
  assert.equal(await __test.pickLocalPath('file'),file);
  delete electron.remote;

  console.log('External opening, safety and editor-refresh regression checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => {
    Module._load = originalLoad;
    fs.rmSync(base, {recursive: true, force: true});
  });
