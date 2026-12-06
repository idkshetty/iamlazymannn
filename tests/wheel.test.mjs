import test from "node:test";
import assert from "node:assert/strict";
import {
  PARTICIPANTS,
  computeTargetRotation,
  findParticipantIndex,
  getRecipientIndexForGiver,
  getRestRotationForIndex,
  toFirebaseGiverKey,
  toFirebaseIpKey,
} from "../lib/wheel-data.ts";

const EXPECTED_NAMES = [
  "Joshmith",
  "Rania",
  "Mridhvika",
  "Sona",
  "Shamanth",
  "Pradyumna",
  "Preetham",
  "Vishnu",
  "Aarav",
  "Aanya",
  "Anya",
  "Rachael",
  "Sachelle",
  "Shrinidhi",
  "Nidhi",
  "Shambavi",
];

test("PARTICIPANTS contains the exact 16 names in clockwise order", () => {
  assert.deepEqual(
    PARTICIPANTS.map((p) => p.name),
    EXPECTED_NAMES,
  );
  assert.equal(PARTICIPANTS.length, 16);
});

test("decoded assignment is a valid 16-element single-cycle derangement", () => {
  const recipients = PARTICIPANTS.map((_, i) => getRecipientIndexForGiver(i));

  assert.equal(new Set(recipients).size, 16);
  for (let i = 0; i < 16; i++) {
    const r = recipients[i];
    assert.ok(Number.isInteger(r) && r >= 0 && r < 16);
    assert.notEqual(r, i, `Self-assignment at index ${i}`);
    assert.notEqual(recipients[r], i, `2-cycle between ${i} and ${r}`);
  }

  const visited = new Set();
  let cur = 0;
  for (let step = 0; step < 16; step++) {
    assert.ok(!visited.has(cur), "Cycle ended early");
    visited.add(cur);
    cur = recipients[cur];
  }
  assert.equal(cur, 0);
  assert.equal(visited.size, 16);
});

test("findParticipantIndex and Firebase key sanitizers handle all edge cases", () => {
  assert.equal(findParticipantIndex("vishnu"), 7);
  assert.equal(findParticipantIndex("  VISHNU  "), 7);
  assert.equal(findParticipantIndex("Aanya"), 9);
  assert.equal(findParticipantIndex("Anya"), 10);
  assert.equal(findParticipantIndex("Shrinidhi"), 13);
  assert.equal(findParticipantIndex("Nidhi"), 14);
  assert.equal(findParticipantIndex(""), -1);
  assert.equal(findParticipantIndex("Santa Claus"), -1);

  assert.equal(toFirebaseGiverKey("  Vishnu "), "vishnu");
  assert.equal(toFirebaseIpKey("203.0.113.42"), "203_0_113_42");
  assert.equal(toFirebaseIpKey("2001:db8::1"), "2001_db8__1");
});

test("computeTargetRotation and getRestRotationForIndex land every slice squarely under 12 o'clock", () => {
  const TWO_PI = Math.PI * 2;
  const sliceAngle = TWO_PI / PARTICIPANTS.length;

  function sliceAtPointer(rotation) {
    const rel = ((-rotation % TWO_PI) + TWO_PI) % TWO_PI;
    return Math.floor(rel / sliceAngle) % PARTICIPANTS.length;
  }

  for (let target = 0; target < PARTICIPANTS.length; target++) {
    assert.equal(sliceAtPointer(getRestRotationForIndex(target)), target);
    for (const current of [0, 0.7, 3.9, 14.2]) {
      for (const jitter of [-0.3, 0, 0.3]) {
        const finalRot = computeTargetRotation(current, target, 6, jitter);
        assert.ok(finalRot > current + 5 * TWO_PI);
        assert.equal(
          sliceAtPointer(finalRot),
          target,
          `Failed for target=${target}, current=${current}, jitter=${jitter}`,
        );
      }
    }
  }
});
