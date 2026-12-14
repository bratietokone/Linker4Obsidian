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
});
