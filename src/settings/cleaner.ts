import { App, Modal, Notice, Setting } from 'obsidian';
import { cleanWebUrl } from '../web-links/cleaner/clean';
import { BUILTIN_RULES, matchesParameter, type CleanerRule } from '../web-links/cleaner/rules';
import { parseList, validDomain, validPattern, type CleanerSettings } from '../web-links/cleaner/settings';
import type { TranslationKey } from '../locales';

type Translate = (key: TranslationKey) => string;

class RuleModal extends Modal {
  constructor(app: App, private rule: CleanerRule, private t: Translate, private settings: CleanerSettings,
    private commit: (rule: CleanerRule) => Promise<void>) { super(app); }
  onOpen(): void {
    const el = this.contentEl, t = this.t;
    let domains = this.rule.domains.join(', '), remove = this.rule.remove.join(', '), keep = (this.rule.keep ?? []).join(', ');
    let url = '';
    const draft = (): CleanerRule | null => {
      const d = parseList(domains), r = parseList(remove), k = parseList(keep);
      return d.every(validDomain) && r.every(validPattern) && k.every(validPattern) && (r.length || k.length)
        ? { id: this.rule.id, domains: d, remove: r, keep: k } : null;
    };
    const update = (): void => {
      const next = draft();
      output.empty();
      if (!next) { output.createEl('p', { text: t('cleanerInvalid') }); return; }
      if (!next.domains.length && next.remove.length) output.createEl('p', { text: t('cleanerGlobalWarning') });
      const risky = ['id', 'v', 'q', 'page', 'lang', 'redirect', 'search', 'sort', 'filter', 't']
        .filter(name => next.remove.some(pattern => matchesParameter(name, pattern)));
      if (risky.length) output.createEl('p', { text: t('cleanerRiskWarning') + ': ' + risky.join(', ') });
      if (!url) return;
      const result = cleanWebUrl(url, { ...this.settings,
        customRules: [...this.settings.customRules.filter(r => r.id !== next.id), next] });
      const statuses = { cleaned: 'cleanerPreviewCleaned', unchanged: 'cleanerPreviewUnchanged',
        excluded: 'cleanerPreviewExcluded', protected: 'cleanerPreviewProtected', invalid: 'cleanerPreviewInvalid' } as const;
      output.createEl('p', { text: t(statuses[result.status]) });
      output.createEl('p', { text: result.url, cls: 'linker-cleaner-preview-url' });
      if (result.removed.length) output.createEl('p', { text: t('cleanerPreviewRemoved') + ': ' + result.removed.join(', ') });
    };
    el.createEl('h2', { text: t('cleanerRule') });
    new Setting(el).setName(t('cleanerDomains')).setDesc(t('cleanerDomainsDesc'))
      .addText(field => field.setValue(domains).onChange(v => { domains = v; update(); }));
    new Setting(el).setName(t('cleanerRemove')).setDesc(t('cleanerPatternsDesc'))
      .addText(field => field.setValue(remove).onChange(v => { remove = v; update(); }));
    new Setting(el).setName(t('cleanerKeep')).setDesc(t('cleanerPatternsDesc'))
      .addText(field => field.setValue(keep).onChange(v => { keep = v; update(); }));
    new Setting(el).setName(t('cleanerPreview')).setDesc(t('cleanerPreviewDesc'))
      .addText(field => field.setPlaceholder('https://example.com/?id=42&utm_source=test').onChange(v => { url = v; update(); }));
    const output = el.createDiv({ cls: 'linker-cleaner-preview' });
    update();
    new Setting(el).addButton(b => b.setButtonText(t('cancel')).onClick(() => this.close()))
      .addButton(b => b.setButtonText(t('apply')).setCta().onClick(async () => {
        const next = draft();
        if (!next) { new Notice(t('cleanerInvalid')); return; }
        await this.commit(next);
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
    new Setting(el).setName(t(rule.id === 'tracking' ? 'cleanerTracking' : 'cleanerYouTube')).setDesc([rule.domains.join(', '), rule.remove.join(', ')].filter(Boolean).join(' — '))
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
  const edit = (rule: CleanerRule) => new RuleModal(app, rule, t, settings, async next => {
    settings.customRules = [...settings.customRules.filter(r => r.id !== next.id), next];
    await save(); refresh();
  }).open();
  for (const rule of settings.customRules) {
    new Setting(el).setName(rule.domains.join(', ') || t('cleanerAllDomains'))
      .setDesc([rule.remove.length ? t('cleanerRemove') + ': ' + rule.remove.join(', ') : '', rule.keep?.length ? t('cleanerKeep') + ': ' + rule.keep.join(', ') : ''].filter(Boolean).join(' / '))
      .addButton(b => b.setButtonText(t('cleanerEdit')).onClick(() => edit(rule)))
      .addButton(b => b.setButtonText(t('cleanerDelete')).onClick(async () => {
        settings.customRules = settings.customRules.filter(r => r.id !== rule.id);
        await save(); refresh();
      }));
  }
  new Setting(el).setDesc(t('cleanerCustomDesc')).addButton(b => b.setButtonText(t('cleanerAdd')).onClick(() => {
    let n = 1;
    while (settings.customRules.some(r => r.id === 'custom-' + n)) n++;
    edit({ id: 'custom-' + n, domains: [], remove: [], keep: [] });
  }));
}
