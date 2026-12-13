import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

// The harness owns a disposable vault. Only our unique attachment extension
// is eligible for conversion, regardless of other suites' fixture notes.
describe('Linker: confirmed whole-vault conversion', () => {
  const vault = getTemporaryVault();
  it.each(['apply', 'cancel', 'stale'])('%s protects the expected notes', async mode => {
    const result = await evalInObsidian({
      vaultPath: vault.path,
      input: {mode},
      callback: async ({app, obsidianModule, lib:{waitUntil}, mode}) => {
        const plugin = app.plugins.plugins.linker;
        const previous = {...plugin.settings, rules:{...plugin.settings.rules}};
        const extension = 'linkerbulkfixture';
        const raw = '[[attachment.' + extension + ']]';
        const embedded = '!' + raw;
        const protectedText = '~~~md\n' + raw + '\n~~~';
        const fixtures = [];
        const prefix = 'e2e-bulk-' + mode + '-';
        let leaf;
        let modal;
        try {
          Object.assign(plugin.settings, {
            language:'en', automaticWiki:true, automaticYouTube:false,
            pasteYouTube:false, additionalLinkExtensions:'',
            additionalEmbedExtensions:extension,
            rules:{markdown:'link',image:'link',pdf:'link',video:'link',audio:'link',other:'link'}
          });
          const create = async (name,text) => {
            const file = await app.vault.create(prefix+name+'.md',text);
            fixtures.push(file);
            return file;
          };
          const opened = await create('open',raw);
          const closed = await create('closed',raw);
          const protectedFile = await create('protected',protectedText);
          leaf = app.workspace.getLeaf('tab');
          await leaf.openFile(opened);
          const view = leaf.view;
          if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture editor');
          await view.setState({...view.getState(),file:opened.path,mode:'source'},{history:false});
          const editor = view.editor;
          if (editor.getValue() !== raw) throw new Error('Open fixture changed before preview');
          const closedIsOpen = app.workspace.getLeavesOfType('markdown').some(item=>item.view.file===closed);
          if (closedIsOpen) throw new Error('Closed fixture is unexpectedly open');

          app.commands.executeCommandById('linker:convert-entire-vault');
          await waitUntil({
            message:'Whole-vault confirmation did not open',
            predicate:()=> {
              modal = [...document.querySelectorAll('.modal')].find(el=>
                el.querySelector('h2')?.textContent?.trim()==='Convert links in the entire vault?');
              return Boolean(modal);
            }
          });
          const preview = modal.querySelector('p')?.textContent ?? '';
          // Fail closed rather than applying a plan that includes extra files.
          if (!preview.startsWith('2 changes in 2 notes.')) throw new Error('Unexpected fixture plan: '+preview);
          const previewNotes = [...modal.querySelectorAll('li')].map(el=>el.textContent ?? '');
          if (!previewNotes.some(text=>text.startsWith(opened.path+' — ')) ||
              !previewNotes.some(text=>text.startsWith(closed.path+' — '))) {
            throw new Error('Preview did not identify both intended fixtures');
          }
          if (editor.getValue()!==raw || await app.vault.read(closed)!==raw ||
              await app.vault.read(protectedFile)!==protectedText) {
            throw new Error('Preview modified a fixture');
          }
          if (mode==='stale') await app.vault.modify(closed,raw+'\nNew content');
          const notices = new Set(document.querySelectorAll('.notice'));
          const buttonName = mode==='cancel'?'Cancel':'Apply';
          const button = [...modal.querySelectorAll('button')].find(el=>el.textContent?.trim()===buttonName);
          if (!button) throw new Error('Missing '+buttonName+' button');
          button.click();
          await waitUntil({message:'Confirmation stayed open',predicate:()=>!modal.isConnected});
          let notice = '';
          if (mode!=='cancel') {
            await waitUntil({
              message:'Whole-vault completion notice not received',
              predicate:()=>{
                const node=[...document.querySelectorAll('.notice')].find(el=>
                  !notices.has(el) && el.textContent?.startsWith('Linker: converted '));
                notice=node?.textContent ?? '';
                return Boolean(node);
              }
            });
          }
          return {
            open:editor.getValue(),closed:await app.vault.read(closed),
            protected:await app.vault.read(protectedFile),notice
          };
        } finally {
          // A failure before confirmation must never leave the modal active.
          if (modal?.isConnected) {
            const cancel=[...modal.querySelectorAll('button')].find(el=>el.textContent?.trim()==='Cancel');
            cancel?.click();
          }
          Object.assign(plugin.settings,previous);
          if (leaf) leaf.detach();
          for (const file of fixtures) {
            if (app.vault.getAbstractFileByPath(file.path)===file) await app.vault.delete(file);
          }
        }
      }
    });
    const raw='[[attachment.linkerbulkfixture]]';
    expect(result.protected).toBe('~~~md\n'+raw+'\n~~~');
    expect(result.open).toBe(mode==='cancel'?raw:'!'+raw);
    expect(result.closed).toBe(mode==='stale'?raw+'\nNew content':mode==='apply'?'!'+raw:raw);
    if (mode==='apply') expect(result.notice).toBe('Linker: converted 2 links.');
    else if (mode==='stale') expect(result.notice).toBe('Linker: converted 1 links. Skipped 1 changed or ambiguous notes. Run preview again.');
    else expect(result.notice).toBe('');
  });
});
