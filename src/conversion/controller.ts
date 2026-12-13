import { App, Editor, MarkdownView, Notice, Plugin, TFile } from 'obsidian';
import type { LinkerSettings } from '../settings/model';
import { tr } from '../locales/translate';
import { transformText } from './transform';
import { ConfirmModal, diffExamples } from './confirmation';
import { createPlan, checkedOutput, lineEdits, StaleConversionError, type ConversionPlan } from './plan';

/** Owns manual conversion commands, preview locks and confirmed writes.
 * The settings getter always reads the live plugin settings.
 */
export class ConversionController {
  constructor(private app: App, private getSettings: () => LinkerSettings) {}

  private get settings(): LinkerSettings { return this.getSettings(); }
  get isApplying(): boolean { return this.manualApplying; }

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

  private beginConversion(): (() => void) | null {
    if (this.conversionBusy) { new Notice(tr(this.settings, 'conversionBusy')); return null; }
    this.conversionBusy = true;
    let released = false;
    return () => {
      if (!released) { released = true; this.conversionBusy = false; }
    };
  }

  private planIsCurrent(file: TFile, plan: ConversionPlan, key: string): boolean {
    return this.conversionKey() === key && file.path === plan.path &&
      this.app.vault.getAbstractFileByPath(plan.path) === file;
  }

  private applyEditor(editor: Editor, before: string, after: string): void {
    const changes = lineEdits(before, after).map(edit => ({
      from: editor.offsetToPos(edit.from), to: editor.offsetToPos(edit.to), text: edit.text
    }));
    if (!changes.length) return;
    this.manualApplying = true;
    try { editor.transaction({ changes }); }
    finally { this.manualApplying = false; }
  }

  registerCommands(plugin: Plugin): void {
    plugin.addCommand({
      id: 'convert-current-note', name: tr(this.settings, 'currentCommand'),
      editorCallback: (editor: Editor, view) => {
        const file = view.file;
        if (!file) return;
        const release = this.beginConversion();
        if (!release) return;
        try {
          const key = this.conversionKey();
          const before = editor.getValue();
          const preview = transformText(before, file.path, this.app, this.settings);
          if (!preview.changes) { release(); new Notice(tr(this.settings, 'noChanges')); return; }
          const plan = createPlan(file.path, before, preview);
          new ConfirmModal(this.app, tr(this.settings, 'currentTitle'),
            tr(this.settings, 'currentDescription', { count: preview.changes }),
            diffExamples(before, preview.text, this.settings), this.settings, async () => {
              try {
                const editors = this.editorsFor(file);
                if (view.file !== file || !this.planIsCurrent(file, plan, key) ||
                  editors.length !== 1 || editors[0] !== editor) {
                  new Notice(tr(this.settings, 'conversionStale')); return;
                }
                const current = editor.getValue();
                const output = checkedOutput(plan, current,
                  text => transformText(text, plan.path, this.app, this.settings));
                if (output === null) { new Notice(tr(this.settings, 'conversionStale')); return; }
                this.applyEditor(editor, current, output);
                new Notice(tr(this.settings, 'applied', { count: plan.changes }));
              } finally { release(); }
            }, release).open();
        } catch (error) {
          release();
          console.error('Linker: preview failed', error);
          new Notice(tr(this.settings, 'modalError'));
        }
      }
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
                      const output = checkedOutput(plan, current, transform);
                      if (output === null) throw new StaleConversionError();
                      this.applyEditor(editor, current, output);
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
