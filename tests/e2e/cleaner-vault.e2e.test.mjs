import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';

describe('Link Cleaner whole-vault preview (managed fixture writes only)',()=>{
  const vault=getTestVault();
  it.each(['apply-selection','cancel','stale-note','stale-rules','stop'])('%s',async scenario=>{
    const passed=await evalInObsidian({vaultPath:vault.path,input:{scenario},callback:async({app,fixturePrefix,obsidianModule,lib:{waitUntil},scenario})=>{
      const plugin=app.plugins.plugins.linker, previous={...plugin.settings};
      const service=plugin.webTitleService, originalRequest=service.request;
      const originalProcess=app.vault.process;
      const calls=[],writes=[];
      service.request=async url=>{calls.push(url);throw Error('Unexpected request')};
      const a='https://example.com/a?id=42&utm_source=fixture#part';
      const ac='https://example.com/a?id=42#part';
      const b='[Keep label](<https://example.org/b?fbclid=x&x=2> "Title")';
      const bc='[Keep label](<https://example.org/b?x=2> "Title")';
      const signed=a.replace('#part','&token=demo#part');
      const raw=[a,b,signed,'`'+a+'`'].join('\n');
      const expected=raw.replace(a,ac).replace(b,bc);
      const prefix='e2e-linker-vault-cleaner-'+scenario+'-';
      const files=[];
      let leaf, unblock, ownedModal, entered=false;
      const assert=(ok,message)=>{if(!ok)throw Error(message)};
      const modal=()=>[...document.querySelectorAll('.modal')].find(el=>
        ['Clean links in entire vault','Select links','Confirm vault cleaning','Link cleaning results'].includes(el.querySelector('h2')?.textContent?.trim()));
      const button=(label,scope=modal())=>{
        const el=[...scope.querySelectorAll('button')].find(el=>el.textContent?.trim()===label||el.getAttribute('aria-label')===label);
        assert(el,'Missing button: '+label);return el;
      };
      const row=path=>{
        const el=[...modal().querySelectorAll('.linker-cleaner-batch-list .setting-item')].find(el=>
          el.getAttribute('data-note-path')===path);
        assert(el,'Missing managed note row: '+path);return el;
      };
      const toggle=el=>{const t=el.querySelector('input[type="checkbox"]');assert(t,'Missing toggle');return t};
      const search=value=>{
        const el=modal().querySelector('input[type="text"]');
        assert(el,'Missing search input');
        el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}));
      };
      const closed=()=>waitUntil({message:'Cleaner vault modal remained open',predicate:()=>!modal()});
      const report=()=>waitUntil({message:'Cleaner result missing',predicate:()=>modal()?.querySelector('h2')?.textContent==='Link cleaning results'});
      const available=()=>app.commands.commands['linker:clean-entire-vault'].checkCallback(true);
      try{
        Object.assign(plugin.settings,{language:'en',automaticWiki:false,automaticYouTube:false,
          automaticWebTitles:false,currentNoteWebTitles:false,processNewNotes:false,
          cleaner:{enabled:false,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]}});
        await plugin.saveSettings();
        const first=await app.vault.create(fixturePrefix + prefix+'a.md',raw);files.push(first);
        const second=await app.vault.create(fixturePrefix + prefix+'b.md',raw);files.push(second);
        const untouched=await app.vault.create(fixturePrefix + prefix+'c.md',raw);files.push(untouched);
        leaf=app.workspace.getLeaf('tab');await leaf.openFile(first);
        const view=leaf.view;assert(view instanceof obsidianModule.MarkdownView,'No fixture editor');
        await view.setState({...view.getState(),file:first.path,mode:'source'},{history:false});
        app.workspace.setActiveLeaf(leaf,{focus:true});view.editor.focus();
        const editor=view.editor;
        // Intercept disk writes to fail immediately if any non-fixture note
        // is targeted. The existing permanent-vault verifier is a second guard.
        const allowed=new Set([second.path, ...(scenario==='stale-note'?[untouched.path]:[])]);
        app.vault.process=async function(file,fn){
          assert(allowed.has(file.path),'Attempted out-of-scope write: '+file.path);
          if(scenario==='stop'){
            entered=true;
            await new Promise(resolve=>{unblock=resolve});
          }
          return originalProcess.call(this,file,text=>{const result=fn(text);writes.push(file.path);return result});
        };
        assert(!available(),'Vault command enabled with master off');
        plugin.settings.cleaner.enabled=true;
        Object.assign(plugin.settings,{automaticWiki:true,automaticYouTube:true,automaticWebTitles:true});
        await plugin.saveSettings();
        const open=async()=>{
          assert(available(),'Command unavailable');
          // Capture only the modal opened by this synchronous command dispatch.
          // In failure cleanup call its public close(), not an assumed host DOM button.
          const originalOpen=obsidianModule.Modal.prototype.open;
          ownedModal=undefined;
          obsidianModule.Modal.prototype.open=function(...args){
            ownedModal??=this;
            return originalOpen.apply(this,args);
          };
          try{
            assert(app.commands.executeCommandById('linker:clean-entire-vault'),'Command not dispatched');
          }finally{obsidianModule.Modal.prototype.open=originalOpen}
          assert(ownedModal,'Vault modal not captured');
          await waitUntil({message:'Vault preview missing',predicate:()=>!!modal()?.querySelector('input[type="text"]')||available()});
          assert(modal()?.querySelector('input[type="text"]'),
            'Vault command ended before preview; modal titles: '+[...document.querySelectorAll('.modal h2')].map(e=>e.textContent).join(' | ')+
            '; Linker notices: '+[...document.querySelectorAll('.notice')].map(e=>e.textContent).filter(t=>t?.startsWith('Linker:')).join(' | '));
        };
        const confirm=async count=>{
          button('Continue').click();
          assert(modal()?.querySelector('h2')?.textContent==='Confirm vault cleaning','Missing separate confirmation');
          assert(writes.length===0,'Confirmation changed files');
          button('Clean '+count+' links').click();
        };
        const metric=label=>[...modal().querySelectorAll('.linker-cleaner-metric')].find(el=>el.querySelector('span')?.textContent===label)?.querySelector('strong')?.textContent;
        await open();
        assert(button('Continue').disabled,'Vault preview selected notes by default');
        assert(button('Deselect all').disabled,'Empty vault selection can be cleared');
        button('Select all notes').click();
        assert(button('Select all notes').disabled&&!button('Deselect all').disabled,'Full vault selection controls incorrect');
        button('Deselect all').click();
        assert(button('Continue').disabled&&button('Deselect all').disabled,'Clearing vault selection failed');
        assert(!available(),'Conversion lock missing');
        search(prefix);
        assert(row(first.path)&&row(second.path)&&row(untouched.path),'Missing managed fixture rows');
        assert(row(first.path).firstElementChild===toggle(row(first.path)),'Note checkbox is not first');
        const card=row(first.path).closest('.linker-cleaner-card');
        assert(card&&parseFloat(getComputedStyle(card).paddingLeft)>=8,'Note card has no inner spacing');
        assert(card.getBoundingClientRect().top>=modal().querySelector('.linker-cleaner-search-toolbar').getBoundingClientRect().bottom+4,
          'Search and card touch');
        assert(row(first.path).querySelector('.setting-item-name').textContent===first.name,'Note basename missing');
        assert(row(first.path).querySelector('.linker-cleaner-note-meta .linker-cleaner-note-folder'),'Note folder missing');
        assert(row(first.path).querySelector('.linker-cleaner-note-meta').textContent.includes('Selected links: 0 of 2'),'Note selection count missing');
        assert(getComputedStyle(modal().querySelector('.linker-cleaner-counters')).justifyContent==='flex-start','Counters not grouped');
        assert(modal().querySelector('.linker-cleaner-counters').children.length===2,'Separate counts missing');
        const footerButtons=()=>[...modal().querySelectorAll('.linker-cleaner-footer button')].filter(el=>el.offsetWidth>0);
        assert(footerButtons().at(-1).textContent==='Cancel','Cancel must be last');
        assert(editor.getValue()===raw&&await app.vault.read(second)===raw,'Preview changed note');
        if(scenario==='cancel'){
          toggle(row(first.path)).click();button('Continue').click();
          assert(modal()?.querySelector('h2')?.textContent==='Confirm vault cleaning','Missing confirmation');
          button('Cancel').click();await closed();
          await waitUntil({message:'Confirmation cancellation did not release lock',predicate:()=>available()});
          assert(editor.getValue()===raw&&await app.vault.read(second)===raw,'Cancelled preview modified note');
          await open();button('Cancel').click();await closed();
        }else if(scenario==='stale-rules'){
          toggle(row(second.path)).click();
          plugin.settings.cleaner.excludedDomains=['example.com'];
          await plugin.saveSettings();
          await confirm(2);await closed();
          assert(await app.vault.read(second)===raw,'Rule change allowed stale write');
        }else if(scenario==='stop'){
          toggle(row(second.path)).click();
          await confirm(2);
          await waitUntil({message:'Disk callback did not start',predicate:()=>entered});
          button('Stop after current note').click();
          unblock();unblock=undefined;
          await report();
          assert(await app.vault.read(second)===raw,'Stopped operation modified note');
          button('Close').click();await closed();
        }else if(scenario==='stale-note'){
          toggle(row(first.path)).click();toggle(row(second.path)).click();toggle(row(untouched.path)).click();
          await app.vault.modify(second,raw+'\nChanged after preview');
          await confirm(6);await report();
          assert(modal().textContent.includes(second.path),'Stale path not reported');
          assert(metric('Skipped/failed notes')==='1','Incorrect skipped count');
          assert(editor.getValue()===expected,'Open editor not updated');
          assert(await app.vault.read(second)===raw+'\nChanged after preview','Stale note overwritten');
          assert(await app.vault.read(untouched)===expected,'Stable closed note not updated');
          button('Close').click();await closed();
          assert(writes.length===1&&writes[0]===untouched.path,'Unexpected disk writes');
        }else{
          button('Select links',row(first.path)).click();
          const items=[...modal().querySelectorAll('.linker-cleaner-batch-list .setting-item')];
          assert(items.length===2,'Incorrect eligible link count');
          assert(modal().querySelector('h2').textContent==='Select links','Missing detail title');
          assert(items[1].firstElementChild===toggle(items[1]),'Link checkbox is not first');
          assert(parseFloat(getComputedStyle(items[1].closest('.linker-cleaner-card')).paddingLeft)>=8,'Link card has no inner spacing');
          assert(footerButtons().at(-1).textContent==='Cancel','Detail Cancel must be last');
          const boxes=[...modal().querySelectorAll('.linker-cleaner-comparison')];
          assert(boxes.length===2&&boxes.every(el=>Math.abs(el.getBoundingClientRect().width-boxes[0].getBoundingClientRect().width)<2),
            'URL comparison boxes differ in width');
          assert(items[1].querySelector('.linker-cleaner-before').textContent==='https://example.org/b?fbclid=x&x=2'&&
            items[1].querySelector('.linker-cleaner-after .linker-cleaner-preview-url').textContent==='https://example.org/b?x=2'&&
            items[1].querySelector('del')?.textContent==='fbclid=x&','Missing exact diff');
          assert(![...modal().querySelectorAll('button')].some(b=>b.textContent==='Continue'||b.textContent==='Apply'),'Detail exposes global apply');
          assert(button('Deselect all').disabled,'Empty detail selection can be cleared');
          button('Select all').click();
          assert(button('Select all').disabled&&!button('Deselect all').disabled,'Full detail selection controls incorrect');
          button('Deselect all').click();
          const item=[...modal().querySelectorAll('.linker-cleaner-link-row')][1];
          const label=item.querySelector('.setting-item-name label');
          assert(label?.control===toggle(item),'Line label not associated with checkbox');
          label.click();
          assert(toggle(item).checked&&!button('Deselect all').disabled,'Line label did not select link');
          button('Cancel').click();
          assert(!toggle(row(first.path)).checked&&!toggle(row(first.path)).indeterminate,'Cancel selection kept draft');
          button('Select links',row(first.path)).click();toggle([...modal().querySelectorAll('.linker-cleaner-batch-list .setting-item')][1]).click();
          button('Back to notes').click();
          assert(toggle(row(first.path)).indeterminate,'Back arrow did not retain selection');
          button('Select links',row(first.path)).click();
          button('Confirm selection').click();
          assert(toggle(row(first.path)).indeterminate,'Partial note not indicated');
          assert(modal().querySelector('input[type="text"]').value===prefix,'Search lost on returning to notes');
          assert(editor.getValue()===raw&&writes.length===0,'Selection modified a note');
          toggle(row(second.path)).click();
          button('Continue').click();
          assert(editor.getValue()===raw&&writes.length===0,'Early write at confirmation');
          button('Back to notes').click();
          assert(toggle(row(first.path)).indeterminate&&toggle(row(second.path)).checked,'Selection lost after returning from confirmation');
          await confirm(3);await report();
          assert(metric('Cleaned links')==='3'&&metric('Cleaned notes')==='2','Incorrect apply count');
          assert(editor.getValue()===raw.replace(b,bc),'Wrong selected editor links modified');
          assert(await app.vault.read(second)===expected,'Closed note not updated');
          button('Close').click();await closed();
          editor.undo();await waitUntil({message:'Open note undo failed',predicate:()=>editor.getValue()===raw});
          editor.redo();await waitUntil({message:'Open note redo failed',predicate:()=>editor.getValue()===raw.replace(b,bc)});
          assert(writes.length===1&&writes[0]===second.path,'Unexpected disk writes');
        }
        if(scenario!=='stale-note')assert(await app.vault.read(untouched)===raw,'Unselected fixture was changed');
        if(['cancel','stale-rules','stop'].includes(scenario))assert(writes.length===0,'Cancelled/stopped write occurred');
        await waitUntil({message:'Vault lock not released',predicate:()=>available()});
        assert(calls.length===0,'Cleaner initiated network requests');
        return true;
      }finally{
        try{
          // Closing first also cancels an outstanding apply before unblocking
          // its disk callback. Wait for the shared conversion lock to release
          // so an assertion failure cannot poison later suites.
          try{if(ownedModal&&!ownedModal.isDismissed)ownedModal.close()}
          finally{unblock?.()}
          if(ownedModal)await waitUntil({message:'Vault cleanup did not release lock',predicate:()=>available()});
        }finally{
          app.vault.process=originalProcess;service.request=originalRequest;
          Object.assign(plugin.settings,previous);await plugin.saveSettings();
          if(leaf)leaf.detach();
          for(const file of files)if(app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
        }
      }
    }});
    expect(passed).toBe(true);
  });
});
