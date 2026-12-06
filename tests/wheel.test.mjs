import test from "node:test";
import assert from "node:assert/strict";
import {
  PARTICIPANTS,
  computeTargetRotation,
  findParticipantIndex,
  getRestRotationForIndex,
  pickNextRecipientIndex,
  toFirebaseGiverKey,
  toFirebaseIpKey,
} from "../lib/wheel-data.ts";
import {
  decryptVaultState,
  encryptVaultState,
  isEncryptedVault,
} from "../lib/vault-crypto.ts";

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

test("pickNextRecipientIndex completes 200 randomized 16-person simulations with zero duplicates or deadlocks", () => {
  for (let run = 0; run < 200; run++) {
    const order = Array.from({ length: 16 }, (_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }

    const spunGivers = new Set();
    const takenRecipients = new Set();

    for (const giver of order) {
      const recipient = pickNextRecipientIndex(giver, spunGivers, takenRecipients);
      assert.ok(recipient >= 0 && recipient < 16);
      assert.notEqual(recipient, giver, `Self-assignment at run=${run}, giver=${giver}`);
      assert.ok(!takenRecipients.has(recipient), `Duplicate recipient at run=${run}`);
      spunGivers.add(giver);
      takenRecipients.add(recipient);
    }

    assert.equal(spunGivers.size, 16);
    assert.equal(takenRecipients.size, 16);
  }
});

test("pickNextRecipientIndex avoids 16th-person self-draw deadlock when 2 givers remain", () => {
  const spun = new Set(Array.from({ length: 14 }, (_, i) => i));
  const taken = new Set(Array.from({ length: 14 }, (_, i) => i + 1));
  for (let i = 0; i < 20; i++) {
    assert.equal(pickNextRecipientIndex(14, spun, taken), 15);
  }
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

test("AES-GCM vault encrypts all names/IPs, uses fresh IVs, roundtrips, and rejects tampering", async () => {
  const sample = {
    spinsByGiver: {
      vishnu: {
        giver: "Vishnu",
        recipient: "Rachael",
        recipientIndex: 11,
        ip: "203.0.113.42",
        spunAt: 1796544766636,
      },
    },
    lockedIps: {
      "203_0_113_42": {
        giver: "Vishnu",
        recipient: "Rachael",
        recipientIndex: 11,
        ip: "203.0.113.42",
        spunAt: 1796544766636,
      },
    },
  };

  const v1 = await encryptVaultState(sample, 1);
  const v2 = await encryptVaultState(sample, 1);

  assert.ok(isEncryptedVault(v1));
  assert.equal(v1.rev, 1);
  assert.notEqual(v1.iv, v2.iv);
  assert.notEqual(v1.ct, v2.ct);

  const rawText = JSON.stringify(v1);
  for (const leak of ["Vishnu", "Rachael", "203.0.113.42", "203_0_113_42", "vishnu"]) {
    assert.ok(!rawText.includes(leak), `Ciphertext leaked plaintext: ${leak}`);
  }

  const decrypted = await decryptVaultState(v1);
  assert.deepEqual(decrypted, sample);

  const empty = await decryptVaultState(null);
  assert.deepEqual(empty, { spinsByGiver: {}, lockedIps: {} });

  const tampered = {
    ...v1,
    ct: v1.ct.slice(0, -2) + (v1.ct.endsWith("AA") ? "BB" : "AA"),
  };
  await assert.rejects(() => decryptVaultState(tampered));
});
