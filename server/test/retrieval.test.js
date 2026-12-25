import test from "node:test";
import assert from "node:assert/strict";
import WardrobeItem from "../models/WardrobeItem.js";
import OutfitHistory from "../models/OutfitHistory.js";
import { searchWardrobe } from "../services/retrievalService.js";

// No database: stub the queries and record what was asked for
const anchorId = "a".repeat(24);
const piece = (id, lab) => ({ _id: id, role: "bottom", visual: { dominant_color: { lab } } });
const items = [piece("clash", [50, 45, 0]), piece("match", [52, 2, 0])];
let findQuery, anchorQuery;

WardrobeItem.find = (query) => { findQuery = query; return { lean: async () => items }; };
WardrobeItem.findOne = (query) => { anchorQuery = query; return { lean: async () => piece(anchorId, [50, 0, 0]) }; };
OutfitHistory.find = () => ({ select: () => ({ lean: async () => [] }) });

test("an anchor item ranks matching colors first", async () => {
  const result = await searchWardrobe({ userId: "me", anchorItemId: anchorId });
  assert.deepEqual(result.map((r) => r.id), ["match", "clash"]);
});

test("the anchor is looked up among the user's own items and excluded", async () => {
  await searchWardrobe({ userId: "me", anchorItemId: anchorId });
  assert.deepEqual(anchorQuery, { _id: anchorId, user: "me" });
  assert.deepEqual(findQuery._id, { $nin: [anchorId] });
});

test("an invalid anchor ID is ignored", async () => {
  anchorQuery = undefined;
  const result = await searchWardrobe({ userId: "me", anchorItemId: "not-an-id" });
  assert.equal(anchorQuery, undefined);
  assert.equal(findQuery._id, undefined);
  assert.equal(result.length, 2);
});

test("items hidden by temperature are reported even when others match", async () => {
  const poncho = { _id: "poncho", role: "outerwear", garment_type: "poncho", wearability: { temperature_range: [10, 20] } };
  WardrobeItem.find = (query) => ({ lean: async () => (query.$or ? items : [poncho]) });
  const result = await searchWardrobe({ userId: "me", targetTemperature: 5 });
  assert.equal(result.length, 2);
  assert.deepEqual(result.excluded_by_temperature.map((i) => i.garment_type), ["poncho"]);
});
