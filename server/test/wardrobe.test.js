import test from "node:test";
import assert from "node:assert/strict";
import WardrobeItem from "../models/WardrobeItem.js";
import { updateItem } from "../controllers/wardrobeController.js";

// No database: record the query the controller makes
let call;
WardrobeItem.findOneAndUpdate = async (filter, update) => {
  call = { filter, update };
  return { _id: filter._id };
};

async function patch(temperatureRange) {
  call = undefined;
  const res = { code: 200, status(c) { this.code = c; return this; }, json(body) { this.body = body; return this; } };
  await updateItem({ params: { id: "item" }, user: { _id: "me" }, body: { temperatureRange } }, res);
  return res;
}

test("updateItem saves the range and seasons on the user's own item", async () => {
  const res = await patch([-2, 14]);
  assert.equal(res.code, 200);
  assert.equal(call.filter.user, "me");
  assert.deepEqual(call.update["wearability.temperature_range"], [-2, 14]);
  assert.deepEqual(call.update["wearability.seasons"], ["winter", "autumn"]);
});

test("updateItem rejects bad ranges without touching the database", async () => {
  for (const range of [undefined, [10], [20, 10], ["1", "2"], [0, 100], [null, 5]]) {
    const res = await patch(range);
    assert.equal(res.code, 400, JSON.stringify(range));
    assert.equal(call, undefined);
  }
});
