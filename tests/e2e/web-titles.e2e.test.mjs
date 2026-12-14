import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

describe('Linker: web titles on paste (synthetic HTML, no network)',()=>{
  const vault=getTemporaryVault();
  it('uses the real HTML parser and preserves edits while titles arrive',async()=>{
    const result=await evalInObsidian({vaultPath:vault.path,callback:async({app,obsidianModule,lib:{waitUntil}})=>{
      const plugin=app.plugins.plugins.linker;
      const previous={...plugin.settings,rules:{...plugin.settings.rules}};
      const service=plugin.webTitleService, originalRequest=service.request;
      const a='https://example.com/linker-title-fixture-a',b='https://example.org/linker-title-fixture-b';
      const calls=[],waits=[];
      const response=html=>({status:200,headers:{'content-type':'text/html'},
        text:html,arrayBuffer:new TextEncoder().encode(html).buffer});
      service.request=url=>{calls.push(url);return new Promise(resolve=>waits.push(resolve))};
      let file,leaf;
      try{
        Object.assign(plugin.settings,{automaticWebTitles:true,automaticWiki:false,automaticYouTube:false});
        await plugin.saveSettings();
        file=await app.vault.create('e2e-web-titles-fixture.md','');
        leaf=app.workspace.getLeaf('tab');await leaf.openFile(file);
        const view=leaf.view;
        if(!(view instanceof obsidianModule.MarkdownView))throw Error('Missing fixture editor');
        await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
        app.workspace.setActiveLeaf(leaf,{focus:true});view.editor.focus();
        const cm=view.editor.cm;
        if(!cm?.dispatch)throw Error('Missing CodeMirror fixture access');
        const text=a+'\n'+b;
        cm.dispatch({changes:{from:0,to:0,insert:text},userEvent:'input.paste'});
        const immediately=view.editor.getValue();
        await waitUntil({message:'Fixture requests not started',predicate:()=>calls.length===2});
        cm.dispatch({changes:{from:0,to:0,insert:'Intro\n'},userEvent:'input.type'});
        waits[0](response('<html><head><title> Alpha &amp; Beta </title><meta property="og:title" content="Ignored"></head></html>'));
        waits[1](response('<html><head><meta property="og:title" content="Fallback &amp; title"></head></html>'));
        const expected='Intro\n[Alpha \\& Beta]('+a+')\n[Fallback \\& title]('+b+')';
        await waitUntil({message:'Titles not applied',predicate:()=>view.editor.getValue()===expected});
        return {immediately,content:view.editor.getValue(),calls};
      }finally{
        for(const resolve of waits)resolve(response(''));
        service.request=originalRequest;
        Object.assign(plugin.settings,previous);await plugin.saveSettings();
        if(leaf)leaf.detach();if(file&&app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
      }
    }});
    const a='https://example.com/linker-title-fixture-a',b='https://example.org/linker-title-fixture-b';
    expect(result).toEqual({immediately:a+'\n'+b,content:'Intro\n[Alpha \\& Beta]('+a+')\n[Fallback \\& title]('+b+')',calls:[a,b]});
  });
});
