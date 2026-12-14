import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

describe('Linker: new notes and current-note ribbon', () => {
  const vault = getTemporaryVault();
  it('converts only newly created notes, including an immediate importer append', async () => {
    const result = await evalInObsidian({
      vaultPath:vault.path,
      callback:async ({app})=>{
        const plugin=app.plugins.plugins.linker;
        const previous={...plugin.settings,rules:{...plugin.settings.rules}};
        const files=[];
        const create=async(name,text)=>{
          const file=await app.vault.create('e2e-new-note-'+name+'.md',text);
          files.push(file);
          return file;
        };
        const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
        const raw='[[photo.linkernewfixture]]';
        const protectedText='~~~md\n'+raw+'\n~~~';
        try {
          Object.assign(plugin.settings,{
            processNewNotes:false,automaticWiki:true,automaticYouTube:true,pasteYouTube:false,
            additionalEmbedExtensions:'linkernewfixture',additionalLinkExtensions:''
          });
          await plugin.saveSettings();
          const old=await create('old',raw);
          plugin.settings.processNewNotes=true;
          await plugin.saveSettings();
          const fresh=await create('fresh',raw+'\n'+protectedText+'\nhttps://youtu.be/dQw4w9WgXcQ');
          const filled=await create('filled','');
          await sleep(200);
          await app.vault.modify(filled,raw);
          await app.vault.modify(old,raw+'\n'+raw);
          await sleep(1800);
          const freshContent=await app.vault.read(fresh);
          const filledContent=await app.vault.read(filled);
          const oldContent=await app.vault.read(old);
          // Later appends to a formerly new note no longer trigger processing.
          await app.vault.modify(filled,filledContent+'\n'+raw);
          const cancelled=await create('cancelled',raw);
          plugin.settings.processNewNotes=false;
          await plugin.saveSettings();
          const disabled=await create('disabled',raw);
          await sleep(1200);
          return {fresh:freshContent,filled:filledContent,old:oldContent,
            later:await app.vault.read(filled),cancelled:await app.vault.read(cancelled),
            disabled:await app.vault.read(disabled)};
        } finally {
          Object.assign(plugin.settings,previous);
          await plugin.saveSettings();
          for(const file of files) if(app.vault.getAbstractFileByPath(file.path)===file) await app.vault.delete(file);
        }
      }
    });
    const raw='[[photo.linkernewfixture]]';
    expect(result).toEqual({fresh:'!'+raw+'\n~~~md\n'+raw+'\n~~~\nhttps://youtu.be/dQw4w9WgXcQ',
      filled:'!'+raw,old:raw+'\n'+raw,later:'!'+raw+'\n'+raw,cancelled:raw,disabled:raw});
  });

  it.each(['source','preview'])('uses the ribbon confirmation in %s mode', async mode => {
    const result=await evalInObsidian({
      vaultPath:vault.path,input:{mode},
      callback:async ({app,obsidianModule,lib:{waitUntil},mode})=>{
        const plugin=app.plugins.plugins.linker;
        const previous={...plugin.settings,rules:{...plugin.settings.rules}};
        const raw='[[ribbon.linkernewfixture]]';
        let file,leaf,modal;
        try {
          Object.assign(plugin.settings,{language:'en',processNewNotes:false,showConversionRibbon:true,
            automaticWiki:true,automaticYouTube:false,additionalEmbedExtensions:'linkernewfixture',
            additionalLinkExtensions:''});
          await plugin.saveSettings();
          file=await app.vault.create('e2e-ribbon-'+mode+'.md',raw);
          leaf=app.workspace.getLeaf('tab');
          await leaf.openFile(file);
          const view=leaf.view;
          if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture view');
          await view.setState({...view.getState(),file:file.path,mode},{history:false});
          app.workspace.setActiveLeaf(leaf,{focus:true});
          const ribbon=document.querySelector('.linker-conversion-ribbon');
          if (!ribbon) throw new Error('Missing conversion ribbon');
          plugin.settings.showConversionRibbon=false;
          await plugin.saveSettings();
          const hidden=getComputedStyle(ribbon).display==='none' && ribbon.getClientRects().length===0;
          plugin.settings.showConversionRibbon=true;
          await plugin.saveSettings();
          const visible=getComputedStyle(ribbon).display!=='none' && ribbon.getClientRects().length>0;
          const open=async()=>{
            ribbon.click();
            await waitUntil({message:'Ribbon confirmation missing',predicate:()=>{
              modal=[...document.querySelectorAll('.modal')].find(el=>
                el.querySelector('h2')?.textContent?.trim()==='Convert links in the current note?');
              return Boolean(modal);
            }});
          };
          const button=label=>[...modal.querySelectorAll('button')].find(el=>el.textContent?.trim()===label);
          const read=()=>mode==='source'?view.editor.getValue():app.vault.read(file);
          await open();
          const before=await read();
          button('Cancel').click();
          const cancelled=await read();
          await open();
          const notices=new Set(document.querySelectorAll('.notice'));
          button('Apply').click();
          await waitUntil({message:'Ribbon conversion did not finish',predicate:()=>
            [...document.querySelectorAll('.notice')].some(el=>!notices.has(el)&&el.textContent?.startsWith('Linker: applied '))});
          return {hidden,visible,before,cancelled,after:await read()};
        } finally {
          if(modal?.isConnected) [...modal.querySelectorAll('button')].find(el=>el.textContent?.trim()==='Cancel')?.click();
          Object.assign(plugin.settings,previous);
          await plugin.saveSettings();
          if(leaf) leaf.detach();
          if(file&&app.vault.getAbstractFileByPath(file.path)===file) await app.vault.delete(file);
        }
      }
    });
    const raw='[[ribbon.linkernewfixture]]';
    expect(result).toEqual({hidden:true,visible:true,before:raw,cancelled:raw,after:'!'+raw});
  });
});
