import { App, Editor, MarkdownView, Notice, Plugin, TFile, type MarkdownFileInfo } from 'obsidian';
import type { LinkerSettings } from '../settings/model';
import { tr } from '../locales/translate';
import type { TextEdit } from '../editor/changes';
import { transformText } from './transform';
import { ConfirmModal, diffExamples } from './confirmation';
import { CurrentWebModal } from './current-web-modal';
import { currentOptions, selectedCurrentResult, type CurrentSelection, type CurrentTitleProvider } from './current-web-plan';
import { createPlan, checkedOutput, checkedResult, StaleConversionError, type ConversionPlan } from './plan';

/** Owns manual conversion commands, preview locks and confirmed writes.
 * The settings getter always reads the live plugin settings.
 */
export class ConversionController {
  constructor(private app: App, private getSettings: () => LinkerSettings,
    private titles?: CurrentTitleProvider) {}

  private disposed = false;
  private webModal?: CurrentWebModal;
  dispose(): void { this.disposed = true; this.webModal?.close(); }

  private get settings(): LinkerSettings { return this.getSettings(); }
  get isApplying(): boolean { return this.manualApplying; }
  get isBusy(): boolean { return this.conversionBusy; }

  private conversionBusy = false;
  private manualApplying = false;

  private editorsFor(file: TFile): Editor[] {
    const editors = new Set<Editor>();
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file?.path === file.path) editors.add(view.editor);
    }
    return [...editors];
  }

  private conversionKey(): string {
    const s = this.settings;
    return JSON.stringify([s.automaticWiki, s.automaticYouTube,
      s.rules.markdown, s.rules.image, s.rules.pdf, s.rules.video, s.rules.audio, s.rules.other,
      s.additionalEmbedExtensions, s.additionalLinkExtensions]);
  }

  /** Shared lock for confirmed conversion and cleaning previews. */
  beginConversion(): (() => void) | null {
    if (this.disposed) return null;
    if (this.conversionBusy) { new Notice(tr(this.settings, 'conversionBusy')); return null; }
    this.conversionBusy = true;
    let released = false;
    return () => {
      if (!released) { released = true; this.conversionBusy = false; }
    };
  }

  private planIsCurrent(file: TFile, plan: ConversionPlan, key: string): boolean {
    return !this.disposed && this.conversionKey() === key && file.path === plan.path &&
      this.app.vault.getAbstractFileByPath(plan.path) === file;
  }

  /** Single editor transaction, with automatic conversion suppressed. */
  applyEditor(editor: Editor, result: { edits: readonly TextEdit[] }): void {
    const changes = result.edits.map(edit => ({
      from: editor.offsetToPos(edit.from), to: editor.offsetToPos(edit.to), text: edit.insert
    }));
    if (!changes.length) return;
    this.manualApplying = true;
    try { editor.transaction({ changes }); }
    finally { this.manualApplying = false; }
  }

  /** Ribbon and command palette share the same confirmation and stale-plan checks. */
  convertActiveNote(): void {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view?.file) { new Notice(tr(this.settings, 'noCurrentNote')); return; }
    void this.previewCurrent(view.getMode() === 'source' ? view.editor : null, view);
  }

  private isOnlyReadingView(file: TFile, view: MarkdownFileInfo): boolean {
    if (!(view instanceof MarkdownView) || view.getMode() !== 'preview') return false;
    const matching = this.app.workspace.getLeavesOfType('markdown').filter(leaf =>
      leaf.view instanceof MarkdownView && leaf.view.file === file);
    return matching.length === 1 && matching[0].view === view;
  }

  private async previewCurrent(editor: Editor | null, view: MarkdownFileInfo): Promise<void> {
    const file = view.file;
    if (!file) return;
    const release = this.beginConversion();
    if (!release) return;
    try {
      const key = this.conversionKey();
      const path = file.path;
      if (!editor && !this.isOnlyReadingView(file, view)) {
        release(); new Notice(tr(this.settings, 'conversionStale')); return;
      }
      const before = editor ? editor.getValue() : await this.app.vault.read(file);
      if (file.path !== path || view.file !== file || key !== this.conversionKey() ||
        (!editor && !this.isOnlyReadingView(file, view))) {
        release(); new Notice(tr(this.settings, 'conversionStale')); return;
      }
      const webEnabled = this.settings.currentNoteWebTitles;
      const isCurrent = () => !this.disposed && file.path === path && view.file === file &&
        this.app.vault.getAbstractFileByPath(path) === file && this.conversionKey() === key &&
        this.settings.currentNoteWebTitles === webEnabled &&
        (editor ? this.editorsFor(file).length === 1 && this.editorsFor(file)[0] === editor &&
          (!(view instanceof MarkdownView) || view.getMode() === 'source') && editor.getValue() === before
          : this.isOnlyReadingView(file, view));
      let selection: CurrentSelection | undefined;
      if (webEnabled && this.titles) {
        const options = currentOptions(before, path, this.app, this.settings);
        if (options.links.length) {
          if (!isCurrent()) throw new StaleConversionError();
          const modal = new CurrentWebModal(this.app, this.settings, options, this.titles, isCurrent);
          this.webModal = modal;
          const chosen = await modal.choose();
          this.webModal = undefined;
          if (!chosen || this.disposed) { release(); return; }
          if (!isCurrent() || (!editor && await this.app.vault.read(file) !== before) || !isCurrent())
            throw new StaleConversionError();
          selection = chosen;
        }
      }
      const transform = (text: string) => selection
        ? selectedCurrentResult(text, path, this.app, this.settings, selection)
        : transformText(text, path, this.app, this.settings);
      const preview = transform(before);
      const failed = selection?.failed ?? 0;
      if (!preview.changes) {
        release();
        new Notice(tr(this.settings, failed ? 'currentTitlesFailed' : 'noChanges', { count: failed }));
        return;
      }
      const plan = createPlan(path, before, preview);
      const description = tr(this.settings, 'currentDescription', { count: preview.changes }) +
        (failed ? ' ' + tr(this.settings, 'currentTitlesFailed', { count: failed }) : '');
      new ConfirmModal(this.app, tr(this.settings, 'currentTitle'),
        description,
        diffExamples(before, preview.text, this.settings), this.settings, async () => {
          try {
            if (view.file !== file || !this.planIsCurrent(file, plan, key) ||
                this.settings.currentNoteWebTitles !== webEnabled)
              throw new StaleConversionError();
            if (editor) {
              const editors = this.editorsFor(file);
              if (editors.length !== 1 || editors[0] !== editor ||
                (view instanceof MarkdownView && view.getMode() !== 'source'))
                throw new StaleConversionError();
              const output = checkedResult(plan, editor.getValue(), transform);
              if (output === null) throw new StaleConversionError();
              this.applyEditor(editor, output);
            } else {
              await this.app.vault.process(file, data => {
                if (!this.planIsCurrent(file, plan, key) || !this.isOnlyReadingView(file, view) ||
                    this.settings.currentNoteWebTitles !== webEnabled)
                  throw new StaleConversionError();
                const output = checkedOutput(plan, data, transform);
                if (output === null) throw new StaleConversionError();
                return output;
              });
            }
            new Notice(tr(this.settings, 'applied', { count: plan.changes }));
          } catch (error) {
            if (error instanceof StaleConversionError) new Notice(tr(this.settings, 'conversionStale'));
            else { console.error('Linker: conversion failed', error); new Notice(tr(this.settings, 'modalError')); }
          } finally { release(); }
        }, release).open();
    } catch (error) {
      release();
      if (error instanceof StaleConversionError) new Notice(tr(this.settings, 'conversionStale'));
      else { console.error('Linker: preview failed', error); new Notice(tr(this.settings, 'modalError')); }
    }
  }

  registerCommands(plugin: Plugin): void {
    plugin.addCommand({
      id: 'convert-current-note', name: tr(this.settings, 'currentCommand'),
      editorCallback: (editor: Editor, view) => { void this.previewCurrent(editor, view); }
    });

    plugin.addCommand({
      id: 'convert-entire-vault', name: tr(this.settings, 'vaultCommand'),
      callback: async () => {
        const release = this.beginConversion();
        if (!release) return;
        try {
          const key = this.conversionKey();
          const settings = { ...this.settings, rules: { ...this.settings.rules } };
          const files = this.app.vault.getMarkdownFiles();
          const plans: { file: TFile; plan: ConversionPlan; example: string }[] = [];
          for (const file of files) {
            const path = file.path;
            const editors = this.editorsFor(file);
            const text = editors[0]?.getValue() ?? await this.app.vault.cachedRead(file);
            const preview = transformText(text, path, this.app, settings);
            if (preview.changes) plans.push({ file, plan: createPlan(path, text, preview),
              example: diffExamples(text, preview.text, settings, 1)[0] || '' });
          }
          if (key !== this.conversionKey()) { release(); new Notice(tr(this.settings, 'conversionStale')); return; }
          const total = plans.reduce((n, p) => n + p.plan.changes, 0);
          if (!total) { release(); new Notice(tr(this.settings, 'noChanges')); return; }
          new ConfirmModal(this.app, tr(this.settings, 'vaultTitle'),
            tr(this.settings, 'vaultDescription', { count: total, files: plans.length }),
            plans.map(p => `${p.plan.path} — ${p.plan.changes}; ${p.example}`), this.settings, async () => {
              let changed = 0, errors = 0, skipped = 0;
              try {
                for (const { file, plan } of plans) {
                  try {
                    if (!this.planIsCurrent(file, plan, key)) throw new StaleConversionError();
                    const editors = this.editorsFor(file);
                    if (editors.length > 1) throw new StaleConversionError();
                    const transform = (text: string) => transformText(text, plan.path, this.app, settings);
                    const editor = editors[0];
                    if (editor) {
                      const current = editor.getValue();
                      const output = checkedResult(plan, current, transform);
                      if (output === null) throw new StaleConversionError();
                      this.applyEditor(editor, output);
                    } else {
                      await this.app.vault.process(file, data => {
                        // Recheck inside the atomic read/modify boundary.
                        if (!this.planIsCurrent(file, plan, key) || this.editorsFor(file).length)
                          throw new StaleConversionError();
                        const output = checkedOutput(plan, data, transform);
                        if (output === null) throw new StaleConversionError();
                        return output;
                      });
                    }
                    changed += plan.changes;
                  } catch (error) {
                    if (error instanceof StaleConversionError) skipped++;
                    else { errors++; console.error('Linker: failed on', plan.path, error); }
                  }
                }
                const detail = (errors ? tr(this.settings, 'vaultErrors', { count: errors }) : '') +
                  (skipped ? tr(this.settings, 'vaultSkipped', { count: skipped }) : '');
                new Notice(tr(this.settings, 'vaultApplied', { count: changed, errors: detail }), 8000);
              } finally { release(); }
            }, release).open();
        } catch (error) {
          release();
          console.error('Linker: preview failed', error);
          new Notice(tr(this.settings, 'modalError'));
        }
      }
    });
  }
}
