import test from 'node:test';
import assert from 'node:assert/strict';
import { actionsFor } from '../js/core/file-actions.js';
import { getTool } from '../js/registry.js';

const suggest = (...names) => actionsFor(names.map(name => ({ name })));

test('suggestions accept the entire batch or none of it', () => {
  assert.deepEqual(suggest('a.PDF', 'b.hwpx', 'c.jpg'), ['merge']);
  assert.deepEqual(suggest('a.PDF', 'b.png'), ['merge', 'organize']);
  assert.deepEqual(suggest('a.PDF', 'b.pdf'), ['merge', 'organize', 'compress']);
  assert.deepEqual(suggest('a.hwpx', 'b.HWP'), ['hwp-batch', 'merge']);
  assert.deepEqual(suggest('a.docx', 'b.HWP'), []);
  assert.deepEqual(suggest('a.pptx', 'b.pdf'), []);
  assert.deepEqual(suggest(), []);
  assert.deepEqual(suggest('a.txt'), ['doc-to-pdf']);
});

test('results lead to existing tools, including Hangul and extensionless images', () => {
  assert.ok(suggest('a.hwpx').includes('hwp-copies'));
  assert.ok(suggest('a.pdf').includes('pdf-to-hwpx'));
  assert.ok(actionsFor([{ name: 'paste', type: 'image/png' }]).includes('image-to-hwpx'));
  assert.ok(!suggest('a.svg', 'b.svg').includes('svg-edit'));
  for (const name of ['a.PDF', 'a.hwpx', 'a.svg', 'a.md']) {
    for (const id of suggest(name)) assert.ok(getTool(id), id);
  }
});
