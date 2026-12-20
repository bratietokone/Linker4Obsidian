'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { prepare, reset } = require('../scripts/test-workspace.cjs');
const { cleanerNote, mediaNames } = require('./fixtures/test-vault.cjs');

function sandbox(t) {
  const temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'linker-workspace-test-'));
  t.after(() => fs.rmSync(temp, { recursive:true, force:true }));
  const root = path.join(temp, 'Linker-Test');
  const source = path.join(temp, 'build');
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'manifest.json'), JSON.stringify({id:'linker',version:'0.6.0'}));
  fs.writeFileSync(path.join(source, 'main.js'), 'first bundle');
  fs.writeFileSync(path.join(source, 'styles.css'), '/* fixture */');
  const get = name => fs.readFileSync(path.join(root, name));
  return {temp,root,source,get};
}

test('creates an independent fixture workspace with real attachments and build provenance', t => {
  const {root,source,get} = sandbox(t);
  const record = prepare(root,source,'first');
  assert.equal(record.revision,'first');
  assert.equal(record.vault,path.join(root,'Linker-Test'));
  assert.match(record.sha256['main.js'],/^[0-9a-f]{64}$/);
  assert.equal(get('Linker-Test/Examples/04 Link Cleaner.md').toString(),cleanerNote);
  assert.equal(get('Linker-Test/.obsidian/plugins/linker/main.js').toString(),'first bundle');
  assert.deepEqual(JSON.parse(get('Linker-Test/.obsidian/community-plugins.json')),['linker']);
  for (const name of mediaNames) {
    const relative = 'Linker-Test/Examples/Assets/' + name;
    assert.deepEqual(get(relative),get(record.baseline + '/' + relative));
    assert.ok(get(relative).length > 32);
  }
  assert.ok(get('Linker-Test/Examples/03 External links.md').toString().includes('file://'));
  if (process.platform !== 'win32') assert.ok(fs.statSync(path.join(root,'External/Reveal-only.txt')).mode & 0o100);
  assert.ok(!fs.existsSync(path.join(root,'External/Does not exist.txt')));
});

test('updates only plugin artifacts and adds missing fixtures, preserving edits and settings',t=>{
  const {root,source,get} = sandbox(t);
  prepare(root,source,'first');
  const settings = 'Linker-Test/.obsidian/plugins/linker/data.json';
  const note = 'Linker-Test/Examples/04 Link Cleaner.md';
  fs.writeFileSync(path.join(root,settings),'{"cleaner":{"enabled":true}}\n');
  fs.writeFileSync(path.join(root,note),'manual edits');
  fs.writeFileSync(path.join(root,'Linker-Test/.obsidian/community-plugins.json'),'[]');
  fs.writeFileSync(path.join(root,'Linker-Test/Personal draft.md'),'keep me');
  fs.unlinkSync(path.join(root,'Linker-Test/Examples/Assets/sample.png'));
  fs.writeFileSync(path.join(source,'main.js'),'second bundle');
  prepare(root,source,'second');
  assert.equal(get(settings).toString(),'{"cleaner":{"enabled":true}}\n');
  assert.equal(get(note).toString(),'manual edits');
  assert.equal(get('Linker-Test/Personal draft.md').toString(),'keep me');
  assert.equal(get('Linker-Test/.obsidian/community-plugins.json').toString(),'[]');
  assert.equal(get('Linker-Test/.obsidian/plugins/linker/main.js').toString(),'second bundle');
  assert.ok(get('Linker-Test/Examples/Assets/sample.png').length > 32);
});

test('explicit reset moves changed fixture trees to a backup and preserves other notes and settings',t=>{
  const {root,source,get} = sandbox(t);
  prepare(root,source,'first');
  const note = 'Linker-Test/Examples/04 Link Cleaner.md';
  const external = 'External/Sample file.txt';
  fs.writeFileSync(path.join(root,note),'manual edits');
  fs.writeFileSync(path.join(root,external),'external edits');
  fs.writeFileSync(path.join(root,'Linker-Test/Outside.md'),'keep');
  fs.writeFileSync(path.join(root,'Linker-Test/.obsidian/plugins/linker/data.json'),'settings');
  const backup = reset(root);
  assert.equal(fs.readFileSync(path.join(backup,note),'utf8'),'manual edits');
  assert.equal(fs.readFileSync(path.join(backup,external),'utf8'),'external edits');
  assert.equal(get(note).toString(),cleanerNote);
  assert.equal(get('Linker-Test/Outside.md').toString(),'keep');
  assert.equal(get('Linker-Test/.obsidian/plugins/linker/data.json').toString(),'settings');
});

test('updates existing vault without touching the previous Vault directory', t => {
  const {root,source,get} = sandbox(t);
  prepare(root,source,'first');
  fs.mkdirSync(path.join(root,'Vault'));
  fs.writeFileSync(path.join(root,'Vault','Old.md'),'keep');
  fs.writeFileSync(path.join(source,'main.js'),'second bundle');
  prepare(root,source,'second');
  assert.equal(get('Vault/Old.md').toString(),'keep');
  assert.equal(get('Linker-Test/.obsidian/plugins/linker/main.js').toString(),'second bundle');
});

test('refuses preexisting unmarked directories',t=>{
  const {temp,root,source} = sandbox(t);
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root,'Unrelated.md'),'untouched');
  assert.throws(()=>prepare(root,source,'first'),/unmarked/);
  assert.throws(()=>reset(root),/unmarked/);
  assert.equal(fs.readFileSync(path.join(root,'Unrelated.md'),'utf8'),'untouched');
});

test('refuses symlink destinations and does not write through hard links', {skip:process.platform==='win32'},t=>{
  const {temp,root,source} = sandbox(t);
  fs.mkdirSync(root+'-old');
  fs.symlinkSync(root+'-old',root,'dir');
  assert.throws(()=>prepare(root,source,'first'),/Unsafe workspace root/);
  fs.unlinkSync(root);
  prepare(root,source,'first');
  const external = path.join(temp,'unrelated.js');
  fs.writeFileSync(external,'untouched');
  const plugin = path.join(root,'Linker-Test/.obsidian/plugins/linker/main.js');
  fs.unlinkSync(plugin);
  fs.symlinkSync(external,plugin);
  assert.throws(()=>prepare(root,source,'second'),/regular file/);
  assert.equal(fs.readFileSync(external,'utf8'),'untouched');
  fs.unlinkSync(plugin);
  fs.linkSync(external,plugin);
  prepare(root,source,'third');
  assert.equal(fs.readFileSync(external,'utf8'),'untouched');
  assert.equal(fs.readFileSync(plugin,'utf8'),'first bundle');
  const examples = path.join(root,'Linker-Test/Examples');
  fs.renameSync(examples,path.join(temp,'examples'));
  fs.symlinkSync(path.join(temp,'examples'),examples,'dir');
  assert.throws(()=>prepare(root,source,'fourth'),/real directory/);
  assert.throws(()=>reset(root),/Unsafe reset source/);
});

test('refuses invalid builds before creating any workspace',t=>{
  const {root,source} = sandbox(t);
  fs.writeFileSync(path.join(source,'manifest.json'),'{"id":"other"}');
  assert.throws(()=>prepare(root,source,'first'),/plugin ID/);
  assert.equal(fs.existsSync(root),false);
});
