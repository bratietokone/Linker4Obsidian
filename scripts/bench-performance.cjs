'use strict';
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { execFileSync } = require('node:child_process');
const os = require('node:os');
const Module = require('node:module');
const { EditorState } = require('@codemirror/state');

// Exercise the actual built plugin and real CodeMirror state. Only the
// unavailable desktop/UI adapters are stubbed; no OS calls or vault writes.
const originalLoad = Module._load;
let api;
try {
  Module._load = function(request, parent, isMain) {
    if (request === 'obsidian') return {
      Plugin: class {}, PluginSettingTab: class {}, Modal: class {},
      Notice: class {}, Setting: class {}, getLanguage: () => 'en'
    };
    if (request === '@codemirror/view') return {
      EditorView: class { static decorations = { from: () => [] }; },
      WidgetType: class {},
      ViewPlugin: { fromClass: () => ({}) },
      Decoration: {
        none: [],
        replace: options => ({ range: (from, to) => ({from, to, widget: options.widget}) }),
        set: ranges => ranges
      }
    };
    return originalLoad.call(this, request, parent, isMain);
  };
  api = require('../main.js').__test;
} finally {
  Module._load = originalLoad;
}
const settings = api.normalizeSettings({
  additionalEmbedExtensions: 'raw, custom; abc',
  additionalLinkExtensions: 'pdf, xyz'
});
const app = { metadataCache: { getFirstLinkpathDest: () => ({extension:'md'}) } };
const base = process.platform === 'win32' ? 'C:/linker-benchmark' : '/linker-benchmark';
const sourcePath = 'fixture/note.md';
const warmups = 3;
const samples = 21;

function fixture(blocks) {
  return Array.from({length:blocks}, (_,i) => [
    'Plain text in synthetic paragraph ' + i,
    '[[image-' + i + '.png]] [[note-' + i + ']] [[custom-' + i + '.raw]] [[linked-' + i + '.pdf]]',
    api.createExternalLink(base + '/report-' + i + '.pdf', 'Report', 'wiki'),
    api.createExternalLink(base + '/text-' + i + '.txt', 'Text', 'markdown'),
    'https://youtu.be/dQw4w9WgXcQ',
    '~~~md',
    '[[protected.png]] ' + api.createExternalLink(base + '/hidden.pdf', 'Hidden', 'wiki'),
    '~~~',
    'Literal inline code: ' + String.fromCharCode(96) + '[[literal.png]]' + String.fromCharCode(96),
    ''
  ].join('\n')).join('\n');
}

function measure(name, task, count = samples) {
  for (let i=0; i<warmups; i++) task(i);
  const values = [];
  for (let i=0; i<count; i++) {
    const start = performance.now();
    task(i);
    values.push(performance.now()-start);
  }
  values.sort((a,b)=>a-b);
  const percentile = p => Number(values[Math.ceil(values.length*p)-1].toFixed(3));
  return {name, samples:count, p50_ms:percentile(0.5), p95_ms:percentile(0.95)};
}

function runDocument(blocks) {
  const text = fixture(blocks);
  const first = text.indexOf('[[image-0.png]]');
  const touched = [{from:first, to:first+'[[image-0.png]]'.length}];
  const full = () => api.transformText(text, sourcePath, app, settings);
  const local = () => api.transformText(text, sourcePath, app, settings, touched);
  const scan = () => api.collectRenderableExternalLinks(text);
  assert.equal(full().changes, blocks*3);
  assert.equal(local().changes, 1);
  const links = scan();
  assert.equal(links.length, blocks*2);
  const extension = api.getExternalEditorExtension(()=>settings, key=>key);
  const field = extension.extension[0];
  const state = EditorState.create({doc:text, extensions:[field]});
  assert.equal(state.field(field).length, blocks*2);
  const inside = links[0].from+3;
  const selected = state.update({selection:{anchor:inside}}).state;
  assert.equal(selected.field(field).length, blocks*2-1);
  let cursorState = state;
  const move = i => {
    cursorState = cursorState.update({selection:{anchor:i%2===0?inside:0}}).state;
    return cursorState.field(field);
  };
  const change = () => state.update({changes:{from:0,to:1,insert:'p'}}).state.field(field);
  assert.equal(change().length, blocks*2);
  return {
    lines:state.doc.lines,
    bytes:Buffer.byteLength(text,'utf8'),
    external_links:links.length,
    full_changes:blocks*3,
    measurements:[
      measure('convert_full', full),
      measure('convert_touched', local),
      measure('scan_external', scan),
      measure('decoration_cursor', move),
      measure('decoration_doc_edit', change)
    ]
  };
}

const vault = Array.from({length:100},()=>fixture(10));
const convertVault = () => vault.reduce((total,text,i)=>
  total+api.transformText(text,'fixture/note-'+i+'.md',app,settings).changes,0);
assert.equal(convertVault(),3000);
const documents = [10,100,500,1000].map(runDocument);
const report = {
  schema:1,
  revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  node:process.version,
  platform:process.platform,
  arch:process.arch,
  logical_cpus:os.cpus().length,
  warmups,
  documents,
  synthetic_vault:{notes:vault.length, lines_per_note:100, changes:3000,
    measurement:measure('convert_vault_cpu_only',convertVault,11)}
};
console.log(JSON.stringify(report,null,2));
