import WardrobeItem from "../models/WardrobeItem.js";
import { analyzeGarmentImage } from "./visionService.js";
import { extractColors } from "../utils/colorExtractor.js";
import { deriveSeasonsFromRange } from "../config/seasonMap.js";

/**
 * Explicit allowlist of fields accepted from Gemini Vision output.
 *
 * CRITICAL: hex, lab, or any numeric color values are NOT in this list.
 * Using an allowlist (not Object.assign/spread) prevents Gemini from ever
 * overwriting colorExtractor.js's authoritative hex/Lab values, even if
 * Gemini sneaks those fields into its response.
 */
const GEMINI_ALLOWLIST = new Set([
  "garment_type",
  "role",
  "dominant_color_name",
  "secondary_color_names",
  "pattern",
  "material",
  "style_tags",
  "formality",
  "layer_position",
  "requires_inner_layer",
  "max_bulk_underneath",
  "temperature_min",
  "temperature_max",
  "confidence_overall",
  "low_confidence_fields",
]);

/**
 * Fields that must be present for full confidence.
 * Missing any of these populates low_confidence_fields.
 */
const REQUIRED_GEMINI_FIELDS = [
  "garment_type",
  "role",
  "formality",
  "layer_position",
  "temperature_min",
  "temperature_max",
];

/**
 * Build a plain-text caption from ingestion data for semantic search (Stage 3 retrieval).
 */
function buildCaption(geminiData, colorName) {
  const parts = [
    geminiData.garment_type,
    colorName,
    geminiData.pattern && geminiData.pattern !== "solid" ? geminiData.pattern : null,
    geminiData.material,
    ...(geminiData.style_tags ?? []),
  ].filter(Boolean);
  return parts.join(", ");
}

/**
 * Run the full background ingestion pipeline for a wardrobe item.
 *
 * Call order (called after Cloudinary upload + initial document creation):
 *   1. analyzeGarmentImage (Gemini Vision) — semantic fields
 *   2. extractColors (node-vibrant + culori) — hex + CIELAB (run in parallel with step 1)
 *   3. deriveSeasonsFromRange — deterministic from temperature_range
 *   4. Merge with EXPLICIT ALLOWLIST — Gemini text fields only; hex/lab always from vibrant
 *   5. WardrobeItem.findByIdAndUpdate
 *
 * On any unrecoverable failure, updates the document with ingestion_status: "failed".
 *
 * @param {string} itemId - MongoDB ObjectId string of the already-created document
 * @param {Buffer} imageBuffer - raw image bytes (held in memory from multer)
 * @param {string} mimeType - e.g. "image/jpeg"
 */
export async function runIngestion(itemId, imageBuffer, mimeType) {
  // Run Gemini Vision and node-vibrant in parallel to minimise latency
  const [geminiResult, colorResult] = await Promise.allSettled([
    analyzeGarmentImage(imageBuffer, mimeType),
    extractColors(imageBuffer),
  ]);

  // ── Gemini Vision failure ──────────────────────────────────────────────────
  if (geminiResult.status === "rejected") {
    const reason = geminiResult.reason?.message ?? "Gemini Vision failed";
    console.error(`[ingestion:${itemId}] Gemini failed: ${reason}`);
    await WardrobeItem.findByIdAndUpdate(itemId, {
      ingestion_status: "failed",
      ingestion_error:  reason,
    });
    return;
  }

  // ── Apply Gemini field allowlist ───────────────────────────────────────────
  // Only accept fields explicitly in the allowlist. This is the enforcement point
  // that prevents any hex/lab/numeric color data from Gemini reaching the document.
  const rawGemini = geminiResult.value;
  const g = {};
  for (const field of GEMINI_ALLOWLIST) {
    if (rawGemini[field] !== undefined) g[field] = rawGemini[field];
  }

  // ── Color data (authoritative) ─────────────────────────────────────────────
  // vibrant failure is non-fatal — null fields are acceptable
  const colorData =
    colorResult.status === "fulfilled"
      ? colorResult.value
      : { dominant_color: { hex: null, lab: null }, secondary_colors: [] };

  if (colorResult.status === "rejected") {
    console.warn(`[ingestion:${itemId}] Color extraction failed (using nulls): ${colorResult.reason?.message}`);
  }

  // ── Low-confidence field detection ────────────────────────────────────────
  const lowConfidenceFields = [...(g.low_confidence_fields ?? [])];
  for (const field of REQUIRED_GEMINI_FIELDS) {
    if (g[field] == null) {
      if (!lowConfidenceFields.includes(field)) lowConfidenceFields.push(field);
    }
  }

  // When the color extractor had to fall back to node-vibrant (because the garment
  // color was too close to the background), the dominant_color hex is less reliable.
  const extractionMethod = colorData._method ?? null;
  if (extractionMethod === "vibrant-fallback") {
    if (!lowConfidenceFields.includes("visual.dominant_color")) {
      lowConfidenceFields.push("visual.dominant_color");
    }
    console.warn(`[ingestion:${itemId}] vibrant-fallback used — visual.dominant_color flagged low-confidence.`);
  }

  // ── Name vs hex consistency check (non-blocking) ──────────────────────────
  // Treat the entire neutral spectrum as one family so "beige" never misfires
  // against "light-gray". Only flag real hue-family mismatches (e.g. "beige" vs
  // a hex that resolves to blue). This NEVER blocks ingestion — logs only.
  (function checkColorConsistency() {
    const geminiName = (g.dominant_color_name ?? "").toLowerCase().trim();
    const hex = colorData.dominant_color?.hex;
    if (!geminiName || !hex) return; // nothing to compare

    // Resolve hex to a coarse hue family
    const r = parseInt(hex.slice(1, 3), 16);
    const gv = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const max = Math.max(r, gv, b), min = Math.min(r, gv, b);
    const lum = (max + min) / 510; // 0..1
    const d   = max - min;
    let hexFamily;
    if (lum > 0.80 || (d < 20 && lum > 0.65)) {
      hexFamily = "neutral"; // white, light-gray, beige territory
    } else if (lum < 0.18 || (d < 20 && lum < 0.35)) {
      hexFamily = "neutral"; // black, dark-gray territory
    } else if (d < 25) {
      hexFamily = "neutral"; // mid-gray
    } else {
      let h = 0;
      if (max === r)  h = ((gv - b) / d + 6) % 6;
      else if (max === gv) h = (b - r) / d + 2;
      else             h = (r - gv) / d + 4;
      h *= 60;
      if      (h < 30  || h >= 330) hexFamily = "red";
      else if (h < 75)              hexFamily = "yellow-orange";
      else if (h < 165)             hexFamily = "green";
      else if (h < 255)             hexFamily = "blue";
      else if (h < 290)             hexFamily = "violet";
      else                          hexFamily = "pink-magenta";
    }

    // Neutral names — any of these belong to the neutral family
    const NEUTRAL_NAMES = new Set([
      "black","dark gray","dark grey","gray","grey","light gray","light grey",
      "white","off-white","cream","ivory","beige","sand","ecru","tan","khaki",
      "taupe","charcoal","silver","stone",
    ]);
    const nameFamily = NEUTRAL_NAMES.has(geminiName) ? "neutral" : geminiName;

    if (nameFamily !== hexFamily && !(nameFamily === "neutral" && hexFamily === "neutral")) {
      console.warn(
        `[ingestion:${itemId}] ⚠ Color mismatch: Gemini="${geminiName}" (family:${nameFamily}) ` +
        `vs hex=${hex} (family:${hexFamily}). ` +
        `Hex is authoritative; Gemini name kept for display only.`
      );
    } else {
      console.log(
        `[ingestion:${itemId}] ✓ Color consistent: Gemini="${geminiName}", hex=${hex}, family=${hexFamily}`
      );
    }
  })();

  // ── Temperature range + season derivation ─────────────────────────────────
  const temperatureRange =
    g.temperature_min != null && g.temperature_max != null
      ? [g.temperature_min, g.temperature_max]
      : null;

  const seasons = temperatureRange ? deriveSeasonsFromRange(temperatureRange) : [];

  // ── Build secondary colors (hex/lab from vibrant; name from Gemini text) ──
  const geminiSecondaryNames = g.secondary_color_names ?? [];
  const secondaryColors = colorData.secondary_colors.map((swatch, i) => ({
    name: geminiSecondaryNames[i] ?? null, // display/search text only
    hex:  swatch.hex,                       // authoritative
    lab:  swatch.lab,                       // authoritative
  }));

  // ── Caption for semantic search ────────────────────────────────────────────
  const caption = buildCaption(g, g.dominant_color_name ?? null);

  // ── Write back to MongoDB ──────────────────────────────────────────────────
  const update = {
    ingestion_status: "complete",
    ingestion_error:  null,
    available:        true,
    garment_type:     g.garment_type ?? null,
    role:             g.role ?? null,
    caption,

    confidence: {
      overall:              g.confidence_overall ?? null,
      low_confidence_fields: [...new Set(lowConfidenceFields)],
    },

    visual: {
      dominant_color: {
        name: g.dominant_color_name ?? null, // Gemini text — display only
        hex:  colorData.dominant_color.hex,   // colorExtractor — authoritative
        lab:  colorData.dominant_color.lab,   // culori         — authoritative
      },
      secondary_colors:  secondaryColors,
      pattern:           g.pattern  ?? null,
      material:          g.material ?? null,
      extraction_method: extractionMethod,
    },

    style: {
      tags:     g.style_tags ?? [],
      formality: g.formality ?? null,
    },

    layering: {
      layer_position:       g.layer_position       ?? null,
      requires_inner_layer: g.requires_inner_layer ?? false,
      max_bulk_underneath:  g.max_bulk_underneath   ?? null,
    },

    wearability: {
      temperature_range: temperatureRange,
      seasons,
    },
  };

  try {
    await WardrobeItem.findByIdAndUpdate(itemId, update);
    console.log(`[ingestion:${itemId}] Complete. Role: ${g.role}, Type: ${g.garment_type}`);
  } catch (dbErr) {
    console.error(`[ingestion:${itemId}] MongoDB update failed:`, dbErr.message);
    // Best-effort: try to mark as failed
    await WardrobeItem.findByIdAndUpdate(itemId, {
      ingestion_status: "failed",
      ingestion_error:  `DB write failed: ${dbErr.message}`,
    }).catch(() => {});
  }
}
