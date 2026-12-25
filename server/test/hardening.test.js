import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOutfitItems } from "../services/agentTools.js";
import { buildWardrobeFilter, deltaE } from "../services/retrievalService.js";

// ─── evaluateOutfitItems ──────────────────────────────────────────────────────

test("evaluate_outfit: cold with qualifying outerwear passes", () => {
  const items = [
    { role: "outerwear", garment_type: "leather_jacket", wearability: { temperature_range: [5, 18] }, layering: { layer_position: "outer" } },
    { role: "top", garment_type: "sweatshirt", wearability: { temperature_range: [10, 20] }, layering: { layer_position: "mid" } },
    { role: "bottom", garment_type: "jeans", wearability: { temperature_range: [10, 25] } },
    { role: "shoes", garment_type: "sneakers", wearability: { temperature_range: [10, 30] } },
  ];
  const res = evaluateOutfitItems(items, 5);
  assert.equal(res.pass, true, `Expected pass to be true, got: ${res.reason}`);
});

test("evaluate_outfit: cold without outerwear fails", () => {
  const items = [
    { role: "top", garment_type: "sweatshirt", wearability: { temperature_range: [10, 20] }, layering: { layer_position: "inner" } },
    { role: "bottom", garment_type: "jeans", wearability: { temperature_range: [10, 25] } },
    { role: "shoes", garment_type: "sneakers", wearability: { temperature_range: [10, 30] } },
  ];
  const res = evaluateOutfitItems(items, 5);
  assert.equal(res.pass, false, "Expected pass to be false without outerwear in cold");
  assert.match(res.reason, /lacks qualifying outerwear|Temperature mismatch/);
});

test("evaluate_outfit: outerwear that doesn't cover the temperature fails", () => {
  const items = [
    { role: "outerwear", garment_type: "light_jacket", wearability: { temperature_range: [12, 22] }, layering: { layer_position: "outer" } },
    { role: "top", garment_type: "sweatshirt", wearability: { temperature_range: [10, 20] }, layering: { layer_position: "mid" } },
    { role: "bottom", garment_type: "jeans", wearability: { temperature_range: [10, 25] } },
    { role: "shoes", garment_type: "sneakers", wearability: { temperature_range: [10, 30] } },
  ];
  const res = evaluateOutfitItems(items, 5);
  assert.equal(res.pass, false, "Expected pass to be false when outerwear does not cover temperature");
  assert.match(res.reason, /Outerwear light_jacket does not strictly cover temperature/);
});

test("evaluate_outfit: hot with an item whose range tops out below the target fails", () => {
  const items = [
    { role: "top", garment_type: "t_shirt", wearability: { temperature_range: [20, 35] }, layering: { layer_position: "inner" } },
    { role: "bottom", garment_type: "jeans", wearability: { temperature_range: [10, 25] } },
    { role: "shoes", garment_type: "sneakers", wearability: { temperature_range: [10, 30] } },
  ];
  const res = evaluateOutfitItems(items, 30);
  assert.equal(res.pass, false, "Expected pass to be false when item tops out below target temperature");
  assert.match(res.reason, /exceeds max wearable temp 25°C/);
});

test("buildWardrobeFilter without a userId throws", () => {
  assert.throws(
    () => {
      buildWardrobeFilter({});
    },
    {
      name: "Error",
      message: "userId is required for buildWardrobeFilter",
    }
  );
});

test("ΔE sanity check: identical colors give 0 and contrasting colors give euclidean distance", () => {
  const zeroDistance = deltaE([50, 10, -20], [50, 10, -20]);
  assert.equal(zeroDistance, 0);

  const blackAndWhiteDistance = deltaE([0, 0, 0], [100, 0, 0]);
  assert.equal(blackAndWhiteDistance, 100);
});

// ─── temperature resolution (inline — tests the pure resolveTargetTemp logic) ─

// Inline copy of resolveTargetTemp so the tests don't depend on the HTTP layer
function resolveTargetTemp(temperature, weather) {
  if (temperature !== undefined && temperature !== null && temperature !== "") {
    const parsed = parseFloat(temperature);
    if (!isFinite(parsed)) return { error: "temperature must be a finite number." };
    if (parsed < -30 || parsed > 50) return { error: `temperature ${parsed}°C is out of range (-30 to 50).` };
    return { targetTemp: parsed };
  }
  if (!weather) return { targetTemp: 20 };
  const wLower = String(weather).toLowerCase();
  const embedded = parseFloat(weather);
  if (!isNaN(embedded) && isFinite(embedded)) return { targetTemp: embedded };
  if (wLower.includes("hot"))  return { targetTemp: 30 };
  if (wLower.includes("cold")) return { targetTemp: 5 };
  return { targetTemp: 20 };
}

test("resolveTargetTemp: explicit 38 stays 38", () => {
  const r = resolveTargetTemp(38, "Mild (20°C)");
  assert.equal(r.targetTemp, 38);
  assert.equal(r.error, undefined);
});

test("resolveTargetTemp: explicit -5 stays -5", () => {
  const r = resolveTargetTemp(-5, "Mild (20°C)");
  assert.equal(r.targetTemp, -5);
  assert.equal(r.error, undefined);
});

test("resolveTargetTemp: missing temperature with 'Hot (30°C)' gives 30", () => {
  const r = resolveTargetTemp(undefined, "Hot (30°C)");
  assert.equal(r.targetTemp, 30);
  assert.equal(r.error, undefined);
});

test("resolveTargetTemp: out-of-range 99 returns error (400-worthy)", () => {
  const r = resolveTargetTemp(99, "whatever");
  assert.ok(r.error, `Expected an error, got targetTemp=${r.targetTemp}`);
  assert.match(r.error, /out of range/);
});
