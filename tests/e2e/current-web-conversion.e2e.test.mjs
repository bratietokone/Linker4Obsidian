import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

// All scenarios use a disposable vault, native modal controls and synthetic
// HTTP responses. Never use the actual system clipboard or an external site.
describe('Linker: current-note category selection and web title preview',()=>{
  const vault=getTemporaryVault();
  it.each([
    'cancel-selection','local-only','cancel-fetch','cancel-preview',
    'apply-source','apply-preview','stale-source','vault'
  ])('%s preserves consent and confirmed-write boundaries',async scenario=>{
    const result=await evalInObsidian({
      vaultPath:vault.path,input:{scenario},
      callback:async({app,obsidianModule,lib:{waitUntil},scenario})=>{
        const plugin=app.plugins.plugins.linker;
        const previous={...plugin.settings,rules:{...plugin.settings.rules}};
        const service=plugin.webTitleService, originalRequest=service.request;
        const prefix='https://example.com/linker-current-'+scenario+'-';
        const a=prefix+'a',b=prefix+'b',c=prefix+'c',d=prefix+'d';
        // Give every scenario its own extension. The harness shares a vault
        // across cases; delayed editor saves or retained fixture notes must
        // not become eligible for the later whole-vault operation.
        const extension='linkercurrentwebfixture'+scenario.replace(/-/g,'');
        const wiki='[[attachment.'+extension+']]';
        const youtube='https://youtu.be/dQw4w9WgXcQ';
        const embed='![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';
        const labeled='[Keep my title]('+prefix+'labeled)';
        const protectedText='~~~md\n'+prefix+'protected\n~~~';
        const local='http://127.0.0.1:8080/';
        const links=scenario==='cancel-fetch'?[a,b,c,d]:[a,b];
        const raw=[wiki,youtube,...links,labeled,protectedText,local].join('\n');
        const mode=scenario==='apply-preview'?'preview':'source';
        const calls=[],waits=new Map();
        const response=(html,status=200)=>({status,headers:{'content-type':'text/html'},
          text:html,arrayBuffer:new TextEncoder().encode(html).buffer});
        const assert=(condition,message)=>{if(!condition)throw Error(message)};
        const same=(actual,expected,message)=>assert(JSON.stringify(actual)===JSON.stringify(expected),message);
        const pause=()=>new Promise(resolve=>setTimeout(resolve,80));
        let file,leaf,view;
        const titles=['Process current note','Fetching web page titles',
          'Convert links in the current note?','Convert links in the entire vault?'];
        const findModal=title=>[...document.querySelectorAll('.modal')].find(el=>
          el.querySelector('h2')?.textContent?.trim()===title);
        const waitModal=async title=>{
          await waitUntil({message:'Missing modal: '+title,predicate:()=>Boolean(findModal(title))});
          return findModal(title);
        };
        const button=(modal,label)=>{
          const el=[...modal.querySelectorAll('button')].find(el=>el.textContent?.trim()===label);
          assert(el,'Missing '+label+' button');return el;
        };
        const toggle=(modal,label)=>{
          const row=[...modal.querySelectorAll('.setting-item')].find(el=>
            el.querySelector('.setting-item-name')?.textContent?.trim().startsWith(label+' ('));
          const control=row?.querySelector('.checkbox-container');
          assert(control,'Missing category toggle: '+label);return control;
        };
        const categoryRows=modal=>[...modal.querySelectorAll('.setting-item')]
          .filter(row=>row.querySelector('.checkbox-container'));
        const counts=modal=>Object.fromEntries(categoryRows(modal).map(row=>{
          const name=row.querySelector('.setting-item-name')?.textContent?.trim() ?? '';
          const match=/^(.+) \((\d+)\)$/.exec(name);
          assert(match,'Missing category count in heading');
          return [match[1],Number(match[2])];
        }));
        const read=()=>mode==='source'?view.editor.getValue():app.vault.read(file);
        const noModal=async()=>await waitUntil({message:'Conversion modal stayed open',
          predicate:()=>!titles.some(title=>findModal(title))});
        const noticeAfter=async(old,prefix)=>await waitUntil({message:'Missing completion notice: '+prefix,
          predicate:()=>[...document.querySelectorAll('.notice')].some(el=>!old.has(el)&&el.textContent?.startsWith(prefix))});
        service.request=url=>{
          calls.push(url);
          return new Promise(resolve=>waits.set(url,resolve));
        };
        try{
          Object.assign(plugin.settings,{language:'en',automaticWebTitles:false,currentNoteWebTitles:true,
            processNewNotes:false,showConversionRibbon:true,automaticWiki:true,
            automaticYouTube:scenario!=='vault',pasteYouTube:false,
            additionalEmbedExtensions:extension,additionalLinkExtensions:'',
            rules:{markdown:'link',image:'link',pdf:'link',video:'link',audio:'link',other:'link'}});
          await plugin.saveSettings();
          file=await app.vault.create('e2e-current-web-'+scenario+'.md',raw);
          leaf=app.workspace.getLeaf('tab');await leaf.openFile(file);
          view=leaf.view;
          assert(view instanceof obsidianModule.MarkdownView,'Missing fixture editor');
          await view.setState({...view.getState(),file:file.path,mode},{history:false});
          app.workspace.setActiveLeaf(leaf,{focus:true});
          if(mode==='source')view.editor.focus();
          same(await read(),raw,'Fixture modified before consent');
          if(scenario==='vault'){
            app.commands.executeCommandById('linker:convert-entire-vault');
            const modal=await waitModal(titles[3]);
            const description=modal.querySelector('p')?.textContent ?? '';
            const previewNotes=[...modal.querySelectorAll('li')].map(el=>el.textContent ?? '');
            // Do not weaken the fail-closed scope check. Include the count
            // and number of preview rows for diagnosis without logging URLs
            // or note contents.
            assert(description.startsWith('1 changes in 1 notes.'),
              'Unexpected whole-vault scope: '+(description.match(/^\d+ changes in \d+ notes\./)?.[0] ?? 'unrecognized count')+
              '; preview rows='+previewNotes.length);
            assert(previewNotes.length===1 && previewNotes[0].startsWith(file.path+' — '),
              'Whole-vault preview does not identify exactly the intended fixture');
            same(calls,[],'Whole-vault preview initiated web requests');
            const old=new Set(document.querySelectorAll('.notice'));
            button(modal,'Apply').click();
            await noticeAfter(old,'Linker: converted 1 links.');
            same(await read(),raw.replace(wiki,'!'+wiki),'Whole-vault changed web URLs');
            same(calls,[],'Whole-vault apply initiated web requests');
            return {scenario,passed:true};
          }
          // Both entry points must share the same selection workflow.
          if(scenario==='cancel-selection') {
            assert(app.commands.executeCommandById('linker:convert-current-note'),'Command unavailable');
          }else{
            const ribbon=document.querySelector('.linker-conversion-ribbon');
            assert(ribbon,'Missing ribbon');ribbon.click();
          }
          const choice=await waitModal(titles[0]);
          same(counts(choice),{'Wiki links and attachments':1,'YouTube embedding':1,'Web page titles':links.length},
            'Incorrect category counts');
          same(categoryRows(choice).map(row=>row.querySelector('.setting-item-description')?.textContent?.trim()),[
            'Convert links into embedded attachments according to your configured rules.',
            'Replace eligible YouTube links with embedded video players.',
            'Retrieve page titles and replace plain URLs with titled Markdown links.'
          ],'Incorrect category explanations');
          assert(choice.textContent.includes('A preview of the result will be shown before any changes are made.'),'Missing preview explanation');
          assert(choice.textContent.includes('Retrieving titles sends requests to the destination websites and requires internet access.'),'Missing network disclosure');
          assert(choice.textContent.includes('If a site is unavailable, the original URL remains unchanged.'),'Missing failure explanation');
          same(calls,[],'Request started before consent');
          same(await read(),raw,'Selection dialog modified the note');
          if(scenario==='cancel-selection'){
            // No selected categories must disable Prepare preview.
            for(const label of ['Wiki links and attachments','YouTube embedding','Web page titles'])toggle(choice,label).click();
            assert(button(choice,'Prepare preview').disabled,'Prepare preview enabled without categories');
            toggle(choice,'Web page titles').click();
            assert(!button(choice,'Prepare preview').disabled,'Prepare preview stayed disabled after selection');
            button(choice,'Cancel').click();await noModal();
            same(calls,[],'Cancelled selection initiated a request');
            same(await read(),raw,'Cancelled selection modified the note');
            // A second invocation proves that cancellation released the lock.
            document.querySelector('.linker-conversion-ribbon').click();
            button(await waitModal(titles[0]),'Cancel').click();await noModal();
            return {scenario,passed:true};
          }
          if(scenario==='local-only')toggle(choice,'Web page titles').click();
          // For mixed apply select web and Wiki, leave YouTube unchanged.
          if(scenario==='apply-source')toggle(choice,'YouTube embedding').click();
          button(choice,'Prepare preview').click();
          if(scenario==='local-only'){
            const final=await waitModal(titles[2]);
            same(calls,[],'Deselected web category initiated a request');
            same(await read(),raw,'Local preview modified note');
            assert(final.querySelector('p')?.textContent?.startsWith('2 changes proposed.'),'Wrong local preview count');
            const old=new Set(document.querySelectorAll('.notice'));
            button(final,'Apply').click();await noticeAfter(old,'Linker: applied 2 changes.');
            same(await read(),raw.replace(wiki,'!'+wiki).replace(youtube,embed),'Wrong local-only output');
            same(calls,[],'Local apply initiated a request');
            return {scenario,passed:true};
          }
          const fetching=await waitModal(titles[1]);
          const started=Math.min(3,links.length);
          await waitUntil({message:'Fixture requests did not start',predicate:()=>calls.length===started});
          same(calls,links.slice(0,started),'Wrong network targets');
          same(await read(),raw,'Fetching modified the note');
          assert(fetching.textContent.includes('Processed 0 of '+links.length+' links.'),'Initial progress missing');
          if(scenario==='cancel-fetch'){
            waits.get(a)(response('<title>First title</title>'));
            await waitUntil({message:'Progress not updated',predicate:()=>fetching.textContent.includes('Processed 1 of 4 links.')});
            // One free slot can legitimately start the fourth request. Check
            // cancellation separately with the requests still outstanding.
            await waitUntil({message:'Fourth request not submitted',predicate:()=>calls.length===4});
            button(fetching,'Cancel').click();await noModal();
            for(const resolve of waits.values())resolve(response('<title>Late title</title>'));
            await waitUntil({message:'Fixture requests did not drain',predicate:()=>service.active.size===0});
            await pause();same(await read(),raw,'Late response modified cancelled note');
            assert(!findModal(titles[2]),'Cancelled fetch opened final preview');
            document.querySelector('.linker-conversion-ribbon').click();
            button(await waitModal(titles[0]),'Cancel').click();await noModal();
            return {scenario,passed:true};
          }
          waits.get(a)(response('<title>Fixture title</title>'));
          waits.get(b)(response('<title>Failure</title>',503));
          const final=await waitModal(titles[2]);
          const count=scenario==='apply-source'?2:3;
          assert(final.querySelector('p')?.textContent?.startsWith(count+' changes proposed.'),'Wrong final count');
          assert(final.textContent.includes('Could not retrieve 1 titles; those URLs remain unchanged.'),'Partial failure not reported');
          same(await read(),raw,'Final preview modified the note');
          same(calls,[a,b],'Unexpected request during preview');
          if(scenario==='cancel-preview'){
            button(final,'Cancel').click();await noModal();
            same(await read(),raw,'Cancelled final preview modified note');
          }else if(scenario==='stale-source'){
            // Simulate an edit from outside the confirmation dialog.
            view.editor.replaceRange('\nChanged after preview',view.editor.offsetToPos(raw.length));
            const old=new Set(document.querySelectorAll('.notice'));
            button(final,'Apply').click();
            await noticeAfter(old,'Linker: the note or conversion settings changed.');
            same(await read(),raw+'\nChanged after preview','Stale plan overwrote the edit');
          }else{
            const expected=raw.replace(wiki,'!'+wiki).replace(a,'[Fixture title]('+a+')');
            const output=scenario==='apply-source'?expected:expected.replace(youtube,embed);
            const old=new Set(document.querySelectorAll('.notice'));
            button(final,'Apply').click();await noticeAfter(old,'Linker: applied '+count+' changes.');
            same(await read(),output,'Wrong confirmed output or protected text changed');
          }
          same(calls,[a,b],'Final confirmation initiated additional requests');
          return {scenario,passed:true};
        }finally{
          for(const title of titles){
            const modal=findModal(title);
            if(modal)[...modal.querySelectorAll('button')].find(el=>el.textContent?.trim()==='Cancel')?.click();
          }
          for(const resolve of waits.values())resolve(response(''));
          // Keep the fake transport installed until in-flight fixture jobs
          // finish and cancelled conversion workers have observed closure.
          await pause();
          await waitUntil({message:'Fixture requests still active',predicate:()=>service.active.size===0&&service.queue.length===0});
          service.request=originalRequest;
          Object.assign(plugin.settings,previous);await plugin.saveSettings();
          if(leaf)leaf.detach();
          if(file&&app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
        }
      }
    });
    expect(result).toEqual({scenario,passed:true});
  });
});
