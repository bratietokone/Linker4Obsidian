import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';

const VIDEO = 'https://youtu.be/dQw4w9WgXcQ';
const EMBED = '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';

// SECURITY: Do not press Mod+V/Ctrl+V in the user's desktop session. On Fedora,
// native Electron/Chromium paste bypassed useInMemoryClipboard() and read the
// user's *actual* system clipboard in the 2026-12-13 local E2E run.
// DataTransfer and ClipboardEvent below contain ONLY explicit test fixtures.
describe('Linker: controlled paste events with fixture data', () => {
  const vault = getTestVault();
  const run = (callback, input) => evalInObsidian({
    vaultPath: vault.path,
    callback,
    input
  });

  it('handles a YouTube paste event when automatic embedding is enabled', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();

      const file = await app.vault.create(fixturePrefix + 'e2e-controlled-paste-youtube-on.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
        { history: false });
      view.editor.focus();

      const fixture = new DataTransfer();
      fixture.setData('text/plain', url);
      const event = new ClipboardEvent('paste', {
        clipboardData: fixture, bubbles: true, cancelable: true
      });
      // Call the real Obsidian workspace paste listener, but never invoke
      // the native operating-system clipboard shortcut or clipboard APIs.
      app.workspace.trigger('editor-paste', event, view.editor, view);
      return {
        prevented: event.defaultPrevented,
        fixture: event.clipboardData?.getData('text/plain'),
        content: view.editor.getValue()
      };
    }, { url: VIDEO });

    expect(result).toEqual({ prevented: true, fixture: VIDEO, content: EMBED });
  });

  it('leaves a YouTube paste event unhandled when automatic embedding is disabled', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();

      const file = await app.vault.create(fixturePrefix + 'e2e-controlled-paste-youtube-off.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
        { history: false });
      view.editor.focus();

      const fixture = new DataTransfer();
      fixture.setData('text/plain', url);
      const event = new ClipboardEvent('paste', {
        clipboardData: fixture, bubbles: true, cancelable: true
      });
      app.workspace.trigger('editor-paste', event, view.editor, view);
      // A synthetic workspace event does NOT perform browser-default paste.
      // Unhandled here means the plugin must not prevent the event or insert.
      return {
        prevented: event.defaultPrevented,
        fixture: event.clipboardData?.getData('text/plain'),
        content: view.editor.getValue()
      };
    }, { url: VIDEO });

    expect(result).toEqual({ prevented: false, fixture: VIDEO, content: '' });
  });
  it('uses the editor-paste origin instead of the active split pane', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();
      const firstFile = await app.vault.create(fixturePrefix + 'e2e-origin-first.md', '');
      const secondFile = await app.vault.create(fixturePrefix + 'e2e-origin-second.md', 'unchanged');
      const first = app.workspace.getLeaf(false);
      await first.openFile(firstFile);
      const second = app.workspace.getLeaf('split');
      try {
        await second.openFile(secondFile);
        app.workspace.setActiveLeaf(second, {focus:true});
        const origin = first.view;
        const active = second.view;
        if (!(origin instanceof obsidianModule.MarkdownView) ||
            !(active instanceof obsidianModule.MarkdownView)) throw new Error('Expected two Markdown editors');
        const fixture = new DataTransfer();
        fixture.setData('text/plain', url);
        const event = new ClipboardEvent('paste', {clipboardData:fixture,cancelable:true,bubbles:true});
        const activePath = app.workspace.getActiveFile()?.path;
        // A missing event origin must not intercept even if a Markdown file
        // is active. The subsequent event has the actual originating view.
        const noOrigin = new ClipboardEvent('paste', {clipboardData:fixture,cancelable:true});
        app.workspace.trigger('editor-paste', noOrigin, origin.editor);
        app.workspace.trigger('editor-paste', event, origin.editor, origin);
        return {activePath, missingPrevented:noOrigin.defaultPrevented,
          prevented:event.defaultPrevented, origin:origin.editor.getValue(), active:active.editor.getValue()};
      } finally { second.detach(); }
    }, {url:VIDEO});
    expect(result).toEqual({activePath:vault.fixturePrefix+'e2e-origin-second.md',missingPrevented:false,
      prevented:true,origin:EMBED,active:'unchanged'});
  });
  it('does not intercept a controlled paste across multiple selections', async () => {
    const result=await run(async ({app, fixturePrefix,obsidianModule,url})=>{
      const plugin=app.plugins.plugins.linker;
      plugin.settings.automaticWiki=false;
      plugin.settings.automaticYouTube=true;
      plugin.settings.pasteYouTube=true;
      await plugin.saveSettings();
      const file=await app.vault.create(fixturePrefix + 'e2e-multi-paste.md','one\ntwo');
      await app.workspace.getLeaf(false).openFile(file);
      const view=app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No Markdown editor');
      await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
      view.editor.focus();
      view.editor.setSelections([
        {anchor:{line:0,ch:0},head:{line:0,ch:3}},
        {anchor:{line:1,ch:0},head:{line:1,ch:3}}
      ]);
      const count=view.editor.listSelections().length;
      const fixture=new DataTransfer();
      fixture.setData('text/plain',url);
      const event=new ClipboardEvent('paste',{clipboardData:fixture,bubbles:true,cancelable:true});
      app.workspace.trigger('editor-paste',event,view.editor,view);
      return {count,prevented:event.defaultPrevented,content:view.editor.getValue()};
    },{url:VIDEO});
    expect(result).toEqual({count:2,prevented:false,content:'one\ntwo'});
  });
});
