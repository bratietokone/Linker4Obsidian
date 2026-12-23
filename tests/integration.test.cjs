'use strict';
const assert = require('node:assert/strict');
const Module = require('node:module');
const { createMockRibbon } = require('./helpers/mock-ribbon.cjs');
const { EditorState, StateField } = require('@codemirror/state');
const mockEditorInfoField = StateField.define({create: () => ({file: activeFile}), update: value => value});
const mockEvents = {};
const commands = {};
let uiLanguage = 'ru';
let storedData = null;
let settingTab;
let modernSettingsApi = false;
let updateCallback;
let ribbonRegistrations = 0;
let lastRibbon;
const renderedSettings = [];
class MockControl {
  setValue(value) { this.value = value; return this; }
  setDisabled(disabled) { this.disabled = disabled; return this; }
  onChange(callback) { this.change = callback; return this; }
  onClick(callback) { this.click = callback; return this; }
  addOptions() { return this; }
  setPlaceholder() { return this; }
  setButtonText() { return this; }
  setCta() { return this; }
}
class MockSetting {
  constructor() { renderedSettings.push(this); }
  setName(name) { this.name = name; return this; }
  setDesc() { return this; }
  setHeading() { return this; }
  addToggle(fn) { this.control = new MockControl(); fn(this.control); return this; }
  addDropdown(fn) { this.control = new MockControl(); fn(this.control); return this; }
  addText(fn) { this.control = new MockControl(); fn(this.control); return this; }
  addButton(fn) { this.control = new MockControl(); fn(this.control); return this; }
}

class MockPlugin {
  async loadData() { return storedData; }
  async saveData(data) { storedData = data; }
  addSettingTab(tab) { settingTab = tab; }
  registerEditorExtension(handler) { if (typeof handler === 'function') updateCallback = handler; }
  registerDomEvent() {}
  registerEvent() {}
  register() {}
  addCommand(command) { commands[command.id] = command; }
  addRibbonIcon() { ribbonRegistrations++; return lastRibbon = createMockRibbon(); }
}
class MockMarkdownView {}
class MockSettingTab {
  update() { this.updatedDefinitions = this.getSettingDefinitions(); }
  constructor() {
    this.containerEl = {
      empty() { renderedSettings.length = 0; },
      createEl() { return {}; }
    };
  }
}
class MockCM {
  static updateListener = { of(callback) { return callback; } };
  static decorations = { from() { return []; } };
}
const orig = Module._load;
Module._load = function(request, parent, main) {
  if (request === 'obsidian') return { Plugin: MockPlugin, MarkdownView: MockMarkdownView, PluginSettingTab: MockSettingTab, editorInfoField: mockEditorInfoField,
    Modal: class {}, Notice: class {}, Setting: MockSetting, App: class {}, Editor: class {}, TFile: class {}, getLanguage: () => uiLanguage, requireApiVersion: version => modernSettingsApi && version === '1.13.0' };
  if (request === '@codemirror/view') return { EditorView: MockCM, ViewPlugin: {fromClass: () => ({external: true})}, WidgetType: class {}, Decoration: {none: [], replace: () => ({range:()=>({})}), set:()=>[]} };
  return orig.call(this, request, parent, main);
};
const { default: Linker } = require('../main.js');
Module._load = orig;

const activeFile = { path: 'test.md', extension: 'md' };
const stateForDoc = (doc, info = {file: activeFile}) => ({doc, field: field => {
  assert.equal(field, mockEditorInfoField); return info;
}});
const paste = (event, editor, info = {file: activeFile, editor}) => {
  editor.listSelections ??= () => [{anchor:{line:0,ch:0},head:{line:0,ch:0}}];
  return mockEvents['editor-paste'](event, editor, info);
};
const app = {
  metadataCache: { getFirstLinkpathDest() { return null; } },
  workspace: {
    getActiveFile: () => activeFile,
    getLeavesOfType: () => [],
    onLayoutReady: () => {},
    on: (event, listener) => { mockEvents[event] = listener; return {event}; }
  },
  vault: { getMarkdownFiles: () => [] }
};

(async () => {
  const plugin = new Linker();
  plugin.app = app;
  await plugin.onload();
  assert.equal(typeof updateCallback, 'function');
  assert.equal(typeof mockEvents['editor-paste'], 'function');
  assert.equal(typeof commands['convert-current-note'].editorCallback, 'function');
  assert.equal(typeof commands['convert-entire-vault'].callback, 'function');
  assert.equal(typeof commands['fetch-web-title'].editorCheckCallback, 'function');
  assert.equal(typeof commands['refresh-web-title'].editorCheckCallback, 'function');
  assert.equal(typeof commands['clean-web-link'].editorCheckCallback, 'function');
  assert.equal(typeof commands['clean-current-note'].editorCheckCallback, 'function');
  assert.equal(typeof commands['clean-entire-vault'].checkCallback, 'function');
  assert.equal(commands['clean-entire-vault'].checkCallback(true), false);
  assert.equal(commands['clean-current-note'].editorCheckCallback(true, {}, {file:activeFile}), false);
  assert.equal(commands['clean-web-link'].editorCheckCallback(true, {}, {file:activeFile}), false);
  assert.equal(typeof mockEvents['editor-menu'], 'function');
  assert.equal(typeof commands['insert-external-file-link'].editorCallback, 'function');
  assert.equal(typeof commands['insert-external-folder-link'].editorCallback, 'function');
  assert.equal(plugin.settings.language, 'auto');
  assert.equal(plugin.settings.externalFormat, 'markdown');
  assert.equal(plugin.settings.externalEnabled, true);
  assert.match(commands['convert-current-note'].name, /Предпросмотр/);
  assert.equal(typeof settingTab.display, 'function');

  // The nested automatic-YouTube switch follows the master switch without
  // clearing the previously saved automatic preference.
  settingTab.display();
  const youtubeMaster = renderedSettings.find(setting => setting.name === 'Включить поддержку YouTube')?.control;
  const youtubeHeadingIndex = renderedSettings.findIndex(setting => setting.name === 'YouTube');
  const youtubeMasterIndex = renderedSettings.findIndex(setting => setting.name === 'Включить поддержку YouTube');
  const youtubeAutomaticIndex = renderedSettings.findIndex(setting => setting.name === 'Автоматически встраивать при вставке и вводе');
  assert.ok(youtubeHeadingIndex >= 0 && youtubeHeadingIndex < youtubeMasterIndex);
  assert.ok(youtubeMasterIndex < youtubeAutomaticIndex);
  assert.ok(!renderedSettings.some(setting => setting.name?.includes('↳')));
  const youtubeAuto = renderedSettings[youtubeAutomaticIndex]?.control;
  assert.ok(youtubeMaster && youtubeAuto);
  assert.equal(youtubeAuto.disabled, false);
  await youtubeMaster.change(false);
  assert.equal(plugin.settings.automaticYouTube, false);
  assert.equal(youtubeAuto.disabled, true);
  assert.equal(plugin.settings.pasteYouTube, true);
  await youtubeMaster.change(true);
  assert.equal(plugin.settings.automaticYouTube, true);
  assert.equal(youtubeAuto.disabled, false);

  // Every section is available to the native settings index, whether open
  // or not. The same row callback as the legacy UI saves and applies changes.
  modernSettingsApi = true;
  const listDefinitions = items => items.flatMap(item => item.items ? [item, ...listDefinitions(item.items)] : [item]);
  const all = listDefinitions(settingTab.getSettingDefinitions());
  assert.equal(all.filter(item=>item.type==='page').length,2);
  assert.ok(all.some(item=>item.name==='Внешние файлы и папки' && item.type==='page'));
  const keys=['automaticWiki','processNewNotes','showConversionRibbon','automaticWebTitles','currentNoteWebTitles',
    'webTitleContextMenu','automaticYouTube','pasteYouTube','externalEnabled','externalFormat','externalOpenMode',
    'cleanerEnabled','cleanerAutoPaste','cleanerExcluded','cleanerAdd','alwaysEmbed','alwaysLink'];
  const {tr} = require('../main.js').__test;
  for(const key of keys){
    const definition=all.find(item=>item.name===tr(plugin.settings,key));
    assert.ok(definition?.render && definition.searchable!==false,'Missing indexed control: '+key);
  }
  const masterRow = all.find(item=>item.name===tr(plugin.settings,'automaticYouTube'));
  const dependentRow = all.find(item=>item.name===tr(plugin.settings,'pasteYouTube'));
  const renderControl = definition=>{const setting=new MockSetting();definition.render(setting);return setting.control;};
  const master=renderControl(masterRow),dependent=renderControl(dependentRow);
  await master.change(false);
  assert.equal(dependent.disabled,true);
  assert.equal(plugin.settings.pasteYouTube,true);
  await master.change(true);
  assert.equal(dependent.disabled,false);
  const titleSwitch=renderControl(all.find(item=>item.name===tr(plugin.settings,'automaticWebTitles')));
  const previousTitle=plugin.settings.automaticWebTitles;
  await titleSwitch.change(!previousTitle);
  assert.equal(storedData.automaticWebTitles,!previousTitle);
  await titleSwitch.change(previousTitle);
  const languageControl=renderControl(all.find(item=>item.name===tr(plugin.settings,'language')));
  const previousLanguage=plugin.settings.language;
  await languageControl.change('en');
  assert.equal(storedData.language,'en');
  assert.ok(settingTab.updatedDefinitions.some(item=>item.name==='External files and folders'));
  await languageControl.change(previousLanguage);
  assert.equal(storedData.language,previousLanguage);
  modernSettingsApi = false;
  console.log('Native settings definitions, legacy parity and side effects passed.');

  // Simulate picking a file from Obsidian's [[autocomplete]]. In this case
  // autocomplete inserts only the filename; the closing ]] already exists.
  const doc = {
    length: '[[photo.png]]'.length,
    toString: () => '[[photo.png]]',
    lineAt: () => ({ text: '[[photo.png]]' })
  };
  let patch = null;
  const view = { hasFocus: true, state: stateForDoc(doc), dispatch: changes => {patch = changes.changes;} };
  updateCallback({transactions:[],docChanged: true, view, state: stateForDoc(doc), changes: {
    iterChanges(callback) { callback(2, 2, 2, 11, {toString:()=> 'photo.png'}); }
  }});
  await Promise.resolve();
  assert.deepEqual(patch, [{from:0,to:0,insert:'!'}]);

  // Paste an entire valid YouTube URL into a blank Markdown note.
  let pasted = null, prevented = false;
  const editor = {getValue:()=>'',getCursor:()=>({line:0,ch:0}), replaceSelection:x=>{pasted=x;}};
  paste({
    defaultPrevented:false, preventDefault(){prevented=true;},
    clipboardData:{files:[],getData:()=> 'https://youtu.be/dQw4w9WgXcQ'}
  },editor);
  assert.equal(prevented, true);
  assert.equal(pasted, '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)');

  // Explicit custom rules must precede the early YouTube paste interception.
  const priorCleaner = plugin.settings.cleaner;
  plugin.settings.cleaner = {...priorCleaner, enabled:true, cleanOnPaste:true,
    customRules:[{id:'custom-1',domains:['youtu.be'],remove:['t'],keep:[]}]};
  pasted = null; prevented = false;
  paste({defaultPrevented:false, preventDefault(){prevented=true;},
    clipboardData:{files:[],getData:()=> 'https://youtu.be/dQw4w9WgXcQ?t=30&si=demo'}},editor);
  assert.equal(prevented,true);
  assert.equal(pasted,'![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)');
  plugin.settings.cleaner = priorCleaner;

  // Replacing selected text on its own line should still embed the video.
  pasted = null;
  paste({
    defaultPrevented:false, preventDefault(){},
    clipboardData:{files:[],getData:()=> 'https://youtu.be/dQw4w9WgXcQ'}
  }, { getValue:()=> 'selected', getCursor:(which)=>({line:0,ch:which==='to'?8:0}), replaceSelection:x=>{pasted=x;} });
  assert.equal(pasted, '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)');

  // No interception if user is editing a code block.
  let protectedPaste = false;
  paste({
    defaultPrevented:false, preventDefault(){protectedPaste=true;},
    clipboardData:{files:[],getData:()=> 'https://youtu.be/dQw4w9WgXcQ'}
  },{
    getValue:()=> '```\n\n```', getCursor:()=>({line:1,ch:0}), replaceSelection:()=>{throw new Error('Should not insert')}
  });
  assert.equal(protectedPaste, false);

  // Editor update listener and the explicit paste handler must both respect
  // the nested "automatic on paste and typing" preference.
  const url = 'https://youtu.be/dQw4w9WgXcQ';
  const expectedEmbed = '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';
  async function simulateEditorTyping(text, inserted = text, start = 0, end = text.length) {
    const doc = {
      length: text.length,
      toString: () => text,
      lineAt: () => ({text})
    };
    let patch = null;
    const view = { hasFocus: true, state: stateForDoc(doc), dispatch: transaction => { patch = transaction.changes; } };
    updateCallback({transactions:[],docChanged:true, view, state:stateForDoc(doc), changes:{
      iterChanges(callback) { callback(0, 0, start, end, {toString:() => inserted}); }
    }});
    await Promise.resolve();
    return patch ? require('@codemirror/state').EditorState.create({doc:text})
      .update({changes:patch}).state.doc.toString() : text;
  }

  assert.equal(await simulateEditorTyping(url), expectedEmbed);
  // Entering characters one by one must not rewrite a URL prematurely.
  assert.equal(await simulateEditorTyping(url, 'Q', url.length - 1, url.length), url);
  // Once the user finishes typing with whitespace, auto conversion may run.
  assert.equal(await simulateEditorTyping(url + ' ', ' ', url.length, url.length + 1), expectedEmbed + ' ');

  // Simulate real disjoint CodeMirror edits and inspect the dispatched
  // transaction, not just the resulting text.
  async function simulateChanges(before, changes) {
    const {EditorState} = require('@codemirror/state');
    const state = EditorState.create({doc:before, extensions:[mockEditorInfoField]});
    const tx = state.update({changes});
    let dispatched = null;
    const view = {hasFocus:true,state:tx.state,dispatch(spec){dispatched=spec.changes;}};
    updateCallback({transactions:[tx],docChanged:true,view,state:tx.state,changes:tx.changes});
    await Promise.resolve();
    return {text:dispatched ? tx.state.update({changes:dispatched}).state.doc.toString() : tx.state.doc.toString(),dispatched};
  }
  const between = '[[a]] [[old.png]] [[b]]';
  const multi = await simulateChanges(between,[
    {from:3,insert:'.png'},{from:between.lastIndexOf(']]'),insert:'.pdf'}]);
  assert.equal(multi.text,'![[a.png]] [[old.png]] ![[b.pdf]]');
  assert.deepEqual(multi.dispatched,[{from:0,to:0,insert:'!'},{from:'[[a.png]] [[old.png]] '.length,to:'[[a.png]] [[old.png]] '.length,insert:'!'}]);
  const pastedLines = await simulateChanges('',[{from:0,insert:'plain\n[[new.png]]\n[[next.pdf]]'}]);
  assert.equal(pastedLines.text,'plain\n![[new.png]]\n![[next.pdf]]');
  const newline = await simulateChanges(url,[{from:url.length,insert:'\n'}]);
  assert.equal(newline.text,expectedEmbed+'\n');
  const adjacent = await simulateChanges('[[old.png]]',[{from:11,insert:' '}]);
  assert.equal(adjacent.text,'[[old.png]] ');
  assert.equal(adjacent.dispatched,null);
  const mid = '[[a]]\n'+url+'\n[[b]]';
  const mixed = await simulateChanges(mid,[{from:3,insert:'.png'},{from:mid.lastIndexOf(']]'),insert:'.pdf'}]);
  assert.equal(mixed.text,'![[a.png]]\n'+url+'\n![[b.pdf]]');
  console.log('Disjoint editor changes, exact patches and multiline paste checks passed.');
  // A06: the same relative link resolves differently in the active pane
  // and in the editor that actually emitted the update.
  const sourceFile = {path:'other/source.md',extension:'md'};
  const sourceEditor = {};
  const sourceInfo = {file:sourceFile,editor:sourceEditor};
  const originalResolver = app.metadataCache.getFirstLinkpathDest;
  const paths = [];
  app.metadataCache.getFirstLinkpathDest = (_target,path) => {
    paths.push(path);
    return {extension:path === sourceFile.path ? 'png' : 'md'};
  };
  async function originChange(info, beforeDispatch) {
    const state = EditorState.create({doc:'',extensions:info ? [mockEditorInfoField.init(()=>info)] : []});
    const tx = state.update({changes:{from:0,insert:'[[relative]]'}});
    let patch = null;
    const origin = {hasFocus:true,state:tx.state,dispatch(spec){patch=spec.changes;}};
    updateCallback({transactions:[tx],docChanged:true,view:origin,state:tx.state,changes:tx.changes});
    beforeDispatch?.(origin);
    await Promise.resolve();
    return patch;
  }
  assert.deepEqual(await originChange(sourceInfo),[{from:0,to:0,insert:'!'}]);
  assert.deepEqual(paths,['other/source.md']);
  assert.equal(await originChange(null),null,'No originating context must not use active file');
  assert.equal(await originChange({file:null}),null);
  assert.equal(await originChange(sourceInfo,()=>{sourceInfo.file=activeFile;}),null,'Same document, different file');
  sourceInfo.file=sourceFile;
  assert.equal(await originChange(sourceInfo,()=>{sourceFile.path='other/renamed.md';}),null,'Renamed file');
  sourceFile.path='other/source.md';
  assert.equal(await originChange(sourceInfo,()=>{sourceInfo.editor={};}),null,'Replaced editor');
  sourceInfo.editor=sourceEditor;
  assert.equal(await originChange(sourceInfo,view=>{view.hasFocus=false;}),null);
  assert.equal(await originChange(sourceInfo,view=>{view.state=view.state.update({changes:{from:0,insert:'x'}}).state;}),null);
  assert.deepEqual(paths,['other/source.md'],'Stale events must not resolve links');
  app.metadataCache.getFirstLinkpathDest = originalResolver;

  let originPaste = null;
  const pasteEditor = {listSelections:()=>[{}],getValue:()=>'',getCursor:()=>({line:0,ch:0}),replaceSelection:value=>{originPaste=value;}};
  function originPasteEvent(info) {
    let prevented = false;
    mockEvents['editor-paste']({
      defaultPrevented:false, preventDefault(){prevented=true;},
      clipboardData:{files:[],getData:()=>url}
    },pasteEditor,info);
    return prevented;
  }
  assert.equal(originPasteEvent({file:sourceFile,editor:pasteEditor}),true);
  assert.equal(originPaste,expectedEmbed);
  originPaste=null;
  assert.equal(originPasteEvent(undefined),false);
  assert.equal(originPasteEvent({file:null,editor:pasteEditor}),false);
  assert.equal(originPasteEvent({file:sourceFile,editor:{}}),false);
  assert.equal(originPasteEvent({file:{path:'other/image.png',extension:'png'},editor:pasteEditor}),false);
  assert.equal(originPaste,null);
  console.log('Originating editor context and stale/missing context checks passed.');

  // A07: history replay is not new typing. Real CodeMirror transactions
  // carry undo/redo annotations; a normal insertion still converts.
  async function replay(event) {
    const state = EditorState.create({doc:expectedEmbed,extensions:[mockEditorInfoField]});
    const tx = state.update({changes:{from:0,to:state.doc.length,insert:url},userEvent:event});
    let patch = null;
    const view = {hasFocus:true,state:tx.state,dispatch(spec){patch=spec.changes;}};
    updateCallback({transactions:[tx],docChanged:true,view,state:tx.state,changes:tx.changes});
    await Promise.resolve();
    return patch;
  }
  assert.equal(await replay('undo'),null);
  assert.equal(await replay('redo'),null);
  assert.ok((await replay('input.paste')).length);
  pasteEditor.listSelections=()=>[{},{}];
  assert.equal(originPasteEvent({file:sourceFile,editor:pasteEditor}),false);
  assert.equal(originPaste,null);
  console.log('Undo/redo history and multi-selection paste guard checks passed.');

  plugin.settings.pasteYouTube = false;
  assert.equal(await simulateEditorTyping(url), url);
  // Automatic Wiki attachment rules must continue to work independently.
  assert.equal(await simulateEditorTyping('[[photo.png]]'), '![[photo.png]]');
  // Explicit preview-and-convert commands retain YouTube conversion.
  const manual = require('../main.js').__test.transformText(url, activeFile.path, app, plugin.settings);
  assert.equal(manual.text, expectedEmbed);

  let interception = false, inserted = false;
  paste({
    defaultPrevented:false, preventDefault(){interception=true;},
    clipboardData:{files:[],getData:()=>url}
  }, {replaceSelection(){inserted=true;}});
  assert.equal(interception,false);
  assert.equal(inserted,false);

  plugin.settings.pasteYouTube = true;
  plugin.settings.automaticYouTube = false;
  assert.equal(await simulateEditorTyping(url),url);
  assert.equal(require('../main.js').__test.transformText(url, activeFile.path, app, plugin.settings).text,url);
  plugin.settings.automaticWiki = false;
  assert.equal(await simulateEditorTyping('[[photo.png]]'),'[[photo.png]]');
  plugin.settings.automaticWiki = true;
  plugin.settings.automaticYouTube = true;
  assert.equal(await simulateEditorTyping(url),expectedEmbed);
  plugin.settings.pasteYouTube = false;
  await plugin.saveSettings();
  assert.equal(storedData.pasteYouTube,false);
  // Existing settings are preserved by reload, no migration required.
  const persistedPlugin = new Linker();
  persistedPlugin.app = app;
  await persistedPlugin.onload();
  assert.equal(persistedPlugin.settings.automaticYouTube,true);
  assert.equal(persistedPlugin.settings.pasteYouTube,false);

  // Explicit language override persists for the next plugin load.
  storedData = {language:'en'};
  const enPlugin = new Linker();
  enPlugin.app = app;
  await enPlugin.onload();
  assert.match(commands['convert-current-note'].name, /Preview/);
  assert.equal(enPlugin.settings.language, 'en');
  uiLanguage = 'en';
  storedData = {language:'ru'};
  const ruPlugin = new Linker();
  ruPlugin.app = app;
  await ruPlugin.onload();
  assert.match(commands['convert-entire-vault'].name, /Предпросмотр/);
  // New language preferences persist across plugin loads and affect commands.
  storedData = { language: 'es' };
  const esPlugin = new Linker();
  esPlugin.app = app;
  await esPlugin.onload();
  assert.match(commands['convert-current-note'].name, /Vista previa/);
  storedData = { language: 'zh-CN' };
  const zhPlugin = new Linker();
  zhPlugin.app = app;
  await zhPlugin.onload();
  assert.match(commands['convert-entire-vault'].name, /预览/);
  console.log('YouTube toggle, live-typing and 15+ integration smoke checks passed.');
  {
    // A05: test persisted JSON at the actual plugin load boundary as well as
    // the pure normalizer. None of these loads may rewrite the stored data.
    const { normalizeSettings, transformText } = require('../main.js').__test;
    const expectedDefaults = {
      cleaner: {enabled:false,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]},
      language: 'auto', externalEnabled: true, externalFormat: 'markdown',
      externalOpenMode: 'open', automaticWiki: true, automaticWebTitles:false, currentNoteWebTitles:false, webTitleContextMenu:true, processNewNotes:false, showConversionRibbon:true, automaticYouTube: true,
      pasteYouTube: true,
      rules: {markdown:'link',image:'embed',pdf:'embed',video:'embed',audio:'embed',other:'link'},
      additionalEmbedExtensions: '', additionalLinkExtensions: ''
    };
    const invalidRoots = [null, undefined, [], [1], 0, true, 'broken'];
    for (const raw of invalidRoots) {
      assert.deepEqual(normalizeSettings(raw), expectedDefaults);
      storedData = raw;
      const instance = new Linker();
      instance.app = app;
      await instance.onload();
      assert.deepEqual(instance.settings, expectedDefaults);
      assert.equal(storedData, raw, 'Loading must not save repaired settings');
    }

    const valid = {
      cleaner: {enabled:true,cleanOnPaste:true,disabledBuiltinIds:['tracking'],excludedDomains:['example.com'],customRules:[{id:'custom-1',domains:['example.org'],remove:['ref'],keep:['id']}]},
      language: 'zh-CN', externalEnabled: false, externalFormat: 'wiki',
      externalOpenMode: 'reveal', automaticWiki: false, automaticWebTitles:true, currentNoteWebTitles:true, webTitleContextMenu:false, processNewNotes:true, showConversionRibbon:false, automaticYouTube: false,
      pasteYouTube: true, rules: {markdown:'embed',image:'link',pdf:'link',video:'link',audio:'link',other:'embed'},
      additionalEmbedExtensions: '.epub, tif', additionalLinkExtensions: 'PDF; zip',
      futureOption: {enabled: true}
    };
    assert.deepEqual(normalizeSettings(valid), valid);

    // A disabled ribbon must not be registered while Obsidian is loading.
    // Re-enabling it later registers exactly one item for this instance.
    storedData = {...valid};
    const hiddenInstance = new Linker();
    hiddenInstance.app = app;
    const registrationsBefore = ribbonRegistrations;
    await hiddenInstance.onload();
    assert.equal(ribbonRegistrations, registrationsBefore);
    hiddenInstance.settings.showConversionRibbon = true;
    await hiddenInstance.saveSettings();
    assert.equal(ribbonRegistrations, registrationsBefore + 1);
    const ribbon = lastRibbon;
    assert.equal(ribbon.classList.contains('linker-conversion-ribbon'), true);
    assert.equal(ribbon.classList.contains('linker-conversion-ribbon-hidden'), false);
    hiddenInstance.settings.showConversionRibbon = false;
    await hiddenInstance.saveSettings();
    assert.equal(ribbon.classList.contains('linker-conversion-ribbon-hidden'), true);
    hiddenInstance.settings.showConversionRibbon = true;
    await hiddenInstance.saveSettings();
    assert.equal(ribbon.classList.contains('linker-conversion-ribbon-hidden'), false);
    assert.equal(ribbon.classList.contains('linker-conversion-ribbon'), true);
    assert.equal(lastRibbon, ribbon);
    assert.equal(ribbonRegistrations, registrationsBefore + 1);
    assert.deepEqual(storedData.cleaner, valid.cleaner);
    hiddenInstance.settings.cleaner.enabled = false;
    await hiddenInstance.saveSettings();
    const cleanerReload = new Linker();
    cleanerReload.app = app;
    await cleanerReload.onload();
    assert.deepEqual(cleanerReload.settings.cleaner, {...valid.cleaner, enabled:false});

    for (const language of ['auto','en','ru','es','zh-CN']) {
      assert.equal(normalizeSettings({language}).language, language);
    }
    for (const key of ['externalEnabled','automaticWiki','automaticYouTube','pasteYouTube','processNewNotes','showConversionRibbon','automaticWebTitles','webTitleContextMenu','currentNoteWebTitles']) {
      for (const value of [false,true]) assert.equal(normalizeSettings({[key]:value})[key],value);
      for (const value of [null,0,1,'false',{},[]]) {
        assert.equal(normalizeSettings({[key]:value})[key],expectedDefaults[key]);
      }
    }
    for (const key of ['language','externalFormat','externalOpenMode','additionalEmbedExtensions','additionalLinkExtensions']) {
      for (const value of [null,0,false,{},[]]) {
        assert.equal(normalizeSettings({[key]:value})[key],expectedDefaults[key]);
      }
    }
    for (const key of ['language','externalFormat','externalOpenMode']) {
      assert.equal(normalizeSettings({[key]:'invalid'})[key],expectedDefaults[key]);
    }
    for (const value of [null,[],0,'broken']) {
      assert.deepEqual(normalizeSettings({rules:value}).rules,expectedDefaults.rules);
    }
    for (const key of Object.keys(expectedDefaults.rules)) {
      for (const value of ['link','embed']) assert.equal(normalizeSettings({rules:{[key]:value}}).rules[key],value);
      for (const value of [null,0,false,'invalid',{},[]]) {
        assert.equal(normalizeSettings({rules:{[key]:value}}).rules[key],expectedDefaults.rules[key]);
      }
    }

    const mixed = {language:42, externalEnabled:false, externalFormat:'wiki',
      externalOpenMode:'invalid', automaticWiki:true, automaticYouTube:false,
      pasteYouTube:'false', additionalEmbedExtensions:[], additionalLinkExtensions:'pdf',
      rules:{image:'link',pdf:null,futureRule:'keep'}, futureOption:'keep'};
    const snapshot = JSON.stringify(mixed);
    storedData = mixed;
    const repaired = new Linker();
    repaired.app = app;
    await repaired.onload();
    assert.equal(JSON.stringify(mixed),snapshot);
    assert.equal(storedData,mixed);
    assert.deepEqual(repaired.settings, {
      ...expectedDefaults, externalEnabled:false, externalFormat:'wiki', automaticYouTube:false,
      additionalLinkExtensions:'pdf', rules:{...expectedDefaults.rules,image:'link',futureRule:'keep'},
      futureOption:'keep'
    });
    assert.equal(transformText('[[x.pdf]] [[x.png]] [[x.mp3]]',activeFile.path,app,repaired.settings).text,
      '[[x.pdf]] [[x.png]] ![[x.mp3]]');
    settingTab.display(); // invalid input must not break settings UI initialization
    await repaired.saveSettings();
    assert.deepEqual(storedData,repaired.settings);
    assert.equal(storedData.futureOption,'keep');
    const reloaded = new Linker();
    reloaded.app = app;
    await reloaded.onload();
    assert.deepEqual(reloaded.settings,repaired.settings);
    reloaded.settings.rules.image='embed';
    assert.equal(repaired.settings.rules.image,'link');
    const first = normalizeSettings(null), second = normalizeSettings(null);
    first.rules.image='link';
    assert.equal(second.rules.image,'embed');
    assert.equal(normalizeSettings(null).rules.image,'embed');

    const inherited = Object.create({automaticWiki:false, rules:{image:'link'}});
    assert.deepEqual(normalizeSettings(inherited),expectedDefaults);
    const special = JSON.parse('{"__proto__":{"automaticWiki":false},"rules":{"__proto__":{"image":"link"}}}');
    const safe = normalizeSettings(special);
    assert.equal(Object.getPrototypeOf(safe),Object.prototype);
    assert.equal(Object.getPrototypeOf(safe.rules),Object.prototype);
    assert.equal(safe.automaticWiki,true);
    assert.equal(safe.rules.image,'embed');
    assert.equal(({}).automaticWiki,undefined);
    console.log('Settings normalization, load/save compatibility and independent defaults passed.');
  }

})().catch(err=>{console.error(err);process.exitCode=1;});
