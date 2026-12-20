'use strict';

// This operator tool is not part of the published plugin. Never use a real vault.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash, randomUUID } = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { permanentSmokeOriginal } = require('../tests/fixtures/permanent-smoke.cjs');
const { fixtureFiles } = require('../tests/fixtures/test-vault.cjs');

const repo = path.resolve(__dirname, '..');
const marker = 'linker-test-workspace-v1\n';
const artifacts = ['main.js', 'manifest.json', 'styles.css'];
const hash = data => createHash('sha256').update(data).digest('hex');
const bytes = value => Buffer.isBuffer(value) ? value : Buffer.from(value);
const id = () => new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);

function stat(target) {
  try { return fs.lstatSync(target); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// Walk every component below the managed root; never follow a symlink.
function directory(target) {
  const existing = stat(target);
  if (!existing) fs.mkdirSync(target, { mode: 0o700 });
  else if (!existing.isDirectory() || existing.isSymbolicLink())
    throw new Error('Expected a real directory: ' + target);
}
function contained(root, relative, createParents = true) {
  const parts = relative.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || part.includes('\\')))
    throw new Error('Invalid managed path: ' + relative);
  let current = root;
  for (const part of parts.slice(0, -1)) {
    current = path.join(current, part);
    if (createParents) directory(current);
    else if (!stat(current)) return null;
    else if (!stat(current).isDirectory() || stat(current).isSymbolicLink())
      throw new Error('Unsafe managed path: ' + current);
  }
  return path.join(current, parts.at(-1));
}
function regular(target) {
  const existing = stat(target);
  if (existing && (!existing.isFile() || existing.isSymbolicLink()))
    throw new Error('Expected a regular file: ' + target);
  return existing;
}
function write(root, relative, content, replace = false, mode = 0o600) {
  const target = contained(root, relative);
  const existing = regular(target);
  if (existing && !replace) return;
  if (replace) {
    // Replace only managed artifacts; never write through hard links.
    const temp = target + '.linker-' + randomUUID();
    try {
      fs.writeFileSync(temp, content, { flag: 'wx', mode });
      fs.renameSync(temp, target);
    } finally { if (stat(temp)) fs.unlinkSync(temp); }
  } else fs.writeFileSync(target, content, { flag: 'wx', mode });
}
function openWorkspace(root, create = true) {
  if (!path.isAbsolute(root) || path.basename(root) !== 'Linker-Test' ||
      fs.realpathSync(path.dirname(root)) !== path.dirname(root))
    throw new Error('Expected Linker-Test in a real parent directory.');
  const existed = stat(root);
  if (!existed) {
    if (!create) throw new Error('Initialize Linker-Test first.');
    directory(root);
    fs.writeFileSync(path.join(root, '.linker-test-workspace'), marker, {flag:'wx', mode:0o600});
  } else {
    if (!existed.isDirectory() || existed.isSymbolicLink()) throw new Error('Unsafe workspace root: ' + root);
    const mark = path.join(root, '.linker-test-workspace');
    if (!regular(mark) || fs.readFileSync(mark, 'utf8') !== marker)
      throw new Error('Refusing to modify existing unmarked directory: ' + root);
  }
  for (const name of ['Linker-Test', 'External', 'Fixtures', 'Reports']) directory(path.join(root, name));
  return root;
}

function readBuild(source) {
  const build = Object.fromEntries(artifacts.map(name => {
    const target = path.join(source, name);
    if (!regular(target)) throw new Error('Missing build file: ' + target);
    const data = fs.readFileSync(target);
    if (!data.length) throw new Error('Empty build file: ' + target);
    return [name, data];
  }));
  const manifest = JSON.parse(build['manifest.json'].toString('utf8'));
  if (manifest.id !== 'linker') throw new Error('Unexpected plugin ID.');
  return build;
}

function seed(root) {
  const files = fixtureFiles(path.join(root, 'External'));
  const digest = createHash('sha256');
  for (const [name, content] of Object.entries(files))
    digest.update(JSON.stringify([name, hash(bytes(content))]));
  const baseline = 'Fixtures/' + digest.digest('hex').slice(0, 16);
  for (const [name, content] of Object.entries(files)) {
    const mode = name === 'External/Reveal-only.txt' ? 0o700 : 0o600;
    write(root, baseline + '/' + name, content, false, mode);
    write(root, name, content, false, mode);
  }
  return baseline;
}

function prepare(root, source, revision) {
  const build = readBuild(source);
  openWorkspace(root);
  const baseline = seed(root);
  const plugin = 'Linker-Test/.obsidian/plugins/linker/';
  // Check every existing build target before replacing any of them.
  for (const name of artifacts) regular(contained(root, plugin + name));
  regular(contained(root, plugin + 'data.json')); // refuse symlinked settings without reading them
  for (const name of artifacts) write(root, plugin + name, build[name], true);
  // Only initialize the list for a new vault. Preserve all later choices and
  // never create, read or write Linker's data.json on installation.
  write(root, 'Linker-Test/.obsidian/community-plugins.json', '["linker"]\n');
  for (const name of artifacts) {
    const installed = fs.readFileSync(contained(root, plugin + name, false));
    if (hash(installed) !== hash(build[name])) throw new Error('Installed build mismatch: ' + name);
  }
  const record = {
    revision, baseline, vault: path.join(root, 'Linker-Test'),
    version: JSON.parse(build['manifest.json'].toString('utf8')).version,
    sha256: Object.fromEntries(artifacts.map(name => [name, hash(build[name])]))
  };
  const report = 'Reports/build-' + id() + '.json';
  write(root, report, JSON.stringify(record, null, 2) + '\n');
  console.log('Vault:', path.join(root, 'Linker-Test'));
  console.log('Build:', revision, record.sha256['main.js']);
  console.log('Build record:', path.join(root, report));
  return record;
}

// All desktop suites use the real permanent vault in workspace mode.
// Protect the existing files, isolate test configuration and fixture notes,
// and retain a backup if any out-of-scope change is detected.
function snapshotVault(vault) {
  const entries = [];
  function walk(dir, prefix = '') {
    for (const name of fs.readdirSync(dir).sort()) {
      const target = path.join(dir, name);
      const relative = prefix + name;
      const info = fs.lstatSync(target);
      if (info.isDirectory()) {
        entries.push([relative, 'directory']);
        walk(target, relative + '/');
      } else if (info.isFile()) entries.push([relative, hash(fs.readFileSync(target))]);
      else throw new Error('Unsupported file in permanent test vault: ' + relative);
    }
  }
  walk(vault);
  return JSON.stringify(entries);
}

function createPermanentSmoke(root, source) {
  openWorkspace(root, false);
  const vault = path.join(root, 'Linker-Test');
  const before = snapshotVault(vault);
  const build = readBuild(source);
  const savedPath = contained(root, 'Linker-Test/.obsidian/plugins/linker/data.json', false);
  const saved = savedPath && regular(savedPath) ? fs.readFileSync(savedPath) : null;
  if (fs.readdirSync(vault).some(name => /^(?:\.obsidian-linker-e2e-|Linker-E2E-)/.test(name)))
    throw new Error('Previous E2E session artifacts found; inspect them before starting another run.');
  const backup = fs.mkdtempSync(path.join(root, 'Reports', 'e2e-backup-'));
  const backupIdentity = fs.lstatSync(backup);
  // Keep the original contents in a private recovery copy until the final
  // byte-for-byte preservation check succeeds. Never restore over a changed file.
  fs.cpSync(vault, path.join(backup, 'original'), {recursive:true, preserveTimestamps:true, errorOnExist:true, force:false});
  if (snapshotVault(path.join(backup, 'original')) !== before)
    throw new Error('Recovery copy mismatch: ' + backup);
  const owned = [];
  function temporary(prefix) {
    const target = fs.mkdtempSync(path.join(vault, prefix));
    const { dev, ino } = fs.lstatSync(target);
    owned.push({target, dev, ino});
    return target;
  }
  function cleanup() {
    for (const {target, dev, ino} of owned.reverse()) {
      const info = stat(target);
      if (!info || !info.isDirectory() || info.dev !== dev || info.ino !== ino)
        throw new Error('Smoke directory identity changed; refusing cleanup: ' + target);
      fs.rmSync(target, {recursive:true});
    }
    owned.length = 0;
    if (snapshotVault(vault) !== before)
      throw new Error('Permanent vault changed outside smoke fixtures; recovery copy: ' + backup);
    const backupInfo = stat(backup);
    if (!backupInfo || !backupInfo.isDirectory() || backupInfo.dev !== backupIdentity.dev || backupInfo.ino !== backupIdentity.ino)
      throw new Error('Recovery copy identity changed; refusing cleanup: ' + backup);
    fs.rmSync(backup, {recursive:true});
  }
  try {
    const config = temporary('.obsidian-linker-e2e-');
    const notes = temporary('Linker-E2E-');
    for (const name of artifacts) write(config, 'plugins/linker/' + name, build[name]);
    if (saved) write(config, 'plugins/linker/data.json', saved);
    write(config, 'community-plugins.json', '["linker"]\n');
    write(config, 'app.json', '{"alwaysUpdateLinks":true,"settingsPopoutWindow":false}\n');
    write(notes, 'Smoke.md', permanentSmokeOriginal);
    return {
      vault, configDirectory:path.basename(config),
      notePath:path.basename(notes) + '/Smoke.md',
      backup,
      sha256:Object.fromEntries(artifacts.map(name => [name, hash(build[name])])),
      cleanup
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function reset(root) {
  openWorkspace(root, false);
  const backup = 'Reports/reset-' + id();
  const destination = contained(root, backup);
  directory(destination);
  // Move whole trees into a backup, not delete or overwrite them. Keep every
  // note outside Examples and all of .obsidian untouched.
  for (const name of ['Linker-Test/Examples', 'External']) {
    const from = contained(root, name);
    if (!stat(from)) continue;
    if (!stat(from).isDirectory() || stat(from).isSymbolicLink())
      throw new Error('Unsafe reset source: ' + from);
    const to = contained(root, backup + '/' + name);
    fs.renameSync(from, to);
  }
  seed(root);
  console.log('Previous examples and external files saved to:', destination);
  return destination;
}

function revision() {
  const clean = execFileSync('git', ['status', '--porcelain', '--untracked-files=normal'], {cwd:repo, encoding:'utf8'}).trim();
  if (clean) throw new Error('Use a clean checkout so the build is attributable to a commit.');
  return execFileSync('git', ['rev-parse', 'HEAD'], {cwd:repo, encoding:'utf8'}).trim();
}

async function runTests(root) {
  const commit = revision();
  openWorkspace(root);
  const report = contained(root, 'Reports/test-' + id() + '.log');
  const fd = fs.openSync(report, 'wx', 0o600);
  const log = line => { process.stdout.write(line); fs.writeSync(fd, line); };
  function run(command, args, env = process.env) {
    log('\n$ ' + command + ' ' + args.join(' ') + '\n');
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, {cwd:repo, env, stdio:['ignore','pipe','pipe']});
      for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
        process.stdout.write(chunk); fs.writeSync(fd, chunk);
      });
      child.on('error', reject);
      child.on('close', (code, signal) =>
        code === 0 ? resolve() : reject(new Error(command + ' failed: ' + args.join(' ') + ' (' + (signal || code) + ')')));
    });
  }
  try {
    log('Commit: ' + commit + '\nNode: ' + process.version + '\n');
    seed(root);
    for (const task of ['validate','typecheck','lint','build','test','test:e2e:check'])
      await run('npm', task === 'test' ? ['test'] : ['run', task]);
    // Publish the exact successful checkout's fresh bundle only after tests pass.
    if (revision() !== commit) throw new Error('Checkout changed during verification.');
    const smoke = createPermanentSmoke(root, repo);
    try {
      log('\nPermanent vault for ALL desktop E2E suites: ' + smoke.vault + '\n');
      log('Recovery copy until integrity check: ' + smoke.backup + '\n');
      await run('npm', ['run', 'test:e2e'], {...process.env,
        LINKER_E2E_VAULT:smoke.vault,
        LINKER_E2E_CONFIG:smoke.configDirectory,
        LINKER_E2E_NOTE:smoke.notePath
      });
      const receipt = path.join(smoke.vault,path.dirname(smoke.notePath),'.verified-target.json');
      if (!regular(receipt)) throw new Error('Missing permanent-vault E2E setup receipt; installation refused.');
      const target = JSON.parse(fs.readFileSync(receipt,'utf8'));
      if (target.vault !== smoke.vault || target.config !== smoke.configDirectory)
        throw new Error('E2E target did not match the permanent vault.');
    } finally {
      smoke.cleanup();
    }
    log('Permanent vault notes and normal configuration unchanged.\n');
    if (revision() !== commit) throw new Error('Checkout changed during verification.');
    const currentBuild = readBuild(repo);
    for (const name of artifacts)
      if (hash(currentBuild[name]) !== smoke.sha256[name]) throw new Error('Build changed after desktop E2E: ' + name);
    const installed = prepare(root, repo, commit);
    log('\nInstalled vault: ' + installed.vault + '\nInstalled build SHA-256: ' + installed.sha256['main.js'] + '\nPASS\n');
  } catch (error) {
    log('\nFAIL: ' + error.message + '\n');
    throw error;
  } finally {
    fs.closeSync(fd);
    console.log('Test report:', report);
  }
}

async function main() {
  const root = path.join(fs.realpathSync(os.homedir()), 'Linker-Test');
  const command = process.argv[2];
  if (process.argv.length !== 3 || !['prepare','reset','run'].includes(command))
    throw new Error('Usage: node scripts/test-workspace.cjs prepare|reset|run');
  if (command === 'reset') reset(root);
  else if (command === 'prepare') prepare(root, repo, revision());
  else await runTests(root);
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = { prepare, reset, openWorkspace, createPermanentSmoke };
