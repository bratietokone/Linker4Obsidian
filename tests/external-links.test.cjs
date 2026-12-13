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

  // Reading View-only delegation: never intercept an unrelated sidebar link.
  const wasElement = global.Element;
  global.Element = class {};
  try {
    const anchor = {getAttribute:(key)=> key === 'href' ? 'file:///tmp/report.pdf' : null};
    const target = new global.Element();
    target.closest = (selector)=>selector === 'a' ? anchor : null;
    const event = {target,button:0,defaultPrevented:false,
      preventDefault(){throw Error('Should not intercept');},
      stopImmediatePropagation(){throw Error('Should not intercept');}};
    assert.equal(__test.handleExternalAnchorClick(event,config,t),false);
    config.externalEnabled=true;
    assert.equal(__test.handleExternalAnchorClick(event,config,t),false);
  } finally { global.Element = wasElement; }

  // A native chooser may not exist; still preserve manual entry as a fallback.
  assert.equal(await __test.pickLocalPath('file'), null);

  console.log('External opening, safety and editor-refresh regression checks passed.');
})().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => {
    Module._load = originalLoad;
    fs.rmSync(base, {recursive: true, force: true});
  });
