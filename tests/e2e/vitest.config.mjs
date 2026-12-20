import { defineConfig } from 'vitest/config';

// Both modes use a harness-owned process and fresh profile. Only the
// workspace runner supplies the validated permanent vault session.
const permanent = Boolean(process.env.LINKER_E2E_VAULT);
if (!permanent && (process.env.LINKER_E2E_CONFIG || process.env.LINKER_E2E_NOTE))
  throw new Error('Incomplete permanent E2E session configuration');
export default defineConfig({
  test: {
    include: ['*.e2e.test.mjs'],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 45_000,
    hookTimeout: 120_000,
    globalSetup: [permanent ? './permanent-workspace.mjs' : 'obsidian-integration-testing/vitest-global-setup-plugin'],
    setupFiles: ['obsidian-integration-testing/vitest-setup', ...(permanent ? ['./verify-target.mjs'] : [])],
    environmentOptions: {
      obsidianTransport: {
        type: 'obsidian-cdp',
        isObsidianAppVisible: process.env.OBSIDIAN_E2E_VISIBLE === '1'
      }
    }
  }
});
