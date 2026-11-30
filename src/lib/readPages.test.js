import test from 'node:test';
import assert from 'node:assert/strict';
import { readPages } from './readPages.js';

test('reads a long history completely, in order, with at most four concurrent requests', async () => {
  const source = Array.from({ length: 257 }, (_, id) => ({ id }));
  let active = 0, peak = 0;
  const rows = await readPages(async (limit, offset) => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, offset % 3));
    active--;
    return source.slice(offset, offset + limit);
  }, { pageSize: 10 });
  assert.deepEqual(rows, source);
  assert.equal(peak, 4);
});
test('small histories need only one request, including an empty history', async () => {
  for (const source of [[], [{ id: 1 }]]) {
    let calls = 0;
    const rows = await readPages(async () => { calls++; return source; });
    assert.deepEqual(rows, source);
    assert.equal(calls, 1);
  }
});
test('a failed page rejects rather than returning a silently truncated history', async () => {
  await assert.rejects(readPages(async (limit, offset) => {
    if (offset === 20) throw new Error('Network failure');
    return Array.from({ length: limit }, (_, i) => offset + i);
  }, { pageSize: 10 }), /Network failure/);
});
