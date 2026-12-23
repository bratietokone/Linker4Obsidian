import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { load, loadBuffer, stringStream } from 'cheerio';

// Exercise the parser and selector APIs used by the desktop harness without
// launching Obsidian, opening a vault, making requests or touching clipboard.
const html = '<ul><li class="x" data-id="1">one &amp; two</li><li>three</li></ul>';
const check = $ => {
  assert.equal($('ul > li.x').text(), 'one & two');
  assert.equal($('li:first-child').attr('data-id'), '1');
  assert.equal($('li:not(.x)').text(), 'three');
  assert.equal($('li').last().prev().attr('data-id'), '1');
  assert.match($('ul').html(), /one &amp; two/);
};

check(load(html));
check(loadBuffer(Buffer.from(html)));
check(load(html, { xml: true }));
check(createRequire(import.meta.url)('cheerio').load(html));

const streamed = await new Promise((resolve, reject) => {
  const stream = stringStream({}, (error, $) => error ? reject(error) : resolve($));
  stream.on('error', reject);
  stream.write(html.slice(0, 25));
  stream.end(html.slice(25));
});
check(streamed);

// Verify the harness and WebdriverIO can load, but do not create a session.
const { evalInObsidian, createTransportFromOptions } = await import('obsidian-integration-testing');
assert.equal(typeof evalInObsidian, 'function');
assert.equal(typeof createTransportFromOptions, 'function');
assert.equal(typeof (await import('webdriverio')).remote, 'function');
console.log('E2E dependency smoke passed (Cheerio, WebdriverIO and Obsidian harness).');
