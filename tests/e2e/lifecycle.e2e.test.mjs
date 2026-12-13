import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

describe('Linker lifecycle and Obsidian keyboard UI', () => {
  const vault = getTemporaryVault();
  const run = (callback, input = {}) => evalInObsidian({
    vaultPath: vault.path, callback, input
  });

  it('persists settings and re-registers commands when the plugin is re-enabled', async () => {
    const result = await run(async ({ app }) => {
      const original = app.plugins.plugins.linker;
      if (!original) throw new Error('Linker is not enabled at startup');
      if (typeof app.plugins.disablePlugin !== 'function' ||
        typeof app.plugins.enablePlugin !== 'function') {
        throw new Error('Obsidian plugin lifecycle API unavailable');
      }
      original.settings.externalEnabled = false;
      original.settings.pasteYouTube = false;
      await original.saveSettings();

      let absent = false;
      try {
        await app.plugins.disablePlugin('linker');
        absent = !app.plugins.plugins.linker;
        await app.plugins.enablePlugin('linker');
        const restored = app.plugins.plugins.linker;
        if (!restored) throw new Error('Linker failed to re-enable');
        const result = {
          absent,
          sameInstance: restored === original,
          externalEnabled: restored.settings.externalEnabled,
          pasteYouTube: restored.settings.pasteYouTube,
          hasCommand: Boolean(app.commands.commands['linker:convert-current-note'])
        };
        // Restore defaults for any later scenarios in this isolated vault.
        restored.settings.externalEnabled = true;
        restored.settings.pasteYouTube = true;
        await restored.saveSettings();
        return result;
      } finally {
        if (!app.plugins.plugins.linker) await app.plugins.enablePlugin('linker');
      }
    });
    expect(result).toEqual({
      absent: true,
      sameInstance: false,
      externalEnabled: false,
      pasteYouTube: false,
      hasCommand: true
    });
  });

  it('opens and dismisses Obsidian command palette using the real Mod+P shortcut', async () => {
    const result = await run(async ({ app, obsidianModule, lib: { pressKey, waitUntil } }) => {
      const file = await app.vault.create('e2e-command-palette.md', 'Palette shortcut');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.focus();

      await pressKey({ key: 'p', modifiers: ['Mod'] });
      await waitUntil({
        message: 'Command palette was not opened by Mod+P',
        predicate: () => Boolean(document.querySelector('.prompt-input'))
      });
      const input = document.querySelector('.prompt-input');
      const opened = Boolean(input);
      const focused = document.activeElement === input;
      await pressKey({ key: 'Escape' });
      await waitUntil({
        message: 'Command palette did not close on Escape',
        predicate: () => !document.querySelector('.prompt-input')
      });
      return { opened, focused, closed: true };
    });
    expect(result).toEqual({ opened: true, focused: true, closed: true });
  });
});
