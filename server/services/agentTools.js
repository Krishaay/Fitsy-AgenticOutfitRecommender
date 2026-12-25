import mongoose from "mongoose";
import WardrobeItem from "../models/WardrobeItem.js";
import { searchWardrobe } from "./retrievalService.js";
import { LAYERING_COLD_TOLERANCE_C } from "../config/config.js";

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
        temperature_range: item.wearability?.temperature_range,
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
      if (item.role === "outerwear") continue;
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
