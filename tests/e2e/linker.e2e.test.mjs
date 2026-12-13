import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

const VIDEO = 'https://youtu.be/dQw4w9WgXcQ';
const EMBED = '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';

describe('Linker in a real Obsidian (isolated vault)', () => {
  const vault = getTemporaryVault();
  const run = (callback, input = {}) => evalInObsidian({
    vaultPath: vault.path, callback, input
  });

  it('loads the built plugin and registers its command', async () => {
    const status = await run(({ app }) => ({
      enabled: app.plugins.enabledPlugins.has('linker'),
      hasInstance: Boolean(app.plugins.plugins.linker),
      hasCommand: Boolean(app.commands.commands['linker:convert-current-note'])
    }));
    expect(status).toEqual({ enabled: true, hasInstance: true, hasCommand: true });
  });

  it('shows native YouTube settings and keeps the automatic switch dependent', async () => {
    const result = await run(async ({ app }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();

      app.setting.open();
      app.setting.openTabById('linker');
      await new Promise(resolve => setTimeout(resolve, 100));

      const items = [...document.querySelectorAll('.setting-item')];
      const label = item => item.querySelector('.setting-item-name')?.textContent?.trim();
      const names = items.map(label);
      const findRow = name => items.find(item => label(item) === name);
      const heading = findRow('YouTube');
      const master = findRow('Enable YouTube embedding')?.querySelector('.checkbox-container');
      const automatic = findRow('Automatically embed on paste and typing')?.querySelector('.checkbox-container');
      if (!master || !automatic) throw new Error('YouTube toggle controls not found');

      master.click();
      await new Promise(resolve => setTimeout(resolve, 100));
      const off = {
        masterEnabled: plugin.settings.automaticYouTube,
        automaticPreference: plugin.settings.pasteYouTube,
        automaticDisabled: automatic.classList.contains('is-disabled') ||
          automatic.getAttribute('aria-disabled') === 'true'
      };
      master.click();
      await new Promise(resolve => setTimeout(resolve, 100));
      const on = { masterEnabled: plugin.settings.automaticYouTube };
      app.setting.close();

      return {
        heading: Boolean(heading?.classList.contains('setting-item-heading')),
        headingOrder: names.indexOf('YouTube') < names.indexOf('Enable YouTube embedding'),
        hasArrow: names.some(name => name?.includes('↳')),
        off,
        on
      };
    });
    expect(result).toEqual({
      heading: true,
      headingOrder: true,
      hasArrow: false,
      off: { masterEnabled: false, automaticPreference: true, automaticDisabled: true },
      on: { masterEnabled: true }
    });
  });

  it('converts an inserted Wiki image link in the real editor', async () => {
    const content = await run(async ({ app, obsidianModule }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = true;
      plugin.settings.automaticYouTube = false;
      await plugin.saveSettings();
      const file = await app.vault.create('e2e-wiki.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.focus();
      view.editor.replaceSelection('[[image.png]]');
      await new Promise(resolve => setTimeout(resolve, 300));
      return view.editor.getValue();
    });
    expect(content).toBe('![[image.png]]');
  });

  it('does not automatically embed when the automatic YouTube switch is off', async () => {
    const content = await run(async ({ app, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();
      const file = await app.vault.create('e2e-no-auto-youtube.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.focus();
      view.editor.replaceSelection(url);
      await new Promise(resolve => setTimeout(resolve, 300));
      return view.editor.getValue();
    }, { url: VIDEO });
    expect(content).toBe(VIDEO);
  });

  it('embeds a URL inserted in the real editor when automatic YouTube is on', async () => {
    const content = await run(async ({ app, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();
      const file = await app.vault.create('e2e-auto-youtube.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.focus();
      view.editor.replaceSelection(url);
      await new Promise(resolve => setTimeout(resolve, 300));
      return view.editor.getValue();
    }, { url: VIDEO });
    expect(content).toBe(EMBED);
  });

  it('applies manual preview-and-convert with automatic YouTube off', async () => {
    const result = await run(async ({ app, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();
      const file = await app.vault.create('e2e-manual-youtube.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.setValue(url);
      view.editor.focus();
      const before = view.editor.getValue();
      const invoked = app.commands.executeCommandById('linker:convert-current-note');
      const buttons = [...document.querySelectorAll('.modal button')];
      const apply = buttons.find(button => button.textContent?.trim() === 'Apply');
      if (!apply) throw new Error('Preview confirmation dialog did not open');
      apply.click();
      await new Promise(resolve => setTimeout(resolve, 150));
      return { before, invoked, after: view.editor.getValue() };
    }, { url: VIDEO });
    expect(result).toEqual({ before: VIDEO, invoked: true, after: EMBED });
  });

  it('switches external link handling in the actual settings UI', async () => {
    const result = await run(async ({ app }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.externalEnabled = true;
      await plugin.saveSettings();
      app.setting.open();
      app.setting.openTabById('linker');
      const tabButton = [...document.querySelectorAll('.modal button')]
        .find(button => button.textContent?.trim() === 'External files and folders');
      if (!tabButton) throw new Error('External links settings section not found');
      tabButton.click();

      const items = [...document.querySelectorAll('.setting-item')];
      const row = items.find(item =>
        item.querySelector('.setting-item-name')?.textContent?.trim() === 'Enable external links');
      const toggle = row?.querySelector('.checkbox-container');
      if (!toggle) throw new Error('External link switch not found');

      toggle.click();
      await new Promise(resolve => setTimeout(resolve, 100));
      const off = plugin.settings.externalEnabled;
      toggle.click();
      await new Promise(resolve => setTimeout(resolve, 100));
      const on = plugin.settings.externalEnabled;
      app.setting.close();
      return { off, on };
    });
    expect(result).toEqual({ off: false, on: true });
  });

  // Issue #15: after implementing background event handling, enable a
  // regression test for vault.create/vault.modify (Telegram Sync scenario).
  it.todo('converts newly written links from other plugins without editor events (#15)');
});
