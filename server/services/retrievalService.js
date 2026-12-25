import mongoose from "mongoose";
import WardrobeItem from "../models/WardrobeItem.js";
import OutfitHistory from "../models/OutfitHistory.js";
import { LAYERING_COLD_TOLERANCE_C, ANY_WEATHER_ROLES } from "../config/config.js";

/**
 * Calculate CIELAB Delta E (Euclidean distance) between two Lab colors.
 */
export function deltaE(lab1, lab2) {
  if (!lab1 || !lab2) return 0;
  return Math.sqrt(
    Math.pow(lab1[0] - lab2[0], 2) +
    Math.pow(lab1[1] - lab2[1], 2) +
    Math.pow(lab1[2] - lab2[2], 2)
  );
}

/**
 * Build the Mongo filter for wardrobe items.
 * Role, temperature, available and ingestion_status stay as hard filters.
 * freeTextQuery is NEVER part of this filter.
 */
export function buildWardrobeFilter(params = {}) {
  const {
    userId,
    roles,
    targetTemperature,
    excludeIds = [],
  } = params;

  if (!userId) {
    throw new Error("userId is required for buildWardrobeFilter");
  }

  const query = {
    available: true,
    ingestion_status: "complete",
    user: userId,
  };

  if (roles && roles.length > 0) {
    query.role = { $in: roles };
  }

  if (excludeIds && excludeIds.length > 0) {
    query._id = { $nin: excludeIds };
  }

  // Filter by wearability (temperature overlapping)
  if (targetTemperature != null) {
    const isStrictOnly = roles && roles.length > 0 && roles.every(r => r === "outerwear");
    const isWidenedOnly = roles && roles.length > 0 && roles.every(r => r !== "outerwear");

    if (isStrictOnly) {
      query.$or = [
        { "wearability.temperature_range": null },
        {
          "wearability.temperature_range.0": { $lte: targetTemperature },
          "wearability.temperature_range.1": { $gte: targetTemperature },
        },
      ];
    } else if (isWidenedOnly) {
      query.$or = [
        { "wearability.temperature_range": null },
        {
          "wearability.temperature_range.0": { $lte: targetTemperature + LAYERING_COLD_TOLERANCE_C },
          "wearability.temperature_range.1": { $gte: targetTemperature },
        },
      ];
    } else {
      query.$or = [
        { "wearability.temperature_range": null },
        {
          role: "outerwear",
          "wearability.temperature_range.0": { $lte: targetTemperature },
          "wearability.temperature_range.1": { $gte: targetTemperature },
        },
        {
          role: { $ne: "outerwear" },
          "wearability.temperature_range.0": { $lte: targetTemperature + LAYERING_COLD_TOLERANCE_C },
          "wearability.temperature_range.1": { $gte: targetTemperature },
        },
      ];
    }
  }

  // Shoes and accessories are never filtered by temperature
  query.$or?.push({ role: { $in: ANY_WEATHER_ROLES } });

  return query;
}

/**
 * Retrieve wardrobe candidates based on strict hard constraints and soft ranking.
 *
 * @param {Object} params
 * @param {string} params.userId
 * @param {string[]} params.roles - E.g. ["top", "outerwear"]
 * @param {number} [params.targetTemperature] - Celsius
 * @param {number} [params.targetFormality] - 1-5 scale
 * @param {string[]} [params.excludeIds] - IDs to exclude (already chosen in outfit)
 * @param {string} [params.anchorItemId] - An item to match colors/formality against
 * @param {string} [params.freeTextQuery] - Semantic search query
 * @param {number} [params.limit=10]
 * @returns {Promise<Array>} Compact candidate objects
 */
export async function searchWardrobe(params) {
  const {
    userId,
    roles,
    targetTemperature,
    targetFormality,
    excludeIds = [],
    anchorItemId,
    freeTextQuery,
    limit = 10,
  } = params;

  // 1. HARD FILTERS (Stage 1)
  // The anchor comes from the AI, so ignore bad IDs and never suggest it back
  const anchorId = anchorItemId && mongoose.Types.ObjectId.isValid(anchorItemId) ? anchorItemId : null;
  const excluded = anchorId ? [...excludeIds, anchorId] : excludeIds;

  const query = buildWardrobeFilter({ userId, roles, targetTemperature, excludeIds: excluded });

  const items = await WardrobeItem.find(query).lean();

  // Always report what the temperature filter hid, so the agent never concludes
  // that an item the user owns doesn't exist
  let hidden = [];
  if (targetTemperature != null) {
    const hiddenItems = await WardrobeItem.find({
      user: userId,
      available: true,
      ingestion_status: "complete",
      ...(roles?.length && { role: { $in: roles } }),
      _id: { $nin: [...excluded, ...items.map((item) => item._id)] },
    }).lean();

    hidden = hiddenItems.map((item) => ({
      id: item._id.toString(),
      garment_type: item.garment_type,
      role: item.role,
      temperature_range: item.wearability?.temperature_range || null,
    }));
  }

  const withHidden = (results) => {
    if (hidden.length > 0) results.excluded_by_temperature = hidden;
    return results;
  };

  if (items.length === 0) return withHidden([]);

  // 2. SOFT RANKING (Stage 2)
  
  // Resolve anchor item if provided
  let anchorLab = null;
  let anchorFormality = null;
  if (anchorId) {
    const anchor = await WardrobeItem.findOne({ _id: anchorId, user: userId }).lean();
    if (anchor) {
      anchorLab = anchor.visual?.dominant_color?.lab;
      anchorFormality = anchor.style?.formality;
    }
  }

  // Get recently worn items to apply recency penalty
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  
  const recentOutfits = await OutfitHistory.find({ 
    user: userId, 
    createdAt: { $gte: thirtyDaysAgo } 
  }).select("item_ids").lean();
  
  const wearCounts = {};
  for (const outfit of recentOutfits) {
    for (const itemId of outfit.item_ids || []) {
      wearCounts[itemId.toString()] = (wearCounts[itemId.toString()] || 0) + 1;
    }
  }

  // Score each item
  const scoredItems = items.map(item => {
    let score = 0;

    // Formality match (closer is better)
    const formTarget = targetFormality ?? anchorFormality;
    if (formTarget != null && item.style?.formality != null) {
      const diff = Math.abs(formTarget - item.style.formality);
      score -= diff * 10; // penalty for diverging formality
    }

    // Color harmony (analogous/complementary approximation)
    if (anchorLab && item.visual?.dominant_color?.lab) {
      const distance = deltaE(anchorLab, item.visual.dominant_color.lab);
      
      // In CIELAB, distance < 20 is very similar (monochromatic/analogous)
      // distance > 70 is complementary/contrasting
      if (distance < 25) {
        score += 15; // good monochromatic match
      } else if (distance > 70 && distance < 100) {
        score += 10; // good contrasting match
      } else {
        score -= 5; // awkward clash
      }
    }

    // Recency penalty
    const wCount = wearCounts[item._id.toString()] || 0;
    score -= wCount * 5; // penalty for frequent recent wear

    // Free-text query soft boost (never a hard filter; missing captions never exclude an item)
    if (freeTextQuery) {
      const q = freeTextQuery.toLowerCase().trim();
      const terms = q.split(/\s+/).filter(Boolean);
      const textFields = [
        item.caption,
        item.garment_type,
        item.visual?.dominant_color?.name,
        ...(Array.isArray(item.style?.tags) ? item.style.tags : []),
        item.notes
      ].filter(Boolean).join(" ").toLowerCase();

      for (const term of terms) {
        if (textFields.includes(term)) {
          score += 10;
        }
      }
    }

    return { item, score };
  });

  // Sort descending by score
  scoredItems.sort((a, b) => b.score - a.score);

  // Return compact candidate set (Agent doesn't need all raw DB data)
  return withHidden(scoredItems.slice(0, limit).map(({ item }) => ({
    id: item._id.toString(),
    garment_type: item.garment_type,
    role: item.role,
    color_name: item.visual?.dominant_color?.name || "unknown",
    formality: item.style?.formality,
    layer_position: item.layering?.layer_position,
    requires_inner_layer: item.layering?.requires_inner_layer,
    imageUrl: item.imageUrl,
  })));
}
