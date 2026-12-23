import { describe, expect, it } from 'vitest';
import { evalInObsidian, getTestVault } from './test-vault.mjs';

const VIDEO = 'https://youtu.be/dQw4w9WgXcQ';
const EMBED = '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';

describe('Linker in a real Obsidian (test vault)', () => {
  const vault = getTestVault();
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
    const content = await run(async ({ app, fixturePrefix, obsidianModule }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = true;
      plugin.settings.automaticYouTube = false;
      await plugin.saveSettings();
      const file = await app.vault.create(fixturePrefix + 'e2e-wiki.md', '');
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
    const content = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();
      const file = await app.vault.create(fixturePrefix + 'e2e-no-auto-youtube.md', '');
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
    const content = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();
      const file = await app.vault.create(fixturePrefix + 'e2e-auto-youtube.md', '');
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
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();
      const file = await app.vault.create(fixturePrefix + 'e2e-manual-youtube.md', '');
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
    const result = await run(async ({ app, lib: { waitUntil } }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.externalEnabled = true;
      await plugin.saveSettings();
      const row = name => [...document.querySelectorAll('.setting-item')].find(item =>
        item.querySelector('.setting-item-name')?.textContent?.trim() === name);
      const toggle = () => row('Enable external links')?.querySelector('.checkbox-container');
      // Older Obsidian uses Linker's navigation button; 1.13+ renders a native
      // declarative page as a clickable setting row. Exercise either real UI.
      const navigation = () => [...document.querySelectorAll('.modal button')]
        .find(button => button.textContent?.trim() === 'External files and folders') ??
        row('External files and folders');
      try {
        app.setting.open();
        app.setting.openTabById('linker');
        await waitUntil({ message: 'External links settings section not found',
          predicate: () => Boolean(toggle() || navigation()) });
        if (!toggle()) navigation().click();
        await waitUntil({ message: 'External link switch not found',
          predicate: () => Boolean(toggle()) });

        toggle().click();
        await new Promise(resolve => setTimeout(resolve, 100));
        const off = plugin.settings.externalEnabled;
        toggle().click();
        await new Promise(resolve => setTimeout(resolve, 100));
        const on = plugin.settings.externalEnabled;
        return { off, on };
      } finally {
        app.setting.close();
      }
    });
    expect(result).toEqual({ off: false, on: true });
  });

  it('handles a paste through Obsidian workspace events with a real editor', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();

      const file = await app.vault.create(fixturePrefix + 'e2e-paste-event.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.focus();

      const transfer = new DataTransfer();
      transfer.setData('text/plain', url);
      const event = new ClipboardEvent('paste', { clipboardData: transfer, cancelable: true, bubbles: true });
      // Exercise Linker's actual registered Obsidian paste handler, not a mock
      // or a system clipboard. The OS-level shortcut is a separate concern.
      app.workspace.trigger('editor-paste', event, view.editor, view);
      return { prevented: event.defaultPrevented, content: view.editor.getValue() };
    }, { url: VIDEO });
    expect(result).toEqual({ prevented: true, content: EMBED });
  });

  it('does not intercept a YouTube paste inside a fenced code block', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();

      const file = await app.vault.create(fixturePrefix + 'e2e-paste-code.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.setValue('```\n\n```');
      view.editor.setCursor({ line: 1, ch: 0 });
      view.editor.focus();

      const transfer = new DataTransfer();
      transfer.setData('text/plain', url);
      const event = new ClipboardEvent('paste', { clipboardData: transfer, cancelable: true, bubbles: true });
      app.workspace.trigger('editor-paste', event, view.editor, view);
      return { prevented: event.defaultPrevented, content: view.editor.getValue() };
    }, { url: VIDEO });
    expect(result).toEqual({ prevented: false, content: '```\n\n```' });
  });

  it('completes a YouTube URL typed through trusted keyboard events', async () => {
    const content = await run(async ({ app, fixturePrefix, lib: { typeIntoEditor, pressKey, waitUntil }, obsidianModule, url, embed }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();

      const file = await app.vault.create(fixturePrefix + 'e2e-trusted-typing.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      await typeIntoEditor({ editor: view.editor, text: url });
      const unfinished = view.editor.getValue();
      if (unfinished !== url) throw new Error('Unfinished URL was transformed during typing');
      await pressKey({ key: ' ' });
      await waitUntil({
        message: 'Linker did not embed the YouTube URL after typing a separator',
        predicate: () => view.editor.getValue().trim() === embed
      });
      return view.editor.getValue().trim();
    }, { url: VIDEO, embed: EMBED });
    expect(content).toBe(EMBED);
  });

  it('does not convert YouTube via command when the master switch is off', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = false;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();
      const file = await app.vault.create(fixturePrefix + 'e2e-youtube-master-off.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.setValue(url);
      view.editor.focus();
      const modalCount = document.querySelectorAll('.modal').length;
      const invoked = app.commands.executeCommandById('linker:convert-current-note');
      return {
        invoked,
        content: view.editor.getValue(),
        previewOpened: document.querySelectorAll('.modal').length > modalCount
      };
    }, { url: VIDEO });
    expect(result).toEqual({ invoked: true, content: VIDEO, previewOpened: false });
  });

  it('cancels the manual conversion without changing a note', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = false;
      await plugin.saveSettings();
      const file = await app.vault.create(fixturePrefix + 'e2e-manual-cancel.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.setValue(url);
      view.editor.focus();
      const invoked = app.commands.executeCommandById('linker:convert-current-note');
      const buttons = [...document.querySelectorAll('.modal button')];
      const cancel = buttons.find(button => button.textContent?.trim() === 'Cancel');
      if (!cancel) throw new Error('Preview Cancel button not found');
      cancel.click();
      return { invoked, content: view.editor.getValue() };
    }, { url: VIDEO });
    expect(result).toEqual({ invoked: true, content: VIDEO });
  });

  it('refreshes external-link widgets when their master switch changes', async () => {
    const result = await run(async ({ app, fixturePrefix, lib: { waitUntil }, obsidianModule }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = false;
      plugin.settings.externalEnabled = true;
      await plugin.saveSettings();

      const file = await app.vault.create(fixturePrefix + 'e2e-external-widgets.md', '');
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No active Markdown editor');
      view.editor.setValue('[[external:/tmp/linker-e2e-report.pdf|Local report]]\n\nOther text');
      view.editor.setCursor({ line: 2, ch: 5 });
      view.editor.focus();

      const hasWidget = () => Boolean(view.containerEl.querySelector('[role="link"][title="external:/tmp/linker-e2e-report.pdf"]'));
      const inspect = () => {
        const cm = view.editor.cm;
        // The private CodeMirror plugin array is inspected ONLY after a
        // failure; it is not part of Linker's runtime API or assertions.
        const decorations = [];
        for (const [index, instance] of (cm?.plugins ?? []).entries()) {
          const ranges = instance?.value?.decorations;
          if (!ranges || typeof ranges.between !== 'function') continue;
          const matches = [];
          try {
            ranges.between(0, cm.state.doc.length, (from, to, decoration) => {
              const widget = decoration?.spec?.widget;
              if (widget?.target?.startsWith('external:')) {
                matches.push({ from, to, label: widget.label, target: widget.target });
              }
            });
          } catch (error) {
            matches.push({ inspectError: String(error) });
          }
          if (matches.length) decorations.push({ index, matches });
        }
        const text = view.containerEl.querySelector('.cm-content')?.textContent ?? '';
        return {
          enabled: plugin.settings.externalEnabled,
          hasWidget: hasWidget(),
          decorations,
          codeMirrorPlugins: cm?.plugins?.length ?? -1,
          cursor: view.editor.getCursor(),
          selectionHead: cm?.state.selection.main.head,
          visibleRanges: cm?.visibleRanges?.map(range => ({ from: range.from, to: range.to })),
          editorText: view.editor.getValue(),
          renderedText: text.slice(0, 300),
          roleLinks: [...view.containerEl.querySelectorAll('[role="link"]')].map(element => ({
            title: element.getAttribute('title'), text: element.textContent
          }))
        };
      };
      await waitUntil({ message: 'External-link widget was not rendered', predicate: hasWidget });
      const beforeState = inspect();
      const before = hasWidget();
      plugin.settings.externalEnabled = false;
      plugin.refreshExternalLinkViews();
      await waitUntil({
        message: 'External-link widget stayed active after disabling the setting',
        predicate: () => !hasWidget()
      });
      const offState = inspect();
      const off = hasWidget();
      plugin.settings.externalEnabled = true;
      plugin.refreshExternalLinkViews();
      try {
        await waitUntil({ message: 'External-link widget did not return after enabling', predicate: hasWidget });
      } catch (error) {
        throw new Error('External-widget refresh diagnostic: ' + JSON.stringify({
          before: beforeState,
          disabled: offState,
          enabledAgain: inspect()
        }) + '; cause: ' + String(error));
      }
      const on = hasWidget();
      return { before, off, on };
    });
    expect(result).toEqual({ before: true, off: false, on: true });
  });
  it('preserves undo and redo of a confirmed YouTube conversion', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, url, embed }) => {
      const plugin = app.plugins.plugins.linker;
      plugin.settings.language = 'en';
      plugin.settings.automaticWiki = false;
      plugin.settings.automaticYouTube = true;
      plugin.settings.pasteYouTube = true;
      await plugin.saveSettings();
      const file = await app.vault.create(fixturePrefix + 'e2e-history-youtube.md', url);
      await app.workspace.getLeaf(false).openFile(file);
      const view = app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No Markdown editor');
      await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
      const editor = view.editor;
      editor.focus();
      const before = editor.getValue();
      app.commands.executeCommandById('linker:convert-current-note');
      const apply = [...document.querySelectorAll('.modal button')].find(button=>button.textContent?.trim()==='Apply');
      if (!apply) throw new Error('No Apply button');
      apply.click();
      await new Promise(resolve=>setTimeout(resolve,150));
      const converted = editor.getValue();
      if (converted !== embed) throw new Error('Manual conversion failed');
      editor.focus();
      editor.undo();
      await new Promise(resolve=>setTimeout(resolve,100));
      const undone = editor.getValue();
      editor.redo();
      await new Promise(resolve=>setTimeout(resolve,100));
      return {before,converted,undone,redone:editor.getValue()};
    }, {url:VIDEO,embed:EMBED});
    expect(result).toEqual({before:VIDEO,converted:EMBED,undone:VIDEO,redone:EMBED});
  });

  it('keeps selected prose between same-line confirmed Wiki edits', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule }) => {
      const plugin=app.plugins.plugins.linker;
      plugin.settings.language='en';
      plugin.settings.automaticWiki=true;
      plugin.settings.automaticYouTube=false;
      await plugin.saveSettings();
      const file=await app.vault.create(fixturePrefix + 'e2e-manual-disjoint.md','[[a.png]] keep [[b.pdf]]');
      await app.workspace.getLeaf(false).openFile(file);
      const view=app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No Markdown editor');
      await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
      const editor=view.editor;
      editor.focus();
      editor.setSelection({line:0,ch:10},{line:0,ch:14});
      const before=editor.getSelection();
      app.commands.executeCommandById('linker:convert-current-note');
      const apply=[...document.querySelectorAll('.modal button')].find(button=>button.textContent?.trim()==='Apply');
      if (!apply) throw new Error('No Apply button');
      apply.click();
      await new Promise(resolve=>setTimeout(resolve,150));
      return {before,after:editor.getSelection(),content:editor.getValue()};
    });
    expect(result).toEqual({before:'keep',after:'keep',content:'![[a.png]] keep ![[b.pdf]]'});
  });

  it('keeps disjoint selections outside automatic Wiki edits', async () => {
    const result = await run(async ({ app, fixturePrefix, obsidianModule, lib:{waitUntil} }) => {
      const plugin=app.plugins.plugins.linker;
      plugin.settings.automaticWiki=true;
      plugin.settings.automaticYouTube=false;
      await plugin.saveSettings();
      const file=await app.vault.create(fixturePrefix + 'e2e-selection-wiki.md','[[a]] keep [[b]] tail');
      await app.workspace.getLeaf(false).openFile(file);
      const view=app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
      if (!view) throw new Error('No Markdown editor');
      await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
      const editor=view.editor;
      editor.focus();
      const pos=ch=>({line:0,ch});
      editor.setSelections([{anchor:pos(6),head:pos(10)},{anchor:pos(17),head:pos(21)}]);
      const selected=()=>editor.listSelections().map(range=>
        editor.getRange(range.anchor,range.head));
      const before=selected();
      editor.transaction({changes:[
        {from:pos(3),to:pos(3),text:'.png'},
        {from:pos(14),to:pos(14),text:'.pdf'}
      ]});
      const expected='![[a.png]] keep ![[b.pdf]] tail';
      await waitUntil({message:'Disjoint Wiki edits not applied',predicate:()=>editor.getValue()===expected});
      return {before,after:selected(),content:editor.getValue()};
    });
    expect(result).toEqual({before:['keep','tail'],after:['keep','tail'],
      content:'![[a.png]] keep ![[b.pdf]] tail'});
  });
});
