import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import test from 'node:test';

test('the export hook preserves a revoked workbook and streams it in confirmed chunks', async () => {
  const OriginalURL = globalThis.URL;
  let normalClicks = 0;
  class Anchor {
    constructor(href, download) { this.href = href; this.download = download; }
    hasAttribute(name) { return name === 'download' && this.download !== null; }
    click() { normalClicks++; }
  }
  const messages = [];
  const channel = { postMessage: value => messages.push(JSON.parse(value)) };
  const browser = { BpaSaveFile: channel, open: () => 'window' };
  browser.top = browser;
  globalThis.window = browser;
  globalThis.document = { addEventListener() {} };
  globalThis.HTMLAnchorElement = Anchor;
  globalThis.URL = class extends OriginalURL {};
  try {
    await import('../app/src/main/assets/erp-blob-download.js');
    new Anchor('/api/files?key=report', 'گردش.xlsx').click();
    assert.equal(normalClicks, 1);
    const input = Buffer.alloc(105321, 101);
    const blob = new Blob([input], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const anchor = new Anchor(url, 'گردش.xlsx');
    anchor.click();
    URL.revokeObjectURL(url);
    assert.equal(messages[0].name, 'گردش.xlsx');
    assert.equal(messages[0].size, input.length);
    await channel.onmessage({ data: 'ready' });
    await channel.onmessage({ data: 'next' });
    await channel.onmessage({ data: 'next' });
    await channel.onmessage({ data: 'next' });
    assert.equal(messages.at(-1).op, 'finish');
    const chunks = messages.filter(record => record.op === 'chunk').map(record => Buffer.from(record.bytes, 'base64'));
    assert.equal(chunks.length, 3);
    assert.ok(chunks.every(chunk => chunk.length <= 48 * 1024));
    assert.deepEqual(Buffer.concat(chunks), input);
    await channel.onmessage({ data: 'done' });
    assert.equal(browser.open('', '_blank'), null);
  } finally {
    globalThis.URL = OriginalURL;
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.HTMLAnchorElement;
  }
});
