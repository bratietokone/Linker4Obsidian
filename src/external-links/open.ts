import { Notice } from 'obsidian';
import * as fs from 'node:fs';
import { openLocalPath, revealLocalPath } from '../externalPlatform';
import { normalizeLocalPath, resolveExternalTarget, isExecutablePath, type ExternalOpenMode } from './paths';

export type Translate = (key: string, params?: Record<string, string | number>) => string;

export async function openExternalTarget(target: string, mode: ExternalOpenMode, t: Translate): Promise<void> {
  const filename = resolveExternalTarget(target);
  if (!filename) { new Notice(t('externalInvalidPath')); return; }
  let realPath: string;
  let isExecutable: boolean;
  try {
    const resolved = normalizeLocalPath(await fs.promises.realpath(filename));
    if (!resolved) { new Notice(t('externalInvalidPath')); return; }
    realPath = resolved;
    const stat = await fs.promises.stat(realPath);
    // Never hand devices, pipes, sockets or other special files to the shell.
    if (!stat.isFile() && !stat.isDirectory()) { new Notice(t('externalInvalidPath')); return; }
    isExecutable = isExecutablePath(filename) || isExecutablePath(realPath) ||
      (!stat.isDirectory() && process.platform !== 'win32' && (stat.mode & 0o111) !== 0);
  } catch {
    new Notice(t('externalMissing', { path: filename }));
    return;
  }
  try {
    if (mode === 'reveal' || isExecutable) await revealLocalPath(filename);
    // Open the checked canonical target, rather than following the original
    // symlink again. This narrows but does not eliminate filesystem races.
    else await openLocalPath(realPath);
  } catch (error) {
    console.error('Linker: cannot open external file', error);
    new Notice(t('externalOpenFailed'));
  }
}
