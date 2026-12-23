import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';

describe('Linker: web titles on paste (synthetic HTML, no network)',()=>{
  const vault=getTestVault();
  it('extracts text from detached HTML without inserting source markup',async()=>{
    const result=await evalInObsidian({vaultPath:vault.path,callback:async({app})=>{
      const service=app.plugins.plugins.linker.webTitleService;
      const marker='linker-inert-template-fixture';
      const html='<title> A &amp; B </title><div id="'+marker+'">never render</div>'+
        '<script>document.body.setAttribute("data-linker-inert-fixture","executed")</script>'+
        `<img src="data:," onerror="document.body.setAttribute('data-linker-inert-fixture','executed')">`;
      try {
        const title=service.extract(html);
        await new Promise(resolve=>window.setTimeout(resolve,100));
        return {title,inserted:document.getElementById(marker)!==null,
          executed:document.body.hasAttribute('data-linker-inert-fixture')};
      } finally {
        document.body.removeAttribute('data-linker-inert-fixture');
        document.getElementById(marker)?.remove();
      }
    }});
    expect(result).toEqual({title:'A & B',inserted:false,executed:false});
  });
  it('uses the real HTML parser and preserves edits while titles arrive',async()=>{
    const result=await evalInObsidian({vaultPath:vault.path,callback:async({app, fixturePrefix,obsidianModule,lib:{waitUntil}})=>{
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
        file=await app.vault.create(fixturePrefix + 'e2e-web-titles-fixture.md','');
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

describe('Linker: manual web title actions (fixture responses)',()=>{
  const vault=getTestVault();
  it('fetches and refreshes a title independently of automatic paste and exposes the correct menu action',async()=>{
    const result=await evalInObsidian({vaultPath:vault.path,callback:async({app, fixturePrefix,obsidianModule,lib:{waitUntil}})=>{
      const plugin=app.plugins.plugins.linker;
      const previous={...plugin.settings,rules:{...plugin.settings.rules}};
      const service=plugin.webTitleService, originalRequest=service.request;
      const url='https://example.com/linker-manual-title-fixture';
      const calls=[];
      service.request=async value=>{
        calls.push(value);
        const html=calls.length===1?'<title>First title</title>':'<title>Updated &amp; title</title>';
        return {status:200,headers:{'content-type':'text/html'},text:html,arrayBuffer:new TextEncoder().encode(html).buffer};
      };
      let file,leaf;
      try{
        Object.assign(plugin.settings,{language:'en',automaticWebTitles:false,webTitleContextMenu:true,automaticWiki:false,automaticYouTube:false});
        await plugin.saveSettings();
        file=await app.vault.create(fixturePrefix + 'e2e-manual-web-title.md',url);
        leaf=app.workspace.getLeaf('tab');await leaf.openFile(file);
        const view=leaf.view;
        if(!(view instanceof obsidianModule.MarkdownView))throw Error('Missing fixture editor');
        await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
        app.workspace.setActiveLeaf(leaf,{focus:true});view.editor.focus();view.editor.setCursor({line:0,ch:4});
        const menu=()=>{
          const items=[];
          app.workspace.trigger('editor-menu',{addItem(fn){const item={setTitle(t){this.title=t;return this},setIcon(){return this},onClick(f){this.click=f;return this}};fn(item);items.push(item)},addSeparator(){}},view.editor,view);
          return items.filter(item=>item.title==='Fetch web link title'||item.title==='Refresh web link title');
        };
        const beforeMenu=menu().map(item=>item.title);
        const invoked=app.commands.executeCommandById('linker:fetch-web-title');
        const first='[First title]('+url+')';
        await waitUntil({message:'Manual fetch missing',predicate:()=>view.editor.getValue()===first});
        view.editor.setCursor({line:0,ch:4});
        const refreshMenu=menu().map(item=>item.title);
        plugin.settings.webTitleContextMenu=false;await plugin.saveSettings();
        const disabledMenu=menu().map(item=>item.title);
        const refreshed=app.commands.executeCommandById('linker:refresh-web-title');
        const expected='[Updated \\& title]('+url+')';
        await waitUntil({message:'Manual refresh missing',predicate:()=>view.editor.getValue()===expected});
        return {invoked,refreshed,beforeMenu,refreshMenu,disabledMenu,content:view.editor.getValue(),calls};
      }finally{
        service.request=originalRequest;Object.assign(plugin.settings,previous);await plugin.saveSettings();
        if(leaf)leaf.detach();if(file&&app.vault.getAbstractFileByPath(file.path)===file)await app.vault.delete(file);
      }
    }});
    const url='https://example.com/linker-manual-title-fixture';
    expect(result).toEqual({invoked:true,refreshed:true,beforeMenu:['Fetch web link title'],refreshMenu:['Refresh web link title'],
      disabledMenu:[],content:'[Updated \\& title]('+url+')',calls:[url,url]});
  });
});
