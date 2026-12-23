import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';

describe('Link Cleaner current-note preview', () => {
  const vault=getTestVault();
  it.each(['apply-selection','cancel','stale-content','stale-rules','pagination'])('%s',async scenario=>{
    const result=await evalInObsidian({
      vaultPath:vault.path,input:{scenario},
      callback:async({app,fixturePrefix,obsidianModule,lib:{waitUntil},scenario})=>{
        const plugin=app.plugins.plugins.linker, previous={...plugin.settings};
        const service=plugin.webTitleService, originalRequest=service.request;
        const calls=[];
        service.request=async url=>{calls.push(url);throw Error('Unexpected request')};
        const tracked='https://example.com/a?id=42&utm_source=fixture#part';
        const clean='https://example.com/a?id=42#part';
        const youtube='https://youtu.be/dQw4w9WgXcQ?t=30&si=fixture';
        const cleanYT='https://youtu.be/dQw4w9WgXcQ?t=30';
        const labeled='[Keep label](<'+tracked+'> "Description")';
        const cleanLabel='[Keep label](<'+clean+'> "Description")';
        const excluded='https://excluded.example/?utm_source=fixture';
        const signed=tracked.replace('#part','&token=demo#part');
        const base=[tracked,labeled,youtube,signed,excluded,'`'+tracked+'`','~~~',''+tracked,'~~~'].join('\n');
        const raw=scenario==='pagination'?Array(51).fill(tracked).join('\n'):base;
        let file,leaf;
        const check=(ok,message)=>{if(!ok)throw Error(message)};
        const modal=()=>[...document.querySelectorAll('.modal')].find(el=>
          el.querySelector('h2')?.textContent?.trim()==='Clean links in current note');
        const button=label=>{
          const el=[...modal().querySelectorAll('button')].find(el=>el.textContent?.trim()===label);
          check(el,'Missing '+label+' button');return el;
        };
        const toggles=()=>[...modal().querySelectorAll('.linker-cleaner-batch-list input[type="checkbox"]')];
        const closed=()=>waitUntil({message:'Cleaner preview remained open',predicate:()=>!modal()});
        try {
          Object.assign(plugin.settings,{language:'en',automaticWiki:false,automaticYouTube:false,
            automaticWebTitles:false,currentNoteWebTitles:false,processNewNotes:false,
            cleaner:{enabled:false,cleanOnPaste:false,disabledBuiltinIds:[],excludedDomains:['excluded.example'],customRules:[]}});
          await plugin.saveSettings();
          file=await app.vault.create(fixturePrefix + 'e2e-cleaner-current-'+scenario+'.md',raw);
          leaf=app.workspace.getLeaf('tab');await leaf.openFile(file);
          const view=leaf.view;
          check(view instanceof obsidianModule.MarkdownView,'Missing fixture editor');
          await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
          app.workspace.setActiveLeaf(leaf,{focus:true});view.editor.focus();
          const editor=view.editor;
          const available=()=>app.commands.commands['linker:clean-current-note'].editorCheckCallback(true,editor,view);
          const open=async()=>{
            check(available(),'Command unavailable');
            check(app.commands.executeCommandById('linker:clean-current-note'),'Command did not execute');
            await waitUntil({message:'No cleaner preview',predicate:()=>!!modal()});
          };
          check(!available(),'Command available while cleaner is disabled');
          plugin.settings.cleaner.enabled=true;
          Object.assign(plugin.settings,{automaticWiki:true,automaticYouTube:true,automaticWebTitles:true});
          await plugin.saveSettings();
          await open();
          check(editor.getValue()===raw,'Preview changed note');
          check(!available(),'Conversion lock missing');
          check(toggles().length===(scenario==='pagination'?50:3),'Unexpected number of eligible link rows');
          const first=modal().querySelector('.linker-cleaner-link-row');
          check(first.firstElementChild===toggles()[0],'Link checkbox is not first');
          check(parseFloat(getComputedStyle(first.closest('.linker-cleaner-card')).paddingLeft)>=8,'Link card has no inner spacing');
          const boxes=[...modal().querySelectorAll('.linker-cleaner-comparison')];
          check(boxes.every(el=>Math.abs(el.getBoundingClientRect().width-boxes[0].getBoundingClientRect().width)<2),'URL comparison boxes differ in width');
          check([...modal().querySelectorAll('.linker-cleaner-footer button')].filter(el=>el.offsetWidth>0).at(-1).textContent==='Cancel','Cancel must be last');
          check(first.querySelector('.linker-cleaner-before').textContent===tracked&&
            first.querySelector('.linker-cleaner-after .linker-cleaner-preview-url').textContent===clean,'Missing exact URL diff');
          check(first.querySelector('del')?.textContent==='&utm_source=fixture','Removed parameter not highlighted');
          const after=first.querySelector('.linker-cleaner-after .linker-cleaner-preview-url');
          const probe=document.createElement('span');
          probe.style.color='var(--text-success, var(--text-normal))';
          after.append(probe);
          try { check(getComputedStyle(after).color===getComputedStyle(probe).color,'Cleaned URL does not use theme success color'); }
          finally { probe.remove(); }
          check(button('Select all').disabled&&!button('Deselect all').disabled,'Initial full selection controls incorrect');
          if(scenario==='cancel'){
            button('Deselect all').click();check(button('Apply').disabled,'Apply enabled with no selected links');
            check(button('Deselect all').disabled&&!button('Select all').disabled,'Empty selection controls incorrect');
            button('Select all').click();check(!button('Apply').disabled,'Apply stayed disabled after selection');
            button('Cancel').click();await closed();
            check(editor.getValue()===raw,'Cancellation changed content');
            await open();button('Cancel').click();await closed();
          }else if(scenario==='stale-content'){
            // A concurrent edit (not the cleaner) invalidates the entire preview.
            editor.cm.dispatch({changes:{from:0,insert:'New text\n'},userEvent:'input.type'});
            button('Apply').click();await closed();
            check(editor.getValue()==='New text\n'+raw,'Stale preview wrote content');
          }else if(scenario==='stale-rules'){
            plugin.settings.cleaner.customRules=[{id:'custom-1',domains:[],remove:['id'],keep:[]}];
            await plugin.saveSettings();
            button('Apply').click();await closed();
            check(editor.getValue()===raw,'Changed rules allowed stale apply');
          }else{
            let expected;
            if(scenario==='pagination'){
              button('Deselect all').click();button('Next').click();
              check(toggles().length===1,'Incorrect page 2');
              toggles()[0].click();button('Previous').click();
              expected=Array(50).fill(tracked).concat(clean).join('\n');
            }else{
              const label=first.querySelector('.setting-item-name label');
              check(label?.control===toggles()[0],'Line label not associated with checkbox');
              label.click(); // leave the first URL intact
              check(!toggles()[0].checked&&!button('Select all').disabled,'Line label did not deselect link');
              expected=raw.replace(labeled,cleanLabel).replace(youtube,cleanYT);
            }
            button('Apply').click();await closed();
            await waitUntil({message:'Selected cleanup mismatch',predicate:()=>editor.getValue()===expected});
            editor.undo();await waitUntil({message:'Undo did not restore note',predicate:()=>editor.getValue()===raw});
            editor.redo();await waitUntil({message:'Redo did not restore selected edits',predicate:()=>editor.getValue()===expected});
          }
          check(available(),'Lock not released');
          check(calls.length===0,'Offline cleanup initiated title lookup');
          return true;
        }finally{
          if(modal())button('Cancel').click();
          service.request=originalRequest;Object.assign(plugin.settings,previous);await plugin.saveSettings();
          if(leaf)leaf.detach();
          if(file&&app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
        }
      }
    });
    expect(result).toBe(true);
  });
});
