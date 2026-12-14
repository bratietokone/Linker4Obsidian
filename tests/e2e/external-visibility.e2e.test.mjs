import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

// Regression for multiple local links disappearing in Live Preview while
// the same document remains intact in Reading View. No real files or shell
// launches: only synthetic paths and real Obsidian editor/DOM transitions.
describe('Linker: multi-link Live Preview visibility', () => {
  const vault = getTemporaryVault();
  it('keeps all four external links visible across cursor and mode changes', async () => {
    const result = await evalInObsidian({
      vaultPath:vault.path,
      callback:async ({app,obsidianModule,lib:{waitUntil}})=>{
        const plugin=app.plugins.plugins.linker;
        const previous={...plugin.settings};
        Object.assign(plugin.settings,{
          externalEnabled:true,automaticWiki:false,automaticYouTube:false
        });
        const source=[
          '# Native file smoke test','',
          '[[external:/tmp/linker-visibility/Sample file.txt|Sample file.txt]]','',
          '[Sample file.txt](<file:///tmp/linker-visibility/Sample%20file.txt>)','',
          '[Test folder](<file:///tmp/linker-visibility/Test%20folder>)','',
          '[Reveal-only.txt](<file:///tmp/linker-visibility/Reveal-only.txt>)','',
          'Ordinary text'
        ].join('\n');
        const file=await app.vault.create('e2e-live-preview-visibility.md',source);
        const other=await app.vault.create('e2e-live-preview-other.md','Other fixture');
        const leaf=app.workspace.getLeaf('tab');
        const failures=[];
        let expected=source;
        const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        const getView=()=>{
          if (!(leaf.view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture Markdown view');
          return leaf.view;
        };
        const live=async()=>{
          const view=getView();
          await view.setState({...view.getState(),file:file.path,mode:'source',source:false},{history:false});
          await waitUntil({message:'Live Preview did not activate',predicate:()=>Boolean(view.containerEl.querySelector('.markdown-source-view.is-live-preview'))});
          view.editor.focus();
          return view;
        };
        const inspect=async(stage)=>{
          await sleep(100);
          const view=getView();
          const content=view.containerEl.querySelector('.cm-content');
          const rendered=content?.innerText ?? '';
          const labels=['Sample file.txt','Test folder','Reveal-only.txt'];
          // Duplicate Sample file.txt appears in Wiki and Markdown formats.
          // Count occurrences by rendered LINE, not raw source repetitions.
          const lines=[...(content?.querySelectorAll('.cm-line')??[])].map(el=>el.innerText);
          const counts=labels.map(label=>lines.filter(line=>line.includes(label)).length);
          const cm=view.editor.cm;
          const missing=counts[0]!==2||counts[1]!==1||counts[2]!==1;
          if (missing||view.editor.getValue()!==expected) {
            failures.push({
              stage,counts,documentUnchanged:view.editor.getValue()===expected,
              cursor:view.editor.getCursor(),
              lines,rendered,
              visibleRanges:cm?.visibleRanges?.map(({from,to})=>({from,to})),
              widgets:[...(content?.querySelectorAll('[role="link"]')??[])].map(el=>({
                title:el.getAttribute('title'),text:el.innerText
              }))
            });
          }
        };
        try {
          await leaf.openFile(file);
          let view=await live();
          const move=async(line,ch,stage)=>{
            view.editor.setCursor({line,ch});
            await inspect(stage);
          };
          // The original screenshot showed the caret on the blank line
          // between the first two links. Keep every link in the viewport.
          await move(3,0,'blank between Wiki and Markdown');
          for (let cycle=0;cycle<2;cycle++) {
            for (const line of [2,4,6,8]) {
              await move(line,3,'cycle '+cycle+' inside '+line);
              await move(line+1,0,'cycle '+cycle+' after '+line);
            }
            await move(0,0,'cycle '+cycle+' heading');
            await move(10,4,'cycle '+cycle+' ordinary prose');
          }
          view.editor.replaceRange(' updated',{line:10,ch:13});
          expected=source+' updated';
          await inspect('unrelated prose edit');
          view.editor.undo();
          expected=source;
          await inspect('undo prose edit');
          plugin.settings.externalEnabled=false;
          plugin.refreshExternalLinkViews();
          await sleep(100);
          plugin.settings.externalEnabled=true;
          plugin.refreshExternalLinkViews();
          await move(3,0,'after disable and re-enable');
          await view.setState({...view.getState(),file:file.path,mode:'preview'},{history:false});
          await waitUntil({message:'Reading View did not activate',predicate:()=>Boolean(view.containerEl.querySelector('.markdown-preview-view'))&&view.getMode()==='preview'});
          const readingReady=()=>{
            const reading=view.containerEl.querySelector('.markdown-preview-view')?.innerText??'';
            return reading.split('Sample file.txt').length-1===2&&reading.includes('Test folder')&&reading.includes('Reveal-only.txt');
          };
          // Reading View rendering is asynchronous; wait for its content,
          // not merely the existence of the preview container.
          let readingVisible=false;
          try {
            await waitUntil({message:'Reading View fixture links not rendered',predicate:readingReady});
            readingVisible=true;
          } catch {
            // Keep the Live Preview diagnostics even if Reading View fails.
          }
          view=await live();
          await move(3,0,'after Reading View round trip');
          await leaf.openFile(other);
          await leaf.openFile(file);
          view=await live();
          await move(3,0,'after reopening note');
          return {failures,readingVisible,unchanged:view.editor.getValue()===source};
        } finally {
          Object.assign(plugin.settings,previous);
          plugin.refreshExternalLinkViews();
          leaf.detach();
        }
      }
    });
    expect(result).toEqual({failures:[],readingVisible:true,unchanged:true});
  });

  it('restores clickable widgets when scrolling long notes and switching tabs', async () => {
    const result=await evalInObsidian({
      vaultPath:vault.path,
      callback:async ({app,obsidianModule,lib:{waitUntil}})=>{
        const plugin=app.plugins.plugins.linker;
        const previous={...plugin.settings};
        Object.assign(plugin.settings,{
          externalEnabled:true,automaticWiki:false,automaticYouTube:false
        });
        const makeFixture=id=>{
          const lines=[];
          const groups=[];
          for (let group=0;group<6;group++) {
            const anchor=lines.length;
            lines.push('Section '+id+' '+group,'');
            const links=[];
            for (let i=0;i<4;i++) {
              const label='Fixture '+id+' '+group+' '+i;
              const path='/tmp/linker-scroll/'+id+'-'+group+'-'+i+'.txt';
              const target=i%2===0?'external:'+path:'file://'+path;
              links.push({target,label,line:lines.length});
              lines.push(i%2===0?'[['+target+'|'+label+']]':'['+label+'](<'+target+'>)');
            }
            groups.push({anchor,links});
            for(let line=0;line<100;line++) lines.push('Ordinary fixture text '+group+' '+line);
            lines.push('');
          }
          return {source:lines.join('\n'),groups};
        };
        const fixtures=[];
        const leaves=[];
        let checkpoints=0;
        const failures=[];
        try {
          for (const id of ['a','b']) {
            const fixture=makeFixture(id);
            const file=await app.vault.create('e2e-link-scroll-'+id+'.md',fixture.source);
            fixtures.push({...fixture,file});
            const leaf=app.workspace.getLeaf('tab');
            leaves.push(leaf);
            await leaf.openFile(file);
            const view=leaf.view;
            if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture editor');
            await view.setState({...view.getState(),file:file.path,mode:'source',source:false},{history:false});
          }
          for (const [tab,group] of [[0,0],[0,5],[0,2],[1,4],[1,0],[0,5],[1,5],[0,0],[0,3],[1,2],[1,0],[0,0]]) {
            const leaf=leaves[tab], fixture=fixtures[tab], section=fixture.groups[group];
            app.workspace.setActiveLeaf(leaf,{focus:true});
            const view=leaf.view;
            const editor=view.editor;
            const cm=editor.cm;
            const pos={line:section.anchor,ch:3};
            editor.setCursor(pos);
            editor.scrollIntoView({from:pos,to:pos},true);
            editor.focus();
            // The CM viewport must cover the link lines before inspecting
            // widgets; offscreen DOM is intentionally virtualized.
            const first=editor.posToOffset({line:section.links[0].line,ch:0});
            const last=editor.posToOffset({line:section.links.at(-1).line,ch:0});
            await waitUntil({message:'Fixture group outside editor viewport',predicate:()=>
              cm.viewport.from<=first && cm.viewport.to>last});
            await new Promise(resolve=>setTimeout(resolve,150));
            const content=view.containerEl.querySelector('.cm-content');
            const actual=[...(content?.querySelectorAll('[role="link"]')??[])].map(el=>({
              target:el.getAttribute('title'),label:el.innerText,
              visible:el.getClientRects().length>0 && el.getBoundingClientRect().width>0
            }));
            const missing=section.links.filter(link=>!actual.some(el=>
              el.target===link.target&&el.label===link.label&&el.visible));
            if(missing.length||editor.getValue()!==fixture.source) {
              failures.push({tab,group,missing,actual,documentUnchanged:editor.getValue()===fixture.source});
            }
            checkpoints++;
          }
          return {checkpoints,failures};
        } finally {
          Object.assign(plugin.settings,previous);
          plugin.refreshExternalLinkViews();
          for(const leaf of leaves) leaf.detach();
        }
      }
    });
    expect(result).toEqual({checkpoints:12,failures:[]});
  });
});
