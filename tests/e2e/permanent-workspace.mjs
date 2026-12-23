// Vitest global setup for the existing permanent Linker vault.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createTransportFromOptions, evalInObsidian } from 'obsidian-integration-testing';
import fixture from '../fixtures/permanent-smoke.cjs';

let transport;
export async function setup(project) {
  const {LINKER_E2E_VAULT:vaultPath, LINKER_E2E_CONFIG:configDirectory, LINKER_E2E_NOTE:notePath} = process.env;
  const root = path.join(fs.realpathSync(os.homedir()), 'Linker-Test');
  assert.equal(vaultPath, path.join(root, 'Linker-Test'));
  assert.equal(fs.realpathSync(vaultPath), vaultPath);
  assert.equal(fs.readFileSync(path.join(root, '.linker-test-workspace'), 'utf8'), 'linker-test-workspace-v1\n');
  assert.match(configDirectory, /^\.obsidian-linker-e2e-[a-zA-Z0-9]+$/);
  assert.match(notePath, /^Linker-E2E-[a-zA-Z0-9]+\/Smoke\.md$/);
  const config = path.join(vaultPath, configDirectory);
  const note = path.join(vaultPath, notePath);
  assert.equal(fs.realpathSync(config), config);
  assert.equal(fs.realpathSync(note), note);
  assert.equal(fs.readFileSync(note, 'utf8'), fixture.permanentSmokeOriginal);
  const savedPath = path.join(config, 'plugins/linker/data.json');
  const saved = fs.existsSync(savedPath) ? JSON.parse(fs.readFileSync(savedPath, 'utf8')) : null;
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(config, 'community-plugins.json'), 'utf8')), ['linker']);

  const requestedVersion = process.env.LINKER_OBSIDIAN_VERSION;
  if (requestedVersion) assert.match(requestedVersion, /^\d+\.\d+\.\d+$/);
  transport = await createTransportFromOptions({
    type: 'obsidian-cdp',
    configDirectory,
    isObsidianAppVisible: process.env.OBSIDIAN_E2E_VISIBLE === '1',
    shouldSweepLeftovers: false,
    ...(requestedVersion ? { obsidianVersion: requestedVersion } : {})
  });
  try {
    await transport.registerVault(vaultPath);
    const result = await evalInObsidian({
      transport, vaultPath,
      input: {smoke:{vaultPath, configDirectory, notePath, saved, requestedVersion,
        original:fixture.permanentSmokeOriginal, expected:fixture.permanentSmokeExpected}},
      callback: async ({app, obsidianModule, lib:{waitUntil}, smoke:input}) => {
        // Fail before invoking any plugin command if the actual target differs.
        if (input.requestedVersion && obsidianModule.apiVersion !== input.requestedVersion)
          throw new Error('Wrong requested Obsidian version: ' + obsidianModule.apiVersion);
        if (app.vault.adapter.getBasePath() !== input.vaultPath ||
            app.vault.configDir !== input.configDirectory) throw new Error('Wrong smoke-test vault/configuration');
        if (!app.plugins.plugins.linker) await app.plugins.enablePlugin('linker');
        const plugin = app.plugins.plugins.linker;
        if (!plugin) throw new Error('Linker did not load');
        if (JSON.stringify((await plugin.loadData()) ?? null) !== JSON.stringify(input.saved))
          throw new Error('Copied settings not loaded from test configuration');
        Object.assign(plugin.settings, {
          automaticWiki:false, automaticYouTube:false, automaticWebTitles:false,
          currentNoteWebTitles:false, processNewNotes:false,
          cleaner:{enabled:true, disabledBuiltinIds:[], excludedDomains:[], customRules:[]}
        });
        await plugin.saveSettings();
        const file = app.vault.getAbstractFileByPath(input.notePath);
        if (!(file instanceof obsidianModule.TFile)) throw new Error('Missing smoke note');
        const leaf = app.workspace.getLeaf('tab');
        await leaf.openFile(file);
        const view = leaf.view;
        if (!(view instanceof obsidianModule.MarkdownView)) throw new Error('Missing fixture editor');
        await view.setState({...view.getState(), file:file.path, mode:'source'}, {history:false});
        app.workspace.setActiveLeaf(leaf, {focus:true});
        const editor = view.editor;
        editor.focus();
        const check = () => {
          if (app.workspace.getActiveViewOfType(obsidianModule.MarkdownView) !== view ||
              view.file?.path !== input.notePath) throw new Error('Smoke note is not active');
        };
        check();
        if (editor.getValue() !== input.original) throw new Error('Unexpected smoke note content');
        const awaitContent = expected => waitUntil({
          message:'Permanent vault cleaner content mismatch', predicate:()=>editor.getValue()===expected
        });
        editor.setCursor({line:0,ch:25});
        if (!app.commands.executeCommandById('linker:clean-web-link')) throw new Error('Cleaner command unavailable');
        await awaitContent(input.expected);
        editor.undo();
        await awaitContent(input.original);
        editor.redo();
        await awaitContent(input.expected);
        for (const line of [1,2]) {
          check();
          editor.setCursor({line,ch:12});
          app.commands.executeCommandById('linker:clean-web-link');
          if (editor.getValue() !== input.expected) throw new Error('Protected URL changed');
        }
        await app.plugins.disablePlugin('linker');
        await app.plugins.enablePlugin('linker');
        const restored = app.plugins.plugins.linker;
        if (!restored || restored === plugin || !restored.settings.cleaner.enabled ||
            restored.settings.automaticWiki !== false || restored.settings.automaticYouTube !== false)
          throw new Error('Settings did not persist across reload');
        leaf.detach();
        // The copied preferences passed the smoke test. Reset ONLY the test
        // configuration to the defaults required by the ordinary E2E cases.
        await restored.saveData(null);
        await app.plugins.disablePlugin('linker');
        await app.plugins.enablePlugin('linker');
        const fresh = app.plugins.plugins.linker;
        if (!fresh || fresh.settings.cleaner.enabled || !fresh.settings.automaticWiki)
          throw new Error('Could not establish default E2E preferences');
        return {vault:app.vault.adapter.getBasePath(), config:app.vault.configDir, version:obsidianModule.apiVersion};
      }
    });
    assert.equal(result.vault, vaultPath);
    assert.equal(result.config, configDirectory);
    console.log('Permanent vault:', result.vault);
    console.log('Obsidian version:', result.version);
    console.log('Permanent vault smoke PASS: copied settings, cleaner command, protected text, undo/redo, settings reload.');
    const endpoint = transport.getOwnedInstanceEndpoint();
    assert.ok(endpoint?.port, 'Owned CDP endpoint unavailable');
    // Same context contract used by obsidian-integration-testing 19.0.0:
    // all workers attach to this instance; no temporary vault is created.
    project.provide('obsidianTransport', {type:'obsidian-cdp',
      host:endpoint.host, port:endpoint.port, isHarnessOwnedInstance:true});
    project.provide('temporaryVaultPath', vaultPath);
    project.provide('linkerPermanentConfig', configDirectory);
    project.provide('linkerFixturePrefix', path.posix.dirname(notePath) + '/');
    // A successful workspace run must prove it used this setup, not the
    // upstream fallback which creates a different vault.
    fs.writeFileSync(path.join(path.dirname(note), '.verified-target.json'),
      JSON.stringify({vault:result.vault, config:result.config}), {flag:'wx',mode:0o600});
    console.log('ALL desktop E2E suites will use:', vaultPath);
  } catch (error) {
    await teardown();
    throw error;
  }
}

export async function teardown() {
  const instance = transport;
  transport = undefined;
  if (instance) await instance.dispose();
}
