import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vitest/config';
import base from './vitest.config.mjs';

// Intentionally separate entry point. Never run on an ordinary desktop.
// Virtualization detection is an additional guard, not proof of isolation.
if (process.env.LINKER_E2E_VAULT) throw new Error('Native tests require a disposable vault');
if (process.env.LINKER_NATIVE_VM_TESTS !== '1' || process.env.CI ||
    process.platform !== 'linux' || !process.env.WAYLAND_DISPLAY ||
    !process.env.XDG_RUNTIME_DIR || process.env.OBSIDIAN_E2E_VISIBLE !== '1') {
  throw new Error('Native tests require explicit opt-in, a visible Wayland session and a dedicated isolated Linux VM.');
}
try {
  execFileSync('systemd-detect-virt', ['--vm', '--quiet'], {stdio:'ignore'});
  for (const command of ['wl-copy','wl-paste']) {
    execFileSync(command, ['--version'], {stdio:'ignore',timeout:5000});
  }
} catch {
  throw new Error('Native tests require a detected VM and wl-clipboard tools.');
}
export default defineConfig({
  ...base,
  test: {...base.test, include:['*.native.test.mjs']}
});
