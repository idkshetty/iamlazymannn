import test, { before } from 'node:test';
import assert from 'node:assert/strict';
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:5173';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Integration tests may only create fixtures on localhost.');
async function call(action, fields = {}, headers = {}) {
  const response = await fetch(`${base}/api/exchange`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ action, ...fields }) });
  return { status: response.status, headers: response.headers, body: await response.json() };
}
let adminToken, roster;
const names = ['QA Alice', 'QA Bob', 'QA Charlie', 'QA Diana', 'QA Eli', 'QA Farah'];
before(async () => {
  const result = await call('create', { title: 'QA private draw', budget: '₹500', exchangeDate: '2026-12-25', note: 'Local test fixture', names });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.deepEqual(Object.keys(result.body), ['adminToken']);
  adminToken = result.body.adminToken;
  const host = await call('organizer', { token: adminToken });
  assert.equal(host.status, 200);
  roster = host.body.participants;
});
test('host sees invitations and progress without recipient mappings', () => {
  assert.equal(roster.length, names.length);
  assert.ok(roster.every(person => !person.revealed));
  for (const person of roster) assert.deepEqual(Object.keys(person).sort(), ['name', 'revealed', 'token']);
});
test('participant peek withholds recipient, roster, IDs, and other tokens', async () => {
  const result = await call('peek', { token: roster[0].token });
  assert.equal(result.status, 200);
  assert.deepEqual(Object.keys(result.body).sort(), ['event', 'name', 'revealed']);
  assert.equal(result.body.name, names[0]);
  assert.match(result.headers.get('cache-control'), /no-store/);
});
test('each invite reveals one recipient, every recipient is unique, and refresh never redraws', async () => {
  const recipients = [];
  for (const person of roster) {
    const result = await call('reveal', { token: person.token });
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.body).sort(), ['event', 'name', 'recipient']);
    assert.notEqual(result.body.recipient, person.name);
    recipients.push(result.body.recipient);
    const repeats = await Promise.all(Array.from({ length: 3 }, () => call('reveal', { token: person.token })));
    assert.ok(repeats.every(repeat => repeat.status === 200 && repeat.body.recipient === result.body.recipient));
  }
  assert.deepEqual(recipients.sort(), [...names].sort());
  const host = await call('organizer', { token: adminToken });
  assert.ok(host.body.participants.every(person => person.revealed));
});
test('participant tokens cannot access organizer data; organizer token cannot reveal', async () => {
  assert.equal((await call('organizer', { token: roster[0].token })).status, 404);
  assert.equal((await call('reveal', { token: adminToken })).status, 404);
  assert.equal((await call('reveal', { token: 'A'.repeat(43) })).status, 404);
  assert.equal((await call('reveal', { name: names[0] })).status, 401);
  assert.equal((await call('reveal', { token: "' OR 1=1 --" })).status, 401);
});
test('request fields cannot select or override another participant', async () => {
  const normal = await call('reveal', { token: roster[0].token });
  const manipulated = await call('reveal', { token: roster[0].token, name: roster[1].name, recipientId: roster[1].token, actionOverride: 'organizer' });
  assert.deepEqual(manipulated.body, normal.body);
});
test('malformed requests and foreign-origin requests fail safely', async () => {
  assert.equal((await call('reveal', { token: roster[0].token }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('reveal', {}, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await call('create', { title: 'x'.repeat(25000) })).status, 413);
  const malformed = await fetch(`${base}/api/exchange`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken' });
  assert.equal(malformed.status, 400);
  const invalid = await call('create', { title: 'Invalid', budget: '₹500', exchangeDate: '2026-12-25', note: '', names: ['Alice', 'Alice', 'Bob'] });
  assert.equal(invalid.status, 400);
});
