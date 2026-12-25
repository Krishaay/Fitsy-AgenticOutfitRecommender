import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOutfitItems, findWardrobeGap, isMissingRequiredPiece } from "../services/agentTools.js";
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

// ─── Cold-weather shoes and wardrobe gaps ─────────────────────────────────────

const piece = (role, min, max) => ({ role, garment_type: role, wearability: { temperature_range: [min, max] } });

test("evaluate_outfit: shoes are never rejected for temperature", () => {
  for (const [temp, shoes] of [[-10, piece("shoes", 18, 35)], [40, piece("shoes", -10, 10)]]) {
    const res = evaluateOutfitItems([piece("top", -20, 45), piece("bottom", -20, 45), shoes], temp);
    assert.equal(res.pass, true, res.reason);
  }
});

test("findWardrobeGap: asks for a jacket when that is all that is missing", () => {
  const items = [piece("top", 10, 25), piece("bottom", 10, 25), piece("shoes", 10, 30)];
  assert.match(findWardrobeGap(items, 5), /jacket or coat/);
  assert.equal(findWardrobeGap([...items, piece("outerwear", 0, 15)], 5), null);
});

test("findWardrobeGap: names the missing pieces", () => {
  const gap = findWardrobeGap([piece("top", 15, 35)], 30);
  assert.match(gap, /a bottom suitable for 30°C, and shoes/);
});

// ─── Duplicate roles ──────────────────────────────────────────────────────────

const top = (layer) => ({ role: "top", layering: { layer_position: layer } });
const base = [{ role: "bottom" }, { role: "shoes" }];

test("evaluate_outfit: rejects a second bottom, pair of shoes or one-piece", () => {
  assert.match(evaluateOutfitItems([top("inner"), ...base, { role: "bottom" }]).reason, /more than one bottom/);
  assert.match(evaluateOutfitItems([top("inner"), ...base, { role: "shoes" }]).reason, /more than one pair of shoes/);
  assert.match(evaluateOutfitItems([{ role: "one-piece" }, { role: "one-piece" }, { role: "shoes" }]).reason, /more than one one-piece/);
});

test("evaluate_outfit: allows an inner top under a mid top", () => {
  const res = evaluateOutfitItems([top("mid"), top("inner"), ...base]);
  assert.equal(res.pass, true, res.reason);
});

test("evaluate_outfit: rejects any other extra top", () => {
  for (const tops of [[top("inner"), top("inner")], [top("mid"), top("mid")], [top("inner"), top()], [top("inner"), top("mid"), top("mid")]]) {
    assert.equal(evaluateOutfitItems([...tops, ...base]).pass, false);
  }
});

test("isMissingRequiredPiece: only a missing top, bottom or shoes counts", () => {
  const owned = (...roles) => roles.map((role) => ({ role }));
  assert.equal(isMissingRequiredPiece(owned("top", "bottom", "shoes")), false);
  assert.equal(isMissingRequiredPiece(owned("one-piece", "shoes")), false);
  assert.equal(isMissingRequiredPiece(owned("top", "shoes", "outerwear")), true);
});

test("buildWardrobeFilter lets shoes through at any temperature", () => {
  const query = buildWardrobeFilter({ userId: "me", roles: ["shoes"], targetTemperature: -10 });
  assert.ok(query.$or.some((clause) => clause.role?.$in?.includes("shoes") && Object.keys(clause).length === 1));
});

test("evaluate_outfit: accessories are never rejected for temperature", () => {
  const items = [piece("top", -20, 45), piece("bottom", -20, 45), piece("shoes", 0, 20), piece("accessory", -10, 5)];
  const res = evaluateOutfitItems(items, 35);
  assert.equal(res.pass, true, res.reason);
});
