import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';

describe('Linker external links in Reading View', () => {
  const vault = getTestVault();
  const run = (callback, input = {}) => evalInObsidian({
    vaultPath: vault.path, callback, input
  });

  it('intercepts a file link click and reports a missing file safely', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, lib: { clickElement, waitUntil } }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.externalEnabled = true;
      await plugin.saveSettings();

      // A deliberately nonexistent target under the test-fixture directory
      // guarantees that no external desktop application is launched.
      const base = app.vault.adapter.getBasePath();
      const missing = base + '/' + fixturePrefix + '__linker_e2e_missing_directory__/report.pdf';
      const url = 'file://' + missing;
      const file = await app.vault.create(fixturePrefix + 'e2e-reading-external.md',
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
        // after this file in the common test vault.
        await view.setState({ ...view.getState(), file: file.path, mode: 'source' },
          { history: false });
      }
    });
    expect(result).toEqual({
      rendered: true,
      warned: true,
      currentFile: vault.fixturePrefix+'e2e-reading-external.md'
    });
  });
  it('intercepts a missing external file in a real popout Reading View', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, lib: { waitUntil } }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.externalEnabled = true;
      plugin.settings.language = 'en';
      await plugin.saveSettings();
      const missing = app.vault.adapter.getBasePath() + '/' + fixturePrefix + '__linker_missing_popout__/report.pdf';
      const file = await app.vault.create(fixturePrefix + 'e2e-popout-external.md','[Missing](<file://' + missing + '>)');
      const leaf = app.workspace.getLeaf('window');
      try {
        await leaf.openFile(file);
        const view = leaf.view;
        if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('No popout Markdown view');
        await view.setState({...view.getState(),file:file.path,mode:'preview'},{history:false});
        const doc = view.containerEl.ownerDocument;
        if (doc === document) throw new Error('Expected a separate document');
        const findAnchor = () => [...view.containerEl.querySelectorAll('.markdown-preview-view a')]
          .find(a => (a.getAttribute('href') || a.getAttribute('data-href') || '').startsWith('file://'));
        await waitUntil({message:'Missing rendered popout link',predicate:()=>Boolean(findAnchor())});
        const anchor = findAnchor();
        let fallback = false;
        // If Linker fails to intercept at capture, block the native shell
        // action at the anchor anyway, keeping the test safe.
        anchor.addEventListener('click', event => {fallback=true;event.preventDefault();event.stopImmediatePropagation();},{once:true});
        const event = new doc.defaultView.MouseEvent('click',{bubbles:true,cancelable:true,button:0});
        anchor.dispatchEvent(event);
        return {prevented:event.defaultPrevented,fallback,separate:true};
      } finally {leaf.detach();}
    });
    expect(result).toEqual({prevented:true,fallback:false,separate:true});
  });
});
