import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

// Exercise the real plugin modals in a disposable vault. These tests never
// open a system file picker or an external file in the user's desktop.
describe('Linker external-link insert dialogs', () => {
  const vault = getTemporaryVault();
  const run = (callback, input = {}) => evalInObsidian({
    vaultPath: vault.path, callback, input
  });

  it('inserts a Wiki link from a manually entered absolute path', async () => {
    const filename = '/tmp/linker-e2e-report.pdf';
    const result = await run(async ({ app, obsidianModule, lib: { pressKey, waitUntil }, filename }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.externalEnabled = true;
      plugin.settings.externalFormat = 'wiki';
      await plugin.saveSettings();

      const file = await app.vault.create('e2e-external-insert.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      // Obsidian reuses the active leaf across test files. Force source mode
      // before running editorCallback commands, regardless of earlier tests.
      await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
        { history: false });
      if (view.getMode() !== 'source') {
        throw new Error('External-link dialog requires source mode, got: ' + view.getMode());
      }
      view.editor.focus();

      const invoked = app.commands.executeCommandById('linker:insert-external-file-link');
      if (!invoked) throw new Error('The external file link command was not registered');
      const pathInput = [...document.querySelectorAll('.modal input')]
        .find(input => input.placeholder?.includes('/home/user/Documents'));
      if (!pathInput) {
        throw new Error('The external file path input is missing; editor mode=' +
          view.getMode() + ', modals=' + document.querySelectorAll('.modal').length);
      }
      pathInput.focus();

      // Trusted keyboard events, not direct editor.replaceSelection or a
      // synthetic untrusted input event.
      for (const key of filename) await pressKey({ key });
      await waitUntil({
        message: 'The file path was not entered in the dialog',
        predicate: () => pathInput.value === filename
      });
      const insert = [...document.querySelectorAll('.modal button')]
        .find(button => button.textContent?.trim() === 'Insert link');
      if (!insert) throw new Error('Insert link button was not found');
      // Activate the actual native button with trusted keyboard input.
      // Coordinate clicks can miss a modal while its layout is settling.
      insert.focus();
      await waitUntil({
        message: 'Insert link button did not receive focus',
        predicate: () => document.activeElement === insert && !insert.disabled
      });
      await pressKey({ key: 'Enter' });
      await waitUntil({
        message: 'No external link was inserted by the dialog',
        predicate: () => view.editor.getValue().startsWith('[[external:')
      });
      return { invoked, content: view.editor.getValue() };
    }, { filename });
    expect(result).toEqual({
      invoked: true,
      content: '[[external:/tmp/linker-e2e-report.pdf|linker-e2e-report.pdf]]'
    });
  });

  it('cancels the folder-link dialog without altering the note', async () => {
    const content = await run(async ({ app, obsidianModule, lib: { clickElement } }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.externalEnabled = true;
      await plugin.saveSettings();

      const file = await app.vault.create('e2e-external-cancel.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      // Obsidian reuses the active leaf across test files. Force source mode
      // before running editorCallback commands, regardless of earlier tests.
      await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
        { history: false });
      if (view.getMode() !== 'source') {
        throw new Error('External-link dialog requires source mode, got: ' + view.getMode());
      }
      view.editor.focus();

      if (!app.commands.executeCommandById('linker:insert-external-folder-link')) {
        throw new Error('The external folder link command was not registered');
      }
      const cancel = [...document.querySelectorAll('.modal button')]
        .find(button => button.textContent?.trim() === 'Cancel');
      if (!cancel) {
        throw new Error('Cancel button was not found; editor mode=' +
          view.getMode() + ', modals=' + document.querySelectorAll('.modal').length);
      }
      await clickElement({ element: cancel });
      return view.editor.getValue();
    });
    expect(content).toBe('');
  });
});
