import { test } from "node:test";
import assert from "node:assert/strict";
import { cents, splitEqual, transfers } from "../server/money.js";
test("decimal amounts are exact and reject invalid representations", () => {
  assert.equal(cents("0.29"), 29);
  assert.equal(cents("12.3"), 1230);
  assert.equal(cents("9999999.99"), 999999999);
  for (const s of ["-1", "NaN", "1.001", "1e2", "", "Infinity"])
    assert.throws(() => cents(s));
});
test("equal splits preserve all cents even when amount is smaller than participant count", () => {
  assert.deepEqual(
    splitEqual(1000, [1, 2, 3]).map((s) => s.amount),
    [334, 333, 333],
  );
  assert.deepEqual(
    splitEqual(1, [1, 2, 3]).map((s) => s.amount),
    [1, 0, 0],
  );
  for (let total = 1; total < 1000; total++)
    assert.equal(
      splitEqual(total, [1, 2, 3, 4, 5, 6]).reduce((n, s) => n + s.amount, 0),
      total,
    );
});
test("suggested repayments settle every balance without creating money", () => {
  const b = [
    { id: 1, balance: -433 },
    { id: 2, balance: 301 },
    { id: 3, balance: -1 },
    { id: 4, balance: 133 },
  ];
  for (const t of transfers(b)) {
    assert.ok(t.amount > 0);
    b.find((x) => x.id === t.from_id).balance += t.amount;
    b.find((x) => x.id === t.to_id).balance -= t.amount;
  }
  assert.ok(b.every((x) => x.balance === 0));
});
