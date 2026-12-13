import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

const VIDEO = 'https://youtu.be/dQw4w9WgXcQ';
const EMBED = '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';

describe('Linker: real paste shortcut with an isolated clipboard', () => {
  const vault = getTemporaryVault();
  const run = (callback, input) => evalInObsidian({
    vaultPath: vault.path,
    callback,
    input
  });

  // These cases intentionally exercise Obsidian/CodeMirror's genuine key and
  // paste event path, rather than calling workspace.trigger('editor-paste').
  // The harness redirects both browser and Electron clipboard APIs to a
  // per-test in-memory clipboard; it must always be restored in finally.
  it('embeds a YouTube URL pasted with Mod+V when automatic handling is on', async () => {
    const result = await run(async ({
      app, obsidianModule,
      lib: { pressKey, useInMemoryClipboard, waitUntil },
      url, embed
    }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();

      const file = await app.vault.create('e2e-clipboard-youtube-on.md', '');
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
        { history: false });
      view.editor.focus();

      const clipboard = useInMemoryClipboard({ text: url });
      try {
        await pressKey({ key: 'v', modifiers: ['Mod'] });
        await waitUntil({
          message: 'Mod+V did not paste and embed the YouTube URL',
          predicate: () => view.editor.getValue() === embed
        });
        return { value: view.editor.getValue(), clipboardText: clipboard.text };
      } finally {
        clipboard.restore();
      }
    }, { url: VIDEO, embed: EMBED });

    expect(result).toEqual({ value: EMBED, clipboardText: VIDEO });
  });

  it('keeps pasted YouTube URL unchanged with automatic handling disabled', async () => {
    const result = await run(async ({
      app, obsidianModule,
      lib: { pressKey, useInMemoryClipboard, waitUntil },
      url
    }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();

      const file = await app.vault.create('e2e-clipboard-youtube-off.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
        { history: false });
      view.editor.focus();

      const clipboard = useInMemoryClipboard({ text: url });
      try {
        await pressKey({ key: 'v', modifiers: ['Mod'] });
        await waitUntil({
          message: 'Mod+V did not paste the literal YouTube URL',
          predicate: () => view.editor.getValue() === url
        });
        return { value: view.editor.getValue(), clipboardText: clipboard.text };
      } finally {
        clipboard.restore();
      }
    }, { url: VIDEO });

    expect(result).toEqual({ value: VIDEO, clipboardText: VIDEO });
  });
});
