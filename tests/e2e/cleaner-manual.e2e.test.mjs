import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

describe('Manual Link Cleaner in Obsidian', () => {
  const vault = getTemporaryVault();

  it('cleans one URL through the command and context menu, without rewriting its label or triggering other automation', async () => {
    const result = await evalInObsidian({
      vaultPath: vault.path,
      callback: async ({app, obsidianModule, lib:{waitUntil}}) => {
        const plugin = app.plugins.plugins.linker;
        const previous = {...plugin.settings};
        const service = plugin.webTitleService, originalRequest = service.request;
        const requests = [];
        service.request = async url => { requests.push(url); throw new Error('Unexpected request'); };
        const tracked = 'https://example.com/a?id=42&utm_source=fixture#section';
        const clean = 'https://example.com/a?id=42#section';
        const labeled = '[Keep this title](<'+tracked+'> "description")';
        const cleanedLabel = '[Keep this title](<'+clean+'> "description")';
        const signed = tracked.replace('#section','&token=demo#section');
        const youtube = 'https://youtu.be/dQw4w9WgXcQ?t=30&si=demo';
        const youtubeClean = 'https://youtu.be/dQw4w9WgXcQ?t=30';
        const original = [tracked,labeled,signed,'`'+tracked+'`',youtube].join('\n');
        const afterFirst = [clean,labeled,signed,'`'+tracked+'`',youtube].join('\n');
        const afterSecond = [clean,cleanedLabel,signed,'`'+tracked+'`',youtube].join('\n');
        const final = [clean,cleanedLabel,signed,'`'+tracked+'`',youtubeClean].join('\n');
        let file, leaf;
        try {
          Object.assign(plugin.settings,{ language:'en', automaticWiki:false, automaticYouTube:false,
            pasteYouTube:true, automaticWebTitles:false, currentNoteWebTitles:false, processNewNotes:false,
            cleaner:{enabled:false,disabledBuiltinIds:[],excludedDomains:[],customRules:[]} });
          await plugin.saveSettings();
          file = await app.vault.create('e2e-manual-cleaner.md',original);
          leaf = app.workspace.getLeaf('tab');
          await leaf.openFile(file);
          const view = leaf.view;
          if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture editor');
          await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
          app.workspace.setActiveLeaf(leaf,{focus:true});
          // Exercise the suppress-automation guard only after opening the note.
          Object.assign(plugin.settings,{automaticWiki:true,automaticYouTube:true,automaticWebTitles:true});
          await plugin.saveSettings();
          const editor = view.editor;
          editor.focus();
          const cursor = line => editor.setCursor({line,ch:3});
          const command = () => Boolean(app.commands.executeCommandById('linker:clean-web-link'));
          // executeCommandById reports dispatch, not editorCheckCallback eligibility.
          const available = () => {
            const registered = app.commands.commands['linker:clean-web-link'];
            if (typeof registered?.editorCheckCallback !== 'function')
              throw new Error('Missing registered editor check callback');
            return registered.editorCheckCallback(true, editor, view);
          };
          const menu = () => {
            const items=[];
            app.workspace.trigger('editor-menu',{
              addItem(fn){const item={setTitle(t){this.title=t;return this},setIcon(){return this},onClick(f){this.click=f;return this}};
                fn(item);items.push(item)},addSeparator(){}
            },editor,view);
            return items.filter(item=>item.title==='Clean web link');
          };
          const awaitContent = expected => waitUntil({message:'Cleaner content mismatch',predicate:()=>editor.getValue()===expected});
          cursor(0);
          const disabledCommand = available();
          command();
          const disabledMenu = menu().length;
          const initiallyUnchanged = editor.getValue()===original;
          plugin.settings.cleaner.enabled=true;
          await plugin.saveSettings();

          const invoked=command();
          await awaitContent(afterFirst);
          editor.undo();
          await awaitContent(original);
          editor.redo();
          await awaitContent(afterFirst);

          cursor(1);
          const items=menu();
          if (items.length!==1) throw new Error('Missing or duplicated cleaner menu item');
          const menuTitle=items[0].title;
          // Revalidate settings and selection after building the menu.
          plugin.settings.cleaner.excludedDomains=['example.com'];
          items[0].click();
          const excludedUnchanged=editor.getValue()===afterFirst;
          plugin.settings.cleaner.excludedDomains=[];
          const [oldItem]=menu();
          cursor(2);
          oldItem.click();
          const staleUnchanged=editor.getValue()===afterFirst;
          const protectedInvoked=command();
          const signedUnchanged=editor.getValue()===afterFirst;
          cursor(3);
          const inlineCodeCommand=available();
          command();
          const inlineCodeMenu=menu().length;
          cursor(1);
          const [disabledItem]=menu();
          plugin.settings.cleaner.enabled=false;
          disabledItem.click();
          const disabledUnchanged=editor.getValue()===afterFirst;
          plugin.settings.cleaner.enabled=true;
          const [item]=menu();
          item.click();
          await awaitContent(afterSecond);
          cursor(4);
          const youtubeInvoked=command();
          await awaitContent(final);
          // Let queued automatic conversions/title work settle, if any.
          await new Promise(resolve=>window.setTimeout(resolve,100));
          return {disabledCommand,disabledMenu,initiallyUnchanged,invoked,menuTitle,excludedUnchanged,
            staleUnchanged,protectedInvoked,signedUnchanged,inlineCodeCommand,inlineCodeMenu,
            disabledUnchanged,youtubeInvoked,content:editor.getValue(),expected:final,requests};
        } finally {
          service.request=originalRequest;
          Object.assign(plugin.settings,previous);
          await plugin.saveSettings();
          if(leaf)leaf.detach();
          if(file&&app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
        }
      }
    });
    expect(result).toEqual({disabledCommand:false,disabledMenu:0,initiallyUnchanged:true,invoked:true,
      menuTitle:'Clean web link',excludedUnchanged:true,staleUnchanged:true,protectedInvoked:true,
      signedUnchanged:true,inlineCodeCommand:false,inlineCodeMenu:0,disabledUnchanged:true,
      youtubeInvoked:true,content:result.expected,expected:result.expected,requests:[]});
  });
});
