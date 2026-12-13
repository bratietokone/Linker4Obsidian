import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';

const VIDEO = 'https://youtu.be/dQw4w9WgXcQ';
const EMBED = '![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)';

// No clipboard mocks. This file is excluded from ordinary E2E.
// It intentionally replaces the disposable VM clipboard, never saves its
// previous contents, and clears it afterwards. Do not run with host sharing.
describe('Linker: isolated VM native clipboard', () => {
  const vault = getTemporaryVault();
  it.each([true,false])('native paste with automatic embedding=%s', async enabled => {
    if (process.env.LINKER_NATIVE_VM_TESTS !== '1' || process.env.CI) {
      throw new Error('Native VM test opt-in is missing.');
    }
    try {
      // Write fixture BEFORE reading, then verify compositor round trip.
      // Do not log unexpected clipboard data or preserve it.
      try {
        execFileSync('wl-copy',['--type','text/plain'],{
          input:VIDEO,stdio:['pipe','ignore','ignore'],timeout:5000
        });
        const actual=execFileSync('wl-paste',['--no-newline','--type','text/plain'],{
          encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:5000,maxBuffer:16384
        });
        if (actual!==VIDEO) throw new Error('Clipboard mismatch');
      } catch {
        throw new Error('VM clipboard fixture verification failed; no paste shortcut issued.');
      }
      const result = await evalInObsidian({
        vaultPath:vault.path, input:{enabled,url:VIDEO,embed:EMBED},
        callback:async ({app,obsidianModule,lib:{pressKey,waitUntil},enabled,url,embed})=>{
          const plugin=app.plugins.plugins.linker;
          plugin.settings.automaticWiki=false;
          plugin.settings.automaticYouTube=true;
          plugin.settings.pasteYouTube=enabled;
          const file=await app.vault.create('native-paste-'+enabled+'.md','');
          await app.workspace.getLeaf(false).openFile(file);
          const view=app.workspace.getActiveViewOfType(obsidianModule.MarkdownView);
          if (!view) throw new Error('Missing fixture editor');
          await view.setState({...view.getState(),file:file.path,mode:'source'},{history:false});
          const editor=view.editor;
          editor.focus();
          if (!editor.hasFocus() || editor.getValue()!=='') throw new Error('Fixture editor not ready');
          let seen=false,blocked=false,trusted=false;
          // Guard actual renderer paste before Obsidian handles it. Unexpected
          // payloads are blocked, never included in the assertion or logs.
          const guard=event=>{
            seen=true;
            const data=event.clipboardData;
            trusted=event.isTrusted;
            if (!trusted || !view.containerEl.contains(event.target) ||
                data?.getData('text/plain')!==url ||
                [...(data?.types ?? [])].some(type=>type!=='text/plain')) {
              blocked=true;
              event.preventDefault();
              event.stopImmediatePropagation();
            }
          };
          window.addEventListener('paste',guard,true);
          try {
            await pressKey({key:'v',modifiers:['Mod']});
            await waitUntil({message:'No native paste event received',predicate:()=>seen});
            if (blocked) throw new Error('Native paste was blocked by the fixture guard');
            const expected=enabled?embed:url;
            await waitUntil({message:'Native paste did not produce expected fixture',predicate:()=>editor.getValue()===expected});
            return {trusted,matched:editor.getValue()===expected};
          } finally {
            window.removeEventListener('paste',guard,true);
            // Do not leave an unexpected editor payload for diagnostic dumps.
            if (editor.getValue()!==url && editor.getValue()!==embed) editor.setValue('');
          }
        }
      });
      expect(result).toEqual({trusted:true,matched:true});
    } finally {
      try {
        execFileSync('wl-copy',['--clear'],{stdio:'ignore',timeout:5000});
      } catch {
        throw new Error('Could not clear the disposable VM clipboard');
      }
    }
  });
});
