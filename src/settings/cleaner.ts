import { App, Modal, Setting, type ButtonComponent, type ToggleComponent } from 'obsidian';
import { cleanWebUrl } from '../web-links/cleaner/clean';
import { BUILTIN_RULES, matchesParameter, type CleanerRule } from '../web-links/cleaner/rules';
import type { CleanerSettings } from '../web-links/cleaner/settings';
import { validateCleanerDraft, validateCleanerField } from '../web-links/cleaner/validation';
import { addCleanerField } from './cleaner-validation';
import type { TranslationKey } from '../locales';

type Translate = (key: TranslationKey) => string;

class RuleModal extends Modal {
  constructor(app: App, private rule: CleanerRule, private t: Translate, private settings: CleanerSettings,
    private commit: (rule: CleanerRule) => Promise<void>) { super(app); }
  onOpen(): void {
    const el = this.contentEl, t = this.t;
    let domains = this.rule.domains.join(', '), remove = this.rule.remove.join(', '), keep = (this.rule.keep ?? []).join(', ');
    let url = '', parametersEdited = false;
    let apply!: ButtonComponent;
    const draft = () => validateCleanerDraft(this.rule.id, domains, remove, keep);
    const update = (): void => {
      const validation = draft(), next = validation.rule;
      showDomainErrors(validation.domains.issues);
      showRemoveErrors(validation.remove.issues);
      showKeepErrors(validation.keep.issues);
      const emptyMessage = validation.empty ? t('cleanerRuleRequired') : '';
      const showEmptyError = parametersEdited && validation.empty;
      emptyHint.classList.toggle('linker-cleaner-field-error', showEmptyError);
      emptyHint.classList.toggle('setting-item-description', !showEmptyError);
      if (emptyHint.textContent !== emptyMessage) emptyHint.setText(emptyMessage);
      apply.setDisabled(!next);
      output.empty();
      if (!next) return;
      if (!next.domains.length && next.remove.length) output.createEl('p', { text: t('cleanerGlobalWarning'), cls: 'linker-cleaner-warning' });
      const risky = ['id', 'v', 'q', 'page', 'lang', 'redirect', 'search', 'sort', 'filter', 't']
        .filter(name => next.remove.some(pattern => matchesParameter(name, pattern)));
      if (risky.length) output.createEl('p', { text: t('cleanerRiskWarning') + ': ' + risky.join(', '), cls: 'linker-cleaner-warning' });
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
    const showDomainErrors = addCleanerField(new Setting(el).setName(t('cleanerDomains')).setDesc(t('cleanerDomainsDesc')),
      domains, t, v => { domains = v; update(); });
    const showRemoveErrors = addCleanerField(new Setting(el).setName(t('cleanerRemove')).setDesc(t('cleanerPatternsDesc')),
      remove, t, v => { remove = v; parametersEdited = true; update(); });
    const showKeepErrors = addCleanerField(new Setting(el).setName(t('cleanerKeep')).setDesc(t('cleanerPatternsDesc')),
      keep, t, v => { keep = v; parametersEdited = true; update(); });
    const emptyHint = el.createDiv({ cls: 'linker-cleaner-empty-hint setting-item-description' });
    emptyHint.setAttribute('aria-live', 'polite');
    new Setting(el).setName(t('cleanerPreview')).setDesc(t('cleanerPreviewDesc'))
      .addText(field => field.setPlaceholder('https://example.com/?id=42&utm_source=test').onChange(v => { url = v; update(); }));
    const output = el.createDiv({ cls: 'linker-cleaner-preview' });
    new Setting(el).addButton(b => b.setButtonText(t('cancel')).onClick(() => this.close()))
      .addButton(b => {
        apply = b;
        b.setButtonText(t('apply')).setCta().onClick(async () => {
          const next = draft().rule;
          if (!next) { update(); return; }
          await this.commit(next);
          this.close();
        });
      });
    update();
  }
  onClose(): void { this.contentEl.empty(); }
}

export function renderCleanerSettings(app: App, el: HTMLElement, settings: CleanerSettings,
  t: Translate, save: () => Promise<void>, refresh: () => void): void {
  let pasteToggle: ToggleComponent;
  new Setting(el).setName(t('cleanerEnabled')).setDesc(t('cleanerEnabledDesc'))
    .addToggle(toggle => toggle.setValue(settings.enabled).onChange(async v => {
      settings.enabled = v; pasteToggle.setDisabled(!v); await save();
    }));
  new Setting(el).setName(t('cleanerAutoPaste')).setDesc(t('cleanerAutoPasteDesc'))
    .addToggle(toggle => {
      pasteToggle = toggle;
      toggle.setValue(settings.cleanOnPaste).setDisabled(!settings.enabled).onChange(async v => {
        settings.cleanOnPaste = v; await save();
      });
    });
  el.createEl('p', { text: t('cleanerManualHint') });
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
  let applyExcluded!: ButtonComponent;
  const excludedSetting = new Setting(el).setName(t('cleanerExcluded')).setDesc(t('cleanerExcludedDesc'));
  const checkExclusions = () => {
    const validation = validateCleanerField(excluded, 'domain');
    showExcludedErrors(validation.issues);
    applyExcluded.setDisabled(validation.issues.length > 0);
    return validation;
  };
  const showExcludedErrors = addCleanerField(excludedSetting, excluded, t, v => { excluded = v; checkExclusions(); });
  excludedSetting.addButton(b => {
    applyExcluded = b;
    b.setButtonText(t('apply')).onClick(async () => {
      const { values, issues } = checkExclusions();
      if (issues.length) return;
      settings.excludedDomains = values; await save();
    });
  });
  checkExclusions();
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
