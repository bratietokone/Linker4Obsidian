import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';
import fixture from '../fixtures/test-vault.cjs';

describe('Link Cleaner in the selected Obsidian test vault', () => {
  const vault = getTestVault();
  const run = (callback, input = {}) => evalInObsidian({vaultPath:vault.path, callback, input});

  it('renders general and external settings and keeps toggle side effects and persistence', async () => {
    const result = await run(async ({app, lib:{waitUntil}}) => {
      const plugin=app.plugins.plugins.linker;
      const previous=JSON.parse(JSON.stringify(plugin.settings));
      const row=name=>[...document.querySelectorAll('.setting-item')].find(el=>
        el.querySelector('.setting-item-name')?.textContent?.trim()===name);
      const toggle=name=>row(name)?.querySelector('.checkbox-container');
      const nav=name=>[...document.querySelectorAll('button')].find(el=>el.textContent?.trim()===name)??row(name);
      const assert=(value,message)=>{if(!value)throw Error(message)};
      const saved=async(key,value)=>{
        for(let i=0;i<60;i++){
          if((await plugin.loadData())?.[key]===value)return;
          await new Promise(resolve=>window.setTimeout(resolve,50));
        }
        throw Error('Value not saved: '+key);
      };
      try {
        Object.assign(plugin.settings,{language:'en',automaticYouTube:true,pasteYouTube:true,externalEnabled:true});
        await plugin.saveSettings();
        app.setting.open();
        app.setting.openTabById('linker');
        if(!toggle('Enable YouTube embedding'))nav('General')?.click();
        await waitUntil({message:'General settings missing',predicate:()=>!!toggle('Enable YouTube embedding')});
        toggle('Enable YouTube embedding').click();
        await saved('automaticYouTube',false);
        assert(plugin.settings.pasteYouTube,'YouTube preference reset');
        const dependent=toggle('Automatically embed on paste and typing');
        assert(dependent,'Automatic YouTube option missing');
        // The saved preference is retained while the master is disabled.
        assert(dependent.classList.contains('is-enabled'),'Disabled option lost its displayed value');
        toggle('Enable YouTube embedding').click();
        await saved('automaticYouTube',true);
        const external=nav('External files and folders');
        assert(external,'External navigation missing');
        external.click();
        await waitUntil({message:'External settings missing',predicate:()=>!!toggle('Enable external links')});
        toggle('Enable external links').click();
        await saved('externalEnabled',false);
        const format=row('Format for new external links')?.querySelector('select');
        assert(format,'External format missing');
        const next=format.value==='markdown'?'wiki':'markdown';
        format.value=next;format.dispatchEvent(new Event('change',{bubbles:true}));
        await saved('externalFormat',next);
        return true;
      } finally {
        app.setting.close();
        Object.assign(plugin.settings,previous);
        await plugin.saveSettings();
      }
    });
    expect(result).toBe(true);
  });

  it('saves master and built-in switches, validates rules, and restores them on plugin reload', async () => {
    const result = await run(async ({app, lib:{waitUntil}}) => {
      let plugin = app.plugins.plugins.linker;
      const previous = JSON.parse(JSON.stringify(plugin.settings.cleaner));
      const language = plugin.settings.language;
      const baseline = {enabled:false,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]};
      const ensure = (value, message) => {
        if (!value) throw new Error(message);
        return value;
      };
      const label = el => el?.textContent?.trim();
      const button = (scope, text) => ensure([...scope.querySelectorAll('button')]
        .find(el=>label(el)===text), 'Missing button: ' + text);
      const row = (scope, text) => ensure([...scope.querySelectorAll('.setting-item')]
        .find(el=>label(el.querySelector('.setting-item-name') ?? el)===text), 'Missing setting: ' + text);
      const toggle = text => ensure(row(document,text).querySelector('.checkbox-container'), 'Missing toggle: ' + text);
      const field = (scope, text) => ensure(row(scope,text).querySelector('input[type="text"]'), 'Missing input: ' + text);
      const fill = (scope, text, value) => {
        const input = field(scope,text);
        input.value = value;
        input.dispatchEvent(new Event('input',{bubbles:true}));
      };
      const assertField = (scope, name, ...messages) => {
        const input = field(scope,name);
        const error = ensure(row(scope,name).querySelector('.linker-cleaner-field-error'), 'Missing error element: ' + name);
        ensure(input.getAttribute('aria-describedby')?.split(' ').includes(error.id), 'Error not associated with ' + name);
        ensure(messages.length ? input.getAttribute('aria-invalid')==='true' : !input.hasAttribute('aria-invalid'),
          'Wrong field validity: ' + name);
        const actual = label(error);
        if (!messages.length) ensure(!actual, 'Stale error: ' + name);
        else for (const message of messages) ensure(actual?.includes(message), 'Missing diagnostic: ' + message);
      };
      const ruleModal = () => [...document.querySelectorAll('.modal')]
        .find(el=>el.querySelector('h2')?.textContent?.trim()==='Edit cleaning rule');
      const awaitModal = async () => {
        await waitUntil({message:'Rule editor did not appear',predicate:()=>Boolean(ruleModal())});
        return ruleModal();
      };
      const awaitClosed = () => waitUntil({message:'Rule editor remained open',predicate:()=>!ruleModal()});
      const saved = async (predicate, message) => {
        for (let i=0;i<60;i++) {
          const value = (await plugin.loadData())?.cleaner;
          if (value && predicate(value)) return;
          await new Promise(resolve=>setTimeout(resolve,50));
        }
        throw new Error(message);
      };
      const open = async () => {
        app.setting.open();
        app.setting.openTabById('linker');
        const visible = () => [...document.querySelectorAll('.setting-item-name')].some(el=>label(el)==='Enable link cleaning');
        const nav=()=>[...document.querySelectorAll('button')].find(el=>label(el)==='Link Cleaner') ??
          [...document.querySelectorAll('.setting-item')].find(el=>label(el.querySelector('.setting-item-name'))==='Link Cleaner');
        await waitUntil({message:'Cleaner navigation missing',predicate:()=>visible()||!!nav()});
        if (!visible()) ensure(nav(),'Cleaner navigation missing').click();
        await waitUntil({message:'Cleaner settings not visible',predicate:visible});
      };
      try {
        plugin.settings.language = 'en';
        plugin.settings.cleaner = baseline;
        await plugin.saveSettings();
        await open();
        const initiallyOff = !toggle('Enable link cleaning').classList.contains('is-enabled');
        const manualHint = document.body.textContent.includes('Existing links and notes are not scanned.');
        ensure(!toggle('Clean links on paste').classList.contains('is-enabled'),'Paste cleaning was not opt-in');
        toggle('Enable link cleaning').click();
        await saved(v=>v.enabled,'Master switch was not saved');
        toggle('Clean links on paste').click();
        await saved(v=>v.cleanOnPaste,'Paste switch was not saved');
        toggle('General tracking parameters').click();
        await saved(v=>v.disabledBuiltinIds.includes('tracking'),'Built-in change was not saved');
        toggle('YouTube tracking parameters').click();
        await saved(v=>v.disabledBuiltinIds.includes('youtube-share'),'YouTube change was not saved');

        fill(document,'Excluded domains','bad/domain, 123, example.org');
        const exclusionApply = button(row(document,'Excluded domains'),'Apply');
        assertField(document,'Excluded domains','bad/domain','without a path','123','valid domain');
        ensure(exclusionApply.disabled,'Invalid exclusion Apply was not disabled');
        exclusionApply.click();
        ensure(plugin.settings.cleaner.excludedDomains.length===0,'Invalid exclusion saved');
        fill(document,'Excluded domains',' Example.NET, example.net ');
        assertField(document,'Excluded domains');
        ensure(!exclusionApply.disabled,'Exclusion Apply stayed disabled after correction');
        exclusionApply.click();
        await saved(v=>JSON.stringify(v.excludedDomains)==='["example.net"]','Exclusion was not normalized and saved');

        button(document,'Add rule').click();
        let modal = await awaitModal();
        const apply = button(modal,'Apply');
        ensure(apply.disabled,'Empty new draft can be saved');
        ensure(![...modal.querySelectorAll('.linker-cleaner-field-error')].some(el=>label(el)), 'New empty draft shows an error');
        assertField(modal,'Domains');
        assertField(modal,'Remove parameters');
        assertField(modal,'Keep parameters');

        fill(modal,'Domains','123');
        fill(modal,'Remove parameters','123');
        assertField(modal,'Domains','123','valid domain');
        assertField(modal,'Remove parameters');
        ensure(apply.disabled,'Invalid domain Apply was not disabled');
        apply.click();
        ensure(ruleModal() && plugin.settings.cleaner.customRules.length===0,'Invalid rule accepted');
        fill(modal,'Domains','HTTPS://example.org, example.org/page, *.example.org, example.org:443');
        assertField(modal,'Domains','HTTPS://example.org','without a protocol','example.org/page','without a path',
          '*.example.org','subdomains are included automatically','example.org:443','without a port');
        fill(modal,'Domains','EXAMPLE.ORG');
        assertField(modal,'Domains');
        ensure(!apply.disabled,'Valid numerical parameter was rejected');
        fill(modal,'Remove parameters','*, ref=123, *utm');
        fill(modal,'Keep parameters','my param');
        assertField(modal,'Remove parameters','A bare *','ref=123','parameter name only','*utm','at the end');
        assertField(modal,'Keep parameters','my param','Use letters');
        assertField(modal,'Domains');
        ensure(apply.disabled,'Invalid pattern Apply was not disabled');
        apply.click();
        ensure(ruleModal() && plugin.settings.cleaner.customRules.length===0,'Invalid pattern accepted');
        fill(modal,'Remove parameters','');
        assertField(modal,'Remove parameters');
        ensure(apply.disabled,'Invalid keep pattern can be saved');
        fill(modal,'Keep parameters','');
        assertField(modal,'Keep parameters');
        ensure(label(modal.querySelector('.linker-cleaner-empty-hint.linker-cleaner-field-error'))?.includes('at least one parameter'),
          'Missing empty rule error');
        ensure(apply.disabled,'Empty edited draft can be saved');
        fill(modal,'Keep parameters','id');
        ensure(!apply.disabled,'Keep-only rule was rejected');
        ensure(!label(modal.querySelector('.linker-cleaner-empty-hint')),'Empty warning stayed visible');
        fill(modal,'Keep parameters','');
        fill(modal,'Domains','');
        fill(modal,'Remove parameters','com, id');
        fill(modal,'Test URL','https://example.com/?com=123&id=42');
        const warnings = [...modal.querySelectorAll('.linker-cleaner-warning')].map(label);
        ensure(warnings.some(text=>text?.includes('applies to all sites')),'Missing global warning');
        ensure(warnings.some(text=>text?.includes('Potentially functional parameters')),'Missing functional warning');
        ensure(!apply.disabled,'Advisory warning prevented Apply');
        ensure(label(modal.querySelector('.linker-cleaner-preview-url'))==='https://example.com/','Incorrect preview');
        fill(modal,'Keep parameters','id');
        ensure(label(modal.querySelector('.linker-cleaner-preview-url'))==='https://example.com/?id=42','Keep priority failed');
        fill(modal,'Test URL','https://example.net/?com=123');
        ensure(label(modal).includes('Excluded domain'),'Exclusion preview failed');
        fill(modal,'Test URL','https://example.com/?token=demo&com=123');
        ensure(label(modal).includes('Protected or ambiguous URL'),'Protected preview failed');
        ensure(plugin.settings.cleaner.customRules.length===0,'Preview saved a draft');
        fill(modal,'Domains','EXAMPLE.ORG');
        fill(modal,'Remove parameters','Ref, ref, campaign_*');
        fill(modal,'Keep parameters','id');
        button(modal,'Apply').click();
        await awaitClosed();
        await saved(v=>v.customRules.length===1,'Custom rule not saved');

        button(row(document,'example.org'),'Edit').click();
        modal = await awaitModal();
        fill(modal,'Remove parameters','cancelled');
        button(modal,'Cancel').click();
        await awaitClosed();
        toggle('Enable link cleaning').click();
        await saved(v=>!v.enabled,'Disabled master was not saved');

        app.setting.close();
        await app.plugins.disablePlugin('linker');
        await app.plugins.enablePlugin('linker');
        plugin = ensure(app.plugins.plugins.linker,'Could not reload Linker');
        const restored = JSON.parse(JSON.stringify(plugin.settings.cleaner));
        await open();
        const offAfterReload = !toggle('Enable link cleaning').classList.contains('is-enabled');
        button(row(document,'example.org'),'Delete').click();
        await saved(v=>v.customRules.length===0,'Rule deletion was not saved');
        return {initiallyOff,manualHint,restored,offAfterReload,deleted:plugin.settings.cleaner.customRules.length===0};
      } finally {
        if (ruleModal()) button(ruleModal(),'Cancel').click();
        app.setting.close();
        if (!app.plugins.plugins.linker) await app.plugins.enablePlugin('linker');
        plugin = app.plugins.plugins.linker;
        plugin.settings.cleaner = previous;
        plugin.settings.language = language;
        await plugin.saveSettings();
      }
    });
    expect(result).toEqual({initiallyOff:true,manualHint:true,offAfterReload:true,deleted:true,
      restored:{enabled:false,cleanOnPaste:true,disabledBuiltinIds:['tracking','youtube-share'],
        excludedDomains:['example.net'],customRules:[{id:'custom-1',domains:['example.org'],
          remove:['ref','campaign_*'],keep:['id']}]}});
  });

  it.each([
    ['en','Link Cleaner','Enable link cleaning','Add rule','Edit cleaning rule','Domains','Apply','Cancel',
      'Enter a valid domain, for example example.com.'],
    ['ru','Очистка ссылок','Включить очистку ссылок','Добавить правило','Редактор правила очистки','Домены','Применить','Отмена',
      'Укажите корректный домен, например example.com.'],
    ['es','Limpieza de enlaces','Activar limpieza de enlaces','Añadir regla','Editar regla de limpieza','Dominios','Aplicar','Cancelar',
      'Introduce un dominio válido, por ejemplo example.com.'],
    ['zh-CN','链接清理','启用链接清理','添加规则','编辑清理规则','域名','应用','取消',
      '请输入有效的域名，例如 example.com。']
  ])('shows the section, master switch and localized diagnostic in %s', async (language, section, master, add, title, domains, apply, cancel, diagnostic) => {
    const found = await run(async ({app, lib:{waitUntil}, language, section, master, add, title, domains, apply, cancel, diagnostic}) => {
      const plugin = app.plugins.plugins.linker;
      const previous = plugin.settings.language;
      const button = (scope, text) => [...scope.querySelectorAll('button')].find(el=>el.textContent?.trim()===text);
      const editor = () => [...document.querySelectorAll('.modal')].find(el=>el.querySelector('h2')?.textContent?.trim()===title);
      try {
        plugin.settings.language = language;
        await plugin.saveSettings();
        app.setting.open();
        app.setting.openTabById('linker');
        const masterVisible = () => [...document.querySelectorAll('.setting-item')].some(el=>
          el.querySelector('.setting-item-name')?.textContent?.trim()===master &&
          Boolean(el.querySelector('.checkbox-container')));
        if (!masterVisible()) {
          const tab = button(document,section) ?? [...document.querySelectorAll('.setting-item')].find(el=>
            el.querySelector('.setting-item-name')?.textContent?.trim()===section);
          if (!tab) return false;
          tab.click();
        }
        await waitUntil({message:'Localized cleaner settings missing',predicate:masterVisible});
        const masterFound = masterVisible();
        const addButton = button(document,add);
        if (!masterFound || !addButton) return false;
        addButton.click();
        await waitUntil({message:'Localized rule editor did not appear',predicate:()=>Boolean(editor())});
        const modal = editor();
        const field = [...modal.querySelectorAll('.setting-item')].find(el=>
          el.querySelector('.setting-item-name')?.textContent?.trim()===domains);
        const input = field?.querySelector('input[type="text"]');
        if (!input) return false;
        input.value = '123';
        input.dispatchEvent(new Event('input',{bubbles:true}));
        return field.querySelector('.linker-cleaner-field-error')?.textContent?.includes(diagnostic) &&
          input.getAttribute('aria-invalid')==='true' && button(modal,apply)?.disabled===true;
      } finally {
        const modal = editor();
        if (modal) button(modal,cancel)?.click();
        app.setting.close();
        plugin.settings.language = previous;
        await plugin.saveSettings();
      }
    }, {language, section, master, add, title, domains, apply, cancel, diagnostic});
    expect(found).toBe(true);
  });

  it('does not silently clean the shared manual fixture or intercept a tracked URL', async () => {
    const result = await run(async ({app, fixturePrefix,obsidianModule,note,url}) => {
      const plugin=app.plugins.plugins.linker;
      const previous={...plugin.settings,cleaner:JSON.parse(JSON.stringify(plugin.settings.cleaner))};
      let file, leaf;
      try {
        Object.assign(plugin.settings,{automaticWiki:false,automaticYouTube:false,
          automaticWebTitles:false,currentNoteWebTitles:false,processNewNotes:false});
        plugin.settings.cleaner={enabled:true,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]};
        await plugin.saveSettings();
        file=await app.vault.create(fixturePrefix + 'e2e-cleaner-shared-fixture.md',note);
        leaf=app.workspace.getLeaf(false);
        await leaf.openFile(file);
        const view=leaf.view;
        if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('No Markdown editor');
        await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
        view.editor.focus();
        const transfer=new DataTransfer();
        transfer.setData('text/plain',url);
        const event=new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true});
        app.workspace.trigger('editor-paste',event,view.editor,view);
        return {content:view.editor.getValue(),prevented:event.defaultPrevented};
      } finally {
        if (leaf && file && leaf.view.file?.path===file.path) leaf.detach();
        if (file) await app.vault.delete(file);
        Object.assign(plugin.settings,previous);
        await plugin.saveSettings();
      }
    },{note:fixture.cleanerNote,url:fixture.trackedUrl});
    expect(result).toEqual({content:fixture.cleanerNote,prevented:false});
  });
});
