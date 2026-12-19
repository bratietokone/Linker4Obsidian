import { App, Modal, Notice, Setting } from 'obsidian';
import { BUILTIN_RULES, type CleanerRule } from '../web-links/cleaner/rules';
import { parseList, validDomain, validPattern, type CleanerSettings } from '../web-links/cleaner/settings';
import type { TranslationKey } from '../locales';

type Translate = (key: TranslationKey) => string;

class RuleModal extends Modal {
  constructor(app: App, private rule: CleanerRule, private t: Translate,
    private commit: (rule: CleanerRule) => Promise<void>) { super(app); }
  onOpen(): void {
    const el = this.contentEl, t = this.t;
    let domains = this.rule.domains.join(', '), remove = this.rule.remove.join(', '), keep = (this.rule.keep ?? []).join(', ');
    el.createEl('h2', { text: t('cleanerRule') });
    new Setting(el).setName(t('cleanerDomains')).setDesc(t('cleanerDomainsDesc'))
      .addText(field => field.setValue(domains).onChange(v => { domains = v; }));
    new Setting(el).setName(t('cleanerRemove')).setDesc(t('cleanerPatternsDesc'))
      .addText(field => field.setValue(remove).onChange(v => { remove = v; }));
    new Setting(el).setName(t('cleanerKeep')).setDesc(t('cleanerPatternsDesc'))
      .addText(field => field.setValue(keep).onChange(v => { keep = v; }));
    new Setting(el).addButton(b => b.setButtonText(t('cancel')).onClick(() => this.close()))
      .addButton(b => b.setButtonText(t('apply')).setCta().onClick(async () => {
        const d = parseList(domains), r = parseList(remove), k = parseList(keep);
        if (!d.every(validDomain) || !r.every(validPattern) || !k.every(validPattern) || (!r.length && !k.length)) {
          new Notice(t('cleanerInvalid')); return;
        }
        await this.commit({ id: this.rule.id, domains: d, remove: r, keep: k });
        this.close();
      }));
  }
  onClose(): void { this.contentEl.empty(); }
}

export function renderCleanerSettings(app: App, el: HTMLElement, settings: CleanerSettings,
  t: Translate, save: () => Promise<void>, refresh: () => void): void {
  new Setting(el).setName(t('cleanerEnabled')).setDesc(t('cleanerEnabledDesc'))
    .addToggle(toggle => toggle.setValue(settings.enabled).onChange(async v => {
      settings.enabled = v; await save();
    }));
  el.createEl('p', { text: t('cleanerPending') });
  new Setting(el).setName(t('cleanerBuiltin')).setHeading();
  for (const rule of BUILTIN_RULES) {
    new Setting(el).setName(rule.domains.join(', ') || t('cleanerAllDomains')).setDesc(rule.remove.join(', '))
      .addToggle(toggle => toggle.setValue(!settings.disabledBuiltinIds.includes(rule.id)).onChange(async v => {
        settings.disabledBuiltinIds = settings.disabledBuiltinIds.filter(id => id !== rule.id);
        if (!v) settings.disabledBuiltinIds.push(rule.id);
        await save();
      }));
  }
  let excluded = settings.excludedDomains.join(', ');
  new Setting(el).setName(t('cleanerExcluded')).setDesc(t('cleanerExcludedDesc'))
    .addText(field => field.setValue(excluded).onChange(v => { excluded = v; }))
    .addButton(b => b.setButtonText(t('apply')).onClick(async () => {
      const domains = parseList(excluded);
      if (!domains.every(validDomain)) { new Notice(t('cleanerInvalid')); return; }
      settings.excludedDomains = domains; await save();
    }));
  new Setting(el).setName(t('cleanerCustom')).setHeading();
  const edit = (rule: CleanerRule) => new RuleModal(app, rule, t, async next => {
    settings.customRules = [...settings.customRules.filter(r => r.id !== next.id), next];
    await save(); refresh();
  }).open();
  for (const rule of settings.customRules) {
    new Setting(el).setName(rule.domains.join(', ') || t('cleanerAllDomains'))
      .setDesc(t('cleanerRemove') + ': ' + rule.remove.join(', ') + ' / ' + t('cleanerKeep') + ': ' + (rule.keep ?? []).join(', '))
      .addButton(b => b.setButtonText(t('cleanerEdit')).onClick(() => edit(rule)))
      .addButton(b => b.setButtonText(t('cleanerDelete')).onClick(async () => {
        settings.customRules = settings.customRules.filter(r => r.id !== rule.id);
        await save(); refresh();
      }));
  }
  new Setting(el).addButton(b => b.setButtonText(t('cleanerAdd')).onClick(() => {
    let n = 1;
    while (settings.customRules.some(r => r.id === 'custom-' + n)) n++;
    edit({ id: 'custom-' + n, domains: [], remove: [], keep: [] });
  }));
}
