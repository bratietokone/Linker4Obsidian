'use strict';
// Parse every opt-in desktop E2E suite, not just the first file.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const dir = path.join(root, 'tests', 'e2e');
const names = fs.readdirSync(dir).filter(name => name.endsWith('.e2e.test.mjs'));
if (names.length === 0) throw new Error('No E2E suites found.');
for (const name of names) {
  execFileSync(process.execPath, ['--check', path.join(dir, name)], { stdio: 'inherit' });
}
console.log('E2E syntax verified for ' + names.length + ' suites.');
