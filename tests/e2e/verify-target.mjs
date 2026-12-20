import { beforeAll, inject } from 'vitest';
import { evalInObsidian } from 'obsidian-integration-testing';

// Verify in every suite, from the actual renderer, before any test writes.
beforeAll(async () => {
  const vaultPath = inject('temporaryVaultPath');
  const configDirectory = inject('linkerPermanentConfig');
  const fixturePrefix = inject('linkerFixturePrefix');
  if (!vaultPath || !configDirectory || !fixturePrefix) throw new Error('Permanent E2E context missing');
  await evalInObsidian({
    vaultPath, input:{expected:{vaultPath,configDirectory,fixturePrefix}},
    callback:({app, obsidianModule, expected}) => {
      if (app.vault.adapter.getBasePath() !== expected.vaultPath ||
          app.vault.configDir !== expected.configDirectory ||
          !(app.vault.getAbstractFileByPath(expected.fixturePrefix.slice(0,-1)) instanceof obsidianModule.TFolder))
        throw new Error('E2E renderer is not using the selected permanent vault and fixture directory');
      if (!app.plugins.plugins.linker) throw new Error('Linker should be loaded before each suite');
    }
  });
});
