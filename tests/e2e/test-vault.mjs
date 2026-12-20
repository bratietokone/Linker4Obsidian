// The same test cases work with the standalone disposable harness and the
// workspace runner. Only the latter prefixes every generated note path.
import { inject } from 'vitest';
import { evalInObsidian as evaluate } from 'obsidian-integration-testing';

export function getTestVault() {
  const path = inject('temporaryVaultPath');
  if (!path) throw new Error('E2E vault setup failed');
  return {path, fixturePrefix:inject('linkerFixturePrefix') ?? ''};
}
export function evalInObsidian(params) {
  return evaluate({...params, input:{...params.input, fixturePrefix:getTestVault().fixturePrefix}});
}
