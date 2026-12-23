import { MarkdownView, type App, type Editor, type TFile } from 'obsidian';
import { contentFingerprint, StaleConversionError } from '../../conversion/plan';
import type { TextEdit } from '../../editor/changes';
import { planCleaningBatch, selectCleaningBatch, type CleaningChange } from './batch-plan';
import type { CleanerSettings } from './settings';

export interface VaultCleaningNote {
  file: TFile;
  path: string;
  fingerprint: string;
  changes: readonly CleaningChange[];
  lines: readonly number[];
}
export type VaultSelection = ReadonlyMap<number, ReadonlySet<number>>;
export interface CleaningIssue { path: string; reason: 'stale' | 'error'; }
export interface VaultScan { notes: VaultCleaningNote[]; issues: CleaningIssue[]; }
export interface VaultCleaningReport {
  links: number;
  files: number;
  issues: CleaningIssue[];
  remaining: number;
}

type Target = { kind: 'disk' } | { kind: 'editor'; editor: Editor; view: MarkdownView };

/** A split or a stale view is ambiguous. A single Reading View can be
 * treated as disk-backed, but never write disk behind an open source editor. */
function targetFor(app: App, file: TFile, path: string): Target | null {
  if (file.path !== path || app.vault.getAbstractFileByPath(path) !== file) return null;
  const views = app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
    .filter((view): view is MarkdownView => view instanceof MarkdownView &&
      (view.file === file || view.file?.path === path));
  if (views.length > 1 || (views.length === 1 && views[0].file !== file)) return null;
  if (!views.length || views[0].getMode() === 'preview') return { kind: 'disk' };
  const view = views[0];
  return view.getMode() === 'source' && view.editor ? { kind: 'editor', editor: view.editor, view } : null;
}

function sameTarget(a: Target, b: Target | null): boolean {
  return b !== null && (a.kind === 'disk' ? b.kind === 'disk' :
    b.kind === 'editor' && a.view === b.view && a.editor === b.editor);
}

function lineNumbers(text: string, changes: readonly CleaningChange[]): number[] {
  let position = 0, line = 1;
  return changes.map(change => {
    while (position < change.target.from) if (text[position++] === '\n') line++;
    return line;
  });
}

/** Keep only hashes and proposals, not full copies of the entire vault. */
export async function scanVaultCleaning(app: App, files: readonly TFile[], settings: CleanerSettings,
  current: () => boolean, progress: (done: number, total: number) => void): Promise<VaultScan> {
  const result: VaultScan = { notes: [], issues: [] };
  for (let i = 0; i < files.length; i++) {
    if (!current()) break;
    const file = files[i], path = file.path;
    try {
      const target = targetFor(app, file, path);
      if (!target) throw new StaleConversionError();
      const text = target.kind === 'editor' ? target.editor.getValue() : await app.vault.read(file);
      if (!current()) break;
      if (!sameTarget(target, targetFor(app, file, path))) throw new StaleConversionError();
      const changes = planCleaningBatch(text, settings);
      if (changes.length) result.notes.push({ file, path, fingerprint: contentFingerprint(text),
        changes, lines: lineNumbers(text, changes) });
    } catch (error) {
      result.issues.push({ path, reason: error instanceof StaleConversionError ? 'stale' : 'error' });
    }
    progress(i + 1, files.length);
    // Yield to the UI even if all reads complete synchronously.
    if (i % 10 === 9) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
  }
  return result;
}

function editedText(text: string, edits: readonly TextEdit[]): string {
  const chunks: string[] = [];
  let pos = 0;
  for (const edit of edits) { chunks.push(text.slice(pos, edit.from), edit.insert); pos = edit.to; }
  chunks.push(text.slice(pos));
  return chunks.join('');
}

/** Per-note atomicity, not a simultaneous vault-wide transaction. Recheck
 * content, rules and context inside each disk process callback. */
export async function applyVaultCleaning(app: App, notes: readonly VaultCleaningNote[], selection: VaultSelection,
  settings: CleanerSettings, current: () => boolean, applyEditor: (editor: Editor, edits: readonly TextEdit[]) => void,
  progress: (done: number, total: number) => void): Promise<VaultCleaningReport> {
  const chosen = [...selection].filter(([, indexes]) => indexes.size > 0).sort(([a], [b]) => a - b);
  const report: VaultCleaningReport = { links: 0, files: 0, issues: [], remaining: chosen.length };
  // Fail closed on invalid UI input, even if a future caller supplies it.
  if (chosen.some(([index, indexes]) => !Number.isInteger(index) || index < 0 || index >= notes.length ||
    [...indexes].some(i => !Number.isInteger(i) || i < 0 || i >= notes[index].changes.length))) return report;
  let done = 0;
  for (const [index, selected] of chosen) {
    if (!current()) break;
    const note = notes[index];
    const verify = (text: string): TextEdit[] => {
      if (!current() || contentFingerprint(text) !== note.fingerprint) throw new StaleConversionError();
      const changes = selectCleaningBatch(text, settings, note.changes, selected);
      if (!changes?.length) throw new StaleConversionError();
      return changes.map(change => change.edit);
    };
    try {
      const target = targetFor(app, note.file, note.path);
      if (!target) throw new StaleConversionError();
      if (target.kind === 'editor') {
        const edits = verify(target.editor.getValue());
        if (!sameTarget(target, targetFor(app, note.file, note.path)) || !current()) throw new StaleConversionError();
        applyEditor(target.editor, edits);
      } else {
        await app.vault.process(note.file, text => {
          if (!sameTarget(target, targetFor(app, note.file, note.path))) throw new StaleConversionError();
          return editedText(text, verify(text));
        });
      }
      report.links += selected.size;
      report.files++;
    } catch (error) {
      report.issues.push({ path: note.path, reason: error instanceof StaleConversionError ? 'stale' : 'error' });
    }
    report.remaining--;
    progress(++done, chosen.length);
    // Allow Stop to take effect between consecutive open editors as well.
    if (done % 10 === 0) await new Promise<void>(resolve => window.setTimeout(resolve, 0));
  }
  return report;
}
