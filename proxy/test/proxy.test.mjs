import test from 'node:test';
import assert from 'node:assert/strict';
import { isTriggerAllowed, rateLimited } from '../src/index.js';

test('trigger allowlist permits the order lifecycle', () => {
  assert.ok(isTriggerAllowed('POST', 'auth/challenge'));
  assert.ok(isTriggerAllowed('POST', 'deposit/craft'));
  assert.ok(isTriggerAllowed('POST', 'orders/price'));
  assert.ok(isTriggerAllowed('PATCH', 'orders/price/0f8c2d3a-1111-2222-3333-444455556666'));
  assert.ok(isTriggerAllowed('GET', 'orders/history'));
});
test('trigger allowlist rejects everything else', () => {
  assert.ok(!isTriggerAllowed('GET', 'auth/challenge'));
  assert.ok(!isTriggerAllowed('POST', 'auth/logout-all'));
  assert.ok(!isTriggerAllowed('POST', 'orders/dca'));
  assert.ok(!isTriggerAllowed('PATCH', 'orders/price/../../x'));
  assert.ok(!isTriggerAllowed('DELETE', 'orders/price'));
});
test('rate limiter trips after the limit', () => {
  const t = 1_000_000;
  let last;
  for (let i = 0; i < 5; i++) last = rateLimited('1.1.1.1', t + i, 3);
  assert.equal(last, true);
  assert.equal(rateLimited('2.2.2.2', t, 3), false);
});
