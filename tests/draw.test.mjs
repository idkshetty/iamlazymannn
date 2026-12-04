import test from 'node:test';
import assert from 'node:assert/strict';
import { drawNames, validateExchange } from '../lib/draw.ts';
import { newToken, hashToken, isToken, encryptInvite, decryptInvite } from '../lib/secrets.ts';

test('draws preserve the entire roster and never assign anyone to themselves', () => {
  for (let size = 3; size <= 100; size++) {
    for (let trial = 0; trial < 30; trial++) {
      const draw = drawNames(size);
      assert.equal(new Set(draw).size, size);
      assert.ok(draw.every((recipient, giver) => Number.isInteger(recipient) && recipient >= 0 && recipient < size && recipient !== giver));
    }
  }
  for (const invalid of [0, 1, 2, 101, 3.5, NaN]) assert.throws(() => drawNames(invalid));
});
test('input validation rejects ambiguous names and impossible dates', () => {
  const input = { title: ' Class C ', budget: '₹500', exchangeDate: '2026-12-25', note: '', names: ['Alice', 'Bob', 'Charlie'] };
  assert.equal(validateExchange(input).title, 'Class C');
  for (const patch of [ { names: ['Alice', ' ALICE ', 'Bob'] }, { names: ['Alice', 'Bob'] }, { names: ['Alice', '', 'Bob'] }, { exchangeDate: '2026-02-30' }, { title: '' }, { budget: 'x'.repeat(61) }, { names: Array(101).fill('x') } ]) assert.throws(() => validateExchange({ ...input, ...patch }));
});
test('invite tokens are unique, hashed, and encrypted for the organizer only', async () => {
  const admin = newToken(), otherAdmin = newToken(), invite = newToken();
  assert.ok(isToken(invite)); assert.ok(!isToken('alice')); assert.notEqual(admin, invite);
  assert.notEqual(await hashToken(invite), invite);
  assert.equal(await hashToken(invite), await hashToken(invite));
  const encrypted = await encryptInvite(invite, admin);
  assert.ok(!encrypted.includes(invite));
  assert.equal(await decryptInvite(encrypted, admin), invite);
  await assert.rejects(() => decryptInvite(encrypted, otherAdmin));
  const altered = encrypted.slice(0, -3) + (encrypted.slice(-3, -2) === 'A' ? 'B' : 'A') + encrypted.slice(-2);
  await assert.rejects(() => decryptInvite(altered, admin));
});
