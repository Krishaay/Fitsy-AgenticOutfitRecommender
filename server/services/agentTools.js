import mongoose from "mongoose";
import WardrobeItem from "../models/WardrobeItem.js";
import { searchWardrobe } from "./retrievalService.js";
import { LAYERING_COLD_TOLERANCE_C, ANY_WEATHER_ROLES } from "../config/config.js";

/**
 * Validates if a string is a valid MongoDB ObjectId.
 */
function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

/**
 * Tool: search_wardrobe
 */
export async function toolSearchWardrobe(params, userId) {
  try {
    const candidates = await searchWardrobe({ ...params, userId });
    const result = { success: true, candidates };
    if (candidates.excluded_by_temperature && candidates.excluded_by_temperature.length > 0) {
      result.excluded_by_temperature = candidates.excluded_by_temperature;
    }
    return result;
  } catch (err) {
    console.error("[Tool Error: search_wardrobe]", err);
    return { error: `Failed to search wardrobe: ${err.message}` };
  }
}

/**
 * Tool: get_item_details
 */
export async function toolGetItemDetails(itemId, userId) {
  try {
    if (!isValidObjectId(itemId)) {
      return { error: `Invalid item_id format: ${itemId}` };
    }
    
    const item = await WardrobeItem.findOne({ _id: itemId, user: userId }).lean();
    if (!item) {
      return { error: `Item not found or does not belong to user` };
    }
    
    // Return relevant details
    return {
      success: true,
      item: {
        id: item._id.toString(),
        garment_type: item.garment_type,
        role: item.role,
        color_name: item.visual?.dominant_color?.name,
        formality: item.style?.formality,
        layer_position: item.layering?.layer_position,
        requires_inner_layer: item.layering?.requires_inner_layer,
        max_bulk_underneath: item.layering?.max_bulk_underneath,
        temperature_range: ANY_WEATHER_ROLES.includes(item.role) ? undefined : item.wearability?.temperature_range,
      }
    };
  } catch (err) {
    console.error("[Tool Error: get_item_details]", err);
    return { error: `Failed to get item details: ${err.message}` };
  }
}


/**
 * Core outfit evaluation logic: role coverage, layering, and weather fit.
 * Pure function suitable for direct testing and validation.
 */
export function evaluateOutfitItems(items, targetTemp = null) {
  const roles = items.map(i => i.role);
  
  // Role coverage checks
  const hasOnePiece = roles.includes("one-piece");
  const hasTop = roles.includes("top");
  const hasBottom = roles.includes("bottom");
  const hasShoes = roles.includes("shoes");

  if (hasOnePiece && (hasTop || hasBottom)) {
    return { pass: false, reason: "Outfit has a one-piece but also includes a separate top or bottom." };
  }
  
  if (!hasOnePiece && (!hasTop || !hasBottom)) {
    return { pass: false, reason: "Outfit must have both a top and a bottom, or a one-piece." };
  }

  if (!hasShoes) {
    return { pass: false, reason: "Outfit must include shoes." };
  }

  // One of each core piece (outerwear and accessories may repeat)
  const count = (role) => roles.filter((r) => r === role).length;
  if (count("bottom") > 1) return { pass: false, reason: "Outfit has more than one bottom." };
  if (count("shoes") > 1) return { pass: false, reason: "Outfit has more than one pair of shoes." };
  if (count("one-piece") > 1) return { pass: false, reason: "Outfit has more than one one-piece." };

  // Two tops are fine only when layered: a base layer plus a mid layer
  const tops = items.filter((i) => i.role === "top");
  if (tops.length > 1) {
    const layers = tops.map((i) => i.layering?.layer_position).sort().join("+");
    if (layers !== "inner+mid") {
      return { pass: false, reason: "Outfit has extra tops. Two tops are allowed only as an inner layer under a mid layer." };
    }
  }

  // Layering validity
  const requiresInner = items.filter(i => i.layering?.requires_inner_layer);
  for (const outer of requiresInner) {
    const outerId = outer._id ? outer._id.toString() : outer.id;
    const hasInner = items.some(i => {
      const iId = i._id ? i._id.toString() : i.id;
      return (!outerId || iId !== outerId) && ["inner", "mid"].includes(i.layering?.layer_position);
    });
    if (!hasInner) {
      return { pass: false, reason: `Item ${outer.garment_type || outerId} requires an inner layer underneath.` };
    }
  }

  // Weather fit
  if (targetTemp != null) {
    const outerwearItems = items.filter(i => i.role === "outerwear");

    // 1. Outerwear must strictly cover target temperature
    for (const outer of outerwearItems) {
      const range = outer.wearability?.temperature_range;
      if (range && range.length === 2) {
        if (targetTemp < range[0] || targetTemp > range[1]) {
          return {
            pass: false,
            reason: `Outerwear ${outer.garment_type} does not strictly cover temperature ${targetTemp}°C (range: ${range[0]}–${range[1]}°C).`
          };
        }
      }
    }

    const hasQualifyingOuterwear = outerwearItems.some(outer => {
      const range = outer.wearability?.temperature_range;
      return range && range.length === 2 && targetTemp >= range[0] && targetTemp <= range[1];
    });

    // 2. Check non-outerwear items
    for (const item of items) {
      if (item.role === "outerwear" || ANY_WEATHER_ROLES.includes(item.role)) continue;
      const range = item.wearability?.temperature_range;
      if (!range || range.length !== 2) continue;

      const [minTemp, maxTemp] = range;
      const strictlyCovers = targetTemp >= minTemp && targetTemp <= maxTemp;

      if (!strictlyCovers) {
        // Hot side: targetTemp > maxTemp is never allowed
        if (targetTemp > maxTemp) {
          return {
            pass: false,
            reason: `Temperature mismatch for ${item.garment_type}: target ${targetTemp}°C exceeds max wearable temp ${maxTemp}°C (range: ${minTemp}–${maxTemp}°C).`
          };
        }

        // Cold side: targetTemp < minTemp
        const shortfall = minTemp - targetTemp;
        if (hasQualifyingOuterwear && shortfall <= LAYERING_COLD_TOLERANCE_C) {
          // Passes because outfit includes qualifying outerwear and shortfall is within tolerance
          continue;
        } else if (!hasQualifyingOuterwear) {
          return {
            pass: false,
            reason: `Temperature mismatch for ${item.garment_type}: target ${targetTemp}°C is below range ${minTemp}–${maxTemp}°C and outfit lacks qualifying outerwear.`
          };
        } else {
          return {
            pass: false,
            reason: `Temperature mismatch for ${item.garment_type}: shortfall of ${shortfall}°C exceeds layering cold tolerance (${LAYERING_COLD_TOLERANCE_C}°C).`
          };
        }
      }
    }
  }

  return { success: true, pass: true, reason: "Outfit passes all constraints." };
}

/**
 * Says in plain words what the wardrobe lacks for this temperature, or returns
 * null if nothing obvious is missing. Follows the rules in evaluateOutfitItems.
 */
export function findWardrobeGap(items, targetTemp) {
  const covers = (item, coldAllowance = 0) => {
    const range = item.wearability?.temperature_range;
    if (!range || range.length !== 2) return true;
    return targetTemp <= range[1] && targetTemp >= range[0] - coldAllowance;
  };

  const hasWarmOuterwear = items.some(
    (i) => i.role === "outerwear" && i.wearability?.temperature_range?.length === 2 && covers(i)
  );

  const missing = (withJacket) => {
    const has = (role) => items.some(
      (i) => i.role === role && covers(i, withJacket ? LAYERING_COLD_TOLERANCE_C : 0)
    );
    const gaps = [];
    if (!has("one-piece")) {
      if (!has("top")) gaps.push("a top");
      if (!has("bottom")) gaps.push("a bottom");
    }
    if (!items.some((i) => i.role === "shoes")) gaps.push("shoes");
    return gaps;
  };

  const gaps = missing(hasWarmOuterwear);
  if (gaps.length === 0) return null;

  if (!hasWarmOuterwear && missing(true).length === 0) {
    return `You need a jacket or coat in your wardrobe that's warm enough for ${targetTemp}°C.`;
  }

  // Shoes suit any temperature, so they are only listed when there are none
  const clothes = gaps.filter((gap) => gap !== "shoes");
  if (clothes.length === 0) return "Your wardrobe needs shoes.";

  const needsShoes = gaps.includes("shoes") ? ", and shoes" : "";
  return `Your wardrobe needs ${clothes.join(" and ")} suitable for ${targetTemp}°C${needsShoes}.`;
}

// True if the wardrobe lacks a top and bottom (or a one-piece), or shoes, at any temperature
export function isMissingRequiredPiece(items) {
  const owns = (role) => items.some((item) => item.role === role);
  return !owns("shoes") || (!owns("one-piece") && !(owns("top") && owns("bottom")));
}

/**
 * Tool: evaluate_outfit
 * Deterministic backend check: existence, ownership, availability, role coverage, layering, weather fit.
 * This is the exact same logic used by validationLayer.js.
 */
export async function toolEvaluateOutfit(itemIds, userId, targetTemp = null) {
  try {
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return { error: "Must provide an array of item_ids" };
    }

    for (const id of itemIds) {
      if (!isValidObjectId(id)) {
        return { error: `Invalid item_id format: ${id}` };
      }
    }

    // Fetch all items
    const items = await WardrobeItem.find({ 
      _id: { $in: itemIds },
      user: userId 
    }).lean();

    if (items.length !== itemIds.length) {
      return { 
        success: false, 
        pass: false, 
        reason: "One or more items do not exist or belong to you." 
      };
    }

    // Check availability
    const unavailable = items.filter(i => !i.available);
    if (unavailable.length > 0) {
      return { 
        success: false, 
        pass: false, 
        reason: "One or more items are currently unavailable (pending ingestion)." 
      };
    }

    return evaluateOutfitItems(items, targetTemp);

  } catch (err) {
    console.error("[Tool Error: evaluate_outfit]", err);
    return { error: `Failed to evaluate outfit: ${err.message}` };
  }
}
