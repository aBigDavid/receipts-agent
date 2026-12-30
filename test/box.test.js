'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { archiveToBox } = require('../lib/box');

test('box archive uploads ledger json to root', async () => {
  let seen;
  const fake = async (url, opts) => {
    seen = { url, hasFile: opts.body.has('file'), attrs: opts.body.get('attributes') };
    return { ok: true, status: 201, json: async () => ({ entries: [{ id: '111', file_version: { id: 'v1' } }] }) };
  };
  const out = await archiveToBox('http://gw/box/x/', { receipts: [] }, fake);
  assert.equal(out.archived, true);
  assert.equal(out.fileId, '111');
  assert.match(seen.url, /\/upload\/files\/content$/);
  assert.equal(seen.hasFile, true);
  assert.match(seen.attrs, /receipts-ledger\.json/);
});

test('box archive posts new version on name conflict', async () => {
  const urls = [];
  const fake = async (url) => {
    urls.push(url);
    if (urls.length === 1) return { ok: false, status: 409, json: async () => ({ context_info: { conflicts: { id: '222' } } }) };
    return { ok: true, status: 201, json: async () => ({ entries: [{ id: '222', file_version: { id: 'v2' } }] }) };
  };
  const out = await archiveToBox('http://gw/box/x', { receipts: [1] }, fake);
  assert.equal(out.archived, true);
  assert.equal(out.updated, true);
  assert.match(urls[1], /\/upload\/files\/222\/content$/);
});

test('box archive without gateway is a labeled no-op', async () => {
  const out = await archiveToBox('', {}, async () => { throw new Error('should not call'); });
  assert.equal(out.archived, false);
});
