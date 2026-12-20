'use strict';

const url = 'https://example.com/a?id=42&utm_source=fixture#section';
const cleanUrl = 'https://example.com/a?id=42#section';
const signed = url.replace('#section', '&token=fixture#section');
const originalLines = [
  '[Keep this title](<' + url + '> "description")',
  signed,
  '`' + url + '`'
];
module.exports = {
  permanentSmokeOriginal: originalLines.join('\n'),
  permanentSmokeExpected: [
    originalLines[0].replace(url, cleanUrl), ...originalLines.slice(1)
  ].join('\n')
};
