import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

describe('Linker external links in Reading View', () => {
  const vault = getTemporaryVault();
  const run = (callback, input = {}) => evalInObsidian({
    vaultPath: vault.path, callback, input
  });

  it('intercepts a file link click and reports a missing file safely', async () => {
    const result = await run(async ({ app, obsidianModule, lib: { clickElement, waitUntil } }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.externalEnabled = true;
      await plugin.saveSettings();

      // A deliberately nonexistent target under the *disposable* vault
      // guarantees that no external desktop application is launched.
      const base = app.vault.adapter.getBasePath();
      const missing = base + '/__linker_e2e_missing_directory__/report.pdf';
      const url = 'file://' + missing;
      const file = await app.vault.create('e2e-reading-external.md',
        '[Missing report](<' + url + '>)');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No Markdown view');
      // Every suite shares the same Obsidian instance. A test that leaves
      // Reading View active can make the next test's editorCallback commands
      // silently do nothing, depending on file ordering.
      try {
        await view.setState({ ...view.getState(), file: file.path, mode: 'preview' },
          { history: false });
        if (view.getMode() !== 'preview') {
          throw new Error('Obsidian did not enter Reading View: ' + view.getMode());
        }

        await waitUntil({
          message: 'The file link was not rendered in Reading View',
          predicate: () => Boolean(view.containerEl.querySelector('.markdown-preview-view a'))
        });
        const anchor = [...view.containerEl.querySelectorAll('.markdown-preview-view a')]
          .find(element => (element.getAttribute('href') || element.getAttribute('data-href') || '')
            .startsWith('file://'));
        if (!anchor) throw new Error('Reading View did not preserve the file URL');
        await clickElement({ element: anchor });
        await waitUntil({
          message: 'No missing-file notification after the external link click',
          predicate: () => [...document.querySelectorAll('.notice')]
            .some(notice => notice.textContent?.includes(missing))
        });
        return { rendered: true, warned: true, currentFile: view.file?.path };
      } finally {
        // Restore source mode even if an assertion fails, for tests that run
        // after this file in the common disposable vault.
        await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
          { history: false });
      }
    });
    expect(result).toEqual({
      rendered: true,
      warned: true,
      currentFile: 'e2e-reading-external.md'
    });
  });
});
