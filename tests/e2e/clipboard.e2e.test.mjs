import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

const VIDEO = 'https://youtu.be/dQw4w9WgXcQ';
const EMBED = '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';

// SECURITY: Do not press Mod+V/Ctrl+V in the user's desktop session. On Fedora,
// native Electron/Chromium paste bypassed useInMemoryClipboard() and read the
// user's *actual* system clipboard in the 2026-12-13 local E2E run.
// DataTransfer and ClipboardEvent below contain ONLY explicit test fixtures.
describe('Linker: controlled paste events with fixture data', () => {
  const vault = getTemporaryVault();
  const run = (callback, input) => evalInObsidian({
    vaultPath: vault.path,
    callback,
    input
  });

  it('handles a YouTube paste event when automatic embedding is enabled', async () => {
    const result = await run(async ({ app, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();

      const file = await app.vault.create('e2e-controlled-paste-youtube-on.md', '');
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
    const result = await run(async ({ app, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();

      const file = await app.vault.create('e2e-controlled-paste-youtube-off.md', '');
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
});
