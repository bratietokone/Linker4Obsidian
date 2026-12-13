import { App, Modal, Notice, Setting } from 'obsidian';
import type { LinkerSettings } from '../settings/model';
import { tr } from '../locales/translate';

export function diffExamples(before: string, after: string, settings: LinkerSettings, limit = 6): string[] {
  const a = before.split('\n'), b = after.split('\n');
  const examples: string[] = [];
  for (let i = 0; i < Math.min(a.length, b.length) && examples.length < limit; i++) {
    if (a[i] === b[i]) continue;
    const clip = (s: string) => s.trim().slice(0, 100);
    examples.push(tr(settings, 'lineExample', { line: i + 1, before: clip(a[i]), after: clip(b[i]) }));
  }
  return examples;
}

export class ConfirmModal extends Modal {
  private confirmed = false;
  constructor(app: App, private titleText: string, private description: string,
    private examples: string[], private settings: LinkerSettings, private onConfirm: () => Promise<void>, private onDismiss: () => void) { super(app); }
  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl('h2', { text: this.titleText });
    contentEl.createEl('p', { text: this.description });
    if (this.examples.length) {
      const list = contentEl.createEl('ul');
      for (const example of this.examples.slice(0, 20)) list.createEl('li', { text: example });
      if (this.examples.length > 20) contentEl.createEl('p', { text: tr(this.settings, 'moreExamples', { count: this.examples.length - 20 }) });
    }
    new Setting(contentEl)
      .addButton(btn => btn.setButtonText(tr(this.settings, 'cancel')).onClick(() => this.close()))
      .addButton(btn => btn.setButtonText(tr(this.settings, 'apply')).setCta().onClick(async () => {
        if (this.confirmed) return;
        this.confirmed = true;
        this.close();
        try { await this.onConfirm(); }
        catch (err) { console.error('Linker: conversion failed', err); new Notice(tr(this.settings, 'modalError')); }
      }));
  }
  onClose(): void {
    this.contentEl.empty();
    if (!this.confirmed) this.onDismiss();
  }
}
