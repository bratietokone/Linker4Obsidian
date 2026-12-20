import { EditorState, type Extension } from '@codemirror/state';
import { editorInfoField, type App } from 'obsidian';
import type { Span } from '../../editor/changes';
import type { CleanerSettings } from './settings';
import { planPasteCleaning } from './paste-plan';

/** Compose cleaning with the original paste transaction, including selection,
 * effects and history annotations. Update listeners see the final clean URLs. */
export function cleanerPasteExtension(app: App, getSettings: () => CleanerSettings,
  isManualApplying: () => boolean): Extension {
  return EditorState.transactionFilter.of(tx => {
    const settings = getSettings();
    if (!settings.enabled || !settings.cleanOnPaste || isManualApplying() ||
        !tx.docChanged || !tx.isUserEvent('input.paste') || tx.startState.readOnly) return tx;
    const info = tx.startState.field(editorInfoField, false);
    const file = info?.file;
    if (!file || file.extension !== 'md' || !info.editor ||
        app.vault.getAbstractFileByPath(file.path) !== file) return tx;
    const ranges: Span[] = [];
    tx.changes.iterChanges((_a, _b, from, to, inserted) => {
      if (inserted.length) ranges.push({ from, to });
    });
    const edits = planPasteCleaning(tx.newDoc.toString(), ranges, settings);
    return edits.length ? [tx, { changes: edits, sequential: true }] : tx;
  });
}
