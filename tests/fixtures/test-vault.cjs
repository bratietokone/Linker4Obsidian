'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const trackedUrl = 'https://example.com/article?id=42&utm_source=fixture&fbclid=demo#section';
const cleanerNote = [
  '# Link Cleaner — test cases',
  '',
  'Normal tracking: ' + trackedUrl,
  '[Keep this title](https://example.com/article?utm_medium=fixture&id=42)',
  'https://youtu.be/dQw4w9WgXcQ?t=30&si=demo',
  'https://example.org/article?ref=demo&id=2&keep_me=yes',
  'https://sub.example.net/article?utm_source=fixture',
  'https://example.com/download?utm_source=fixture&X-Amz-Signature=demo',
  'https://example.com/search?q=a%20b&fbclid=demo&q=a+b&empty=',
  'https://example.com/?utm_source=fixture&bad=%ZZ',
  'https://example.com/#?utm_source=fixture',
  '',
  'Inline code: `https://example.com/?utm_source=protected`',
  '~~~text',
  'https://example.com/?utm_source=protected',
  '~~~',
  '%% https://example.com/?utm_source=protected %%',
  '',
  'Links change only on explicit manual cleaning; opening or pasting must not clean them automatically.',
  ''
].join('\n');

const mediaNames = ['sample.png', 'sample.webp', 'sample.pdf', 'sample.wav', 'sample.webm'];
const attachmentNote = [
  '# Attachments and Wiki-links', '',
  '[[Target note]]', '[[Target note#Section|Named section]]',
  ...[...mediaNames, 'sample.svg', 'sample.txt'].map(name => '[[Assets/' + name + ']]'),
  '![[Assets/sample.png|96]]', '[[Missing attachment.png]]',
  '[Markdown link](Assets/sample.pdf)', '~~~md', '[[Assets/sample.png]]', '~~~', ''
].join('\n');

function fixtureFiles(external) {
  const file = name => path.join(external, name);
  const md = (label, name) => '[' + label + '](<' + pathToFileURL(file(name)).href + '>)';
  const wiki = (label, name) => '[[external:' + encodeURI(file(name)).replace(/#/g, '%23').replace(/\|/g, '%7C') + '|' + label + ']]';
  const files = {
    'Linker-Test/Examples/00 Start.md': [
      '# Linker test vault', '',
      'Synthetic content only. Use this vault for repeatable manual checks.',
      'Start with [[01 Attachments]], [[02 Web titles]], [[03 External links]], [[04 Link Cleaner]], [[05 Protected text]] and [[06 Imported note template]].',
      '', 'For expected results, see tests/manual-vault/README.md in the repository.',
      'The workspace runner uses this vault with an independent Obsidian profile and test fixtures.',
      'The reset command backs up Examples and External before reseeding them.', ''
    ].join('\n'),
    'Linker-Test/Examples/01 Attachments.md': attachmentNote,
    'Linker-Test/Examples/02 Web titles.md': [
      '# Web page titles', '', 'https://example.com/', 'https://www.iana.org/domains/reserved',
      '[User-defined title](https://example.com/)', 'https://example.invalid/',
      'https://youtu.be/dQw4w9WgXcQ', '', 'Title retrieval requires explicit enabled options and network access.',
      'The invalid domain must remain unchanged on failure.', ''
    ].join('\n'),
    'Linker-Test/Examples/03 External links.md': [
      '# External file and folder links', '', md('Sample file (Markdown)', 'Sample file.txt'),
      wiki('Unicode filename (Wiki)', 'Пример 文件.txt'), md('Folder', 'Test folder'),
      md('Reveal-only fixture', 'Reveal-only.txt'), md('Missing file', 'Does not exist.txt'),
      '', 'For the native picker, choose files only inside External next to this vault.', ''
    ].join('\n'),
    'Linker-Test/Examples/04 Link Cleaner.md': cleanerNote,
    'Linker-Test/Examples/05 Protected text.md': [
      '---', 'url: "https://example.com/?utm_source=protected"', 'image: "[[Assets/sample.png]]"', '---',
      '# Protected text', '', '`[[Assets/sample.png]]`', '~~~markdown', '[[Assets/sample.png]]',
      'https://example.com/?utm_source=protected', '~~~', '', '%% [[Assets/sample.png]] %%', ''
    ].join('\n'),
    'Linker-Test/Examples/06 Imported note template.md': [
      '# New note conversion', '', 'Copy the following body into a NEW Markdown file using the VM file manager when testing imports.',
      '', '~~~markdown', '[[Assets/sample.png]]', 'https://youtu.be/dQw4w9WgXcQ', '~~~', ''
    ].join('\n'),
    'Linker-Test/Examples/Target note.md': '# Target note\n\n## Section\n\nThis is the test target.\n',
    'Linker-Test/Examples/Assets/sample.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64"><rect width="96" height="64" fill="#36485a"/><circle cx="48" cy="32" r="20" fill="#efad67"/></svg>\n',
    'Linker-Test/Examples/Assets/sample.txt': 'Synthetic unknown-extension attachment.\n',
    'External/Sample file.txt': 'Harmless external file for Linker.\n',
    'External/Пример 文件.txt': 'Synthetic Unicode filename fixture.\n',
    'External/Test folder/Inside.txt': 'Harmless file inside the external folder.\n',
    'External/Reveal-only.txt': 'Harmless non-executable text with the executable permission bit for reveal tests.\n'
  };
  for (const name of mediaNames) {
    files['Linker-Test/Examples/Assets/' + name] = fs.readFileSync(path.join(__dirname, 'vault-assets', name));
  }
  return files;
}

module.exports = { trackedUrl, cleanerNote, attachmentNote, mediaNames, fixtureFiles };
