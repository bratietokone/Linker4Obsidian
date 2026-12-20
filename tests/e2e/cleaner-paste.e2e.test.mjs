import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';

describe('Opt-in Link Cleaner paste in Obsidian', () => {
  const vault = getTestVault();

  it('only cleans new paste transactions, preserves syntax and has one undo step', async () => {
    const result = await evalInObsidian({vaultPath:vault.path, callback:async ({app,fixturePrefix,obsidianModule,lib:{waitUntil}}) => {
      const plugin=app.plugins.plugins.linker;
      const previous={...plugin.settings};
      const tracked='https://example.com/a?id=42&utm_source=demo#part';
      const clean='https://example.com/a?id=42#part';
      const signed=tracked.replace('#part','&token=demo#part');
      const original=tracked+'\n';
      const input=[tracked,'[Label](<'+tracked+'> "Title")',signed,'`'+tracked+'`'].join('\n');
      const wanted=[clean,'[Label](<'+clean+'> "Title")',signed,'`'+tracked+'`'].join('\n');
      let file,leaf;
      try {
        Object.assign(plugin.settings,{automaticWiki:false,automaticYouTube:false,automaticWebTitles:false,
          currentNoteWebTitles:false,processNewNotes:false,cleaner:{enabled:true,cleanOnPaste:true,
            disabledBuiltinIds:[],excludedDomains:[],customRules:[]}});
        await plugin.saveSettings();
        file=await app.vault.create(fixturePrefix + 'e2e-cleaner-paste.md',original);
        leaf=app.workspace.getLeaf('tab');await leaf.openFile(file);
        const view=leaf.view;
        if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture editor');
        await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
        app.workspace.setActiveLeaf(leaf,{focus:true});view.editor.focus();
        const editor=view.editor,cm=editor.cm;
        const awaitContent=expected=>waitUntil({message:'Cleaner paste mismatch',predicate:()=>editor.getValue()===expected});
        const append=(text,event='input.paste')=>{
          const from=cm.state.doc.length;
          cm.dispatch({changes:{from,insert:text},selection:{anchor:from+text.length},userEvent:event});
        };
        await awaitContent(original);
        append(input);
        await awaitContent(original+wanted);
        editor.undo();await awaitContent(original);
        editor.redo();await awaitContent(original+wanted);
        append('\n'+tracked,'input.type');
        await awaitContent(original+wanted+'\n'+tracked);
        plugin.settings.cleaner.cleanOnPaste=false;
        append('\n'+tracked);
        await awaitContent(original+wanted+'\n'+tracked+'\n'+tracked);
        plugin.settings.cleaner.cleanOnPaste=true;plugin.settings.cleaner.enabled=false;
        append('\n'+tracked);
        await awaitContent(original+wanted+'\n'+tracked+'\n'+tracked+'\n'+tracked);
        return true;
      } finally {
        Object.assign(plugin.settings,previous);await plugin.saveSettings();
        if(leaf)leaf.detach();
        if(file&&app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
      }
    }});
    expect(result).toBe(true);
  });

  it('passes cleaned URLs to title lookup and cleans before direct YouTube embedding', async () => {
    const result=await evalInObsidian({vaultPath:vault.path,callback:async ({app,fixturePrefix,obsidianModule,lib:{waitUntil}})=>{
      const plugin=app.plugins.plugins.linker, previous={...plugin.settings};
      const service=plugin.webTitleService, originalRequest=service.request;
      const clean='https://example.org/linker-cleaner-paste-title';
      const tracked=clean+'?utm_source=fixture';
      const calls=[];
      service.request=async url=>{
        calls.push(url);
        const html='<title>Fixture title</title>';
        return {status:200,headers:{'content-type':'text/html'},text:html,arrayBuffer:new TextEncoder().encode(html).buffer};
      };
      let file,leaf;
      try{
        Object.assign(plugin.settings,{automaticWiki:false,automaticYouTube:true,pasteYouTube:true,
          automaticWebTitles:true,currentNoteWebTitles:false,processNewNotes:false,cleaner:{enabled:true,cleanOnPaste:true,
            disabledBuiltinIds:[],excludedDomains:[],customRules:[]}});
        await plugin.saveSettings();
        file=await app.vault.create(fixturePrefix + 'e2e-cleaner-paste-title.md','');
        leaf=app.workspace.getLeaf('tab');await leaf.openFile(file);
        const view=leaf.view;
        if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture editor');
        await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
        app.workspace.setActiveLeaf(leaf,{focus:true});view.editor.focus();
        const editor=view.editor,cm=editor.cm;
        cm.dispatch({changes:{from:0,insert:tracked},userEvent:'input.paste'});
        const immediate=editor.getValue();
        const expected='[Fixture title]('+clean+')';
        await waitUntil({message:'Clean URL title missing',predicate:()=>editor.getValue()===expected});
        // Removing t is an explicit custom rule, not a built-in rule.
        plugin.settings.cleaner.customRules=[{id:'custom-1',domains:['youtu.be'],remove:['t'],keep:[]}];
        cm.dispatch({changes:{from:cm.state.doc.length,insert:'\n'},userEvent:'input.type'});
        editor.setCursor({line:1,ch:0});
        const transfer=new DataTransfer();
        transfer.setData('text/plain','https://youtu.be/dQw4w9WgXcQ?t=30&si=fixture');
        const event=new ClipboardEvent('paste',{clipboardData:transfer,bubbles:true,cancelable:true});
        app.workspace.trigger('editor-paste',event,editor,view);
        const final=expected+'\n![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';
        await waitUntil({message:'YouTube cleanup order mismatch',predicate:()=>editor.getValue()===final});
        return {immediate,calls,prevented:event.defaultPrevented};
      }finally{
        service.request=originalRequest;Object.assign(plugin.settings,previous);await plugin.saveSettings();
        if(leaf)leaf.detach();
        if(file&&app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
      }
    }});
    expect(result).toEqual({immediate:'https://example.org/linker-cleaner-paste-title',
      calls:['https://example.org/linker-cleaner-paste-title'],prevented:true});
  });
});
