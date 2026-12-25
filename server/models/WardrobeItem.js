import mongoose from "mongoose";

// Sub-schema for a single color swatch.
// hex + lab come from node-vibrant + culori (authoritative for scoring math).
// name comes from Gemini Vision (display/search text only — never used in ΔE math).
const colorSwatchSchema = new mongoose.Schema(
  {
    name: { type: String, default: null }, // Gemini-supplied display name
    hex:  { type: String, default: null }, // node-vibrant (authoritative)
    lab:  { type: [Number], default: null }, // culori CIELAB [L, a, b] (authoritative)
  },
  { _id: false }
);

const wardrobeSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    imageUrl: { type: String, required: true },

    // Free-text notes supplied by user at upload time (optional)
    notes: { type: String, default: null },

    // ---- Ingestion state ----
    ingestion_status: {
      type: String,
      enum: ["pending", "complete", "failed"],
      default: "pending",
    },
    ingestion_error: { type: String, default: null },

    // Items are unavailable until ingestion completes successfully
    available: { type: Boolean, default: false },

    // ---- Gemini Vision semantic fields ----
    garment_type: { type: String, default: null }, // e.g. "denim_jacket"
    role: {
      type: String,
      enum: ["top", "bottom", "shoes", "accessory", "outerwear", "one-piece"],
      default: null,
    },

    confidence: {
      overall: { type: Number, default: null },
      low_confidence_fields: { type: [String], default: [] },
    },

    visual: {
      // dominant_color.name = Gemini text (display only)
      // dominant_color.hex + .lab = node-vibrant + culori (authoritative)
      dominant_color:    { type: colorSwatchSchema, default: () => ({}) },
      secondary_colors:  { type: [colorSwatchSchema], default: [] },
      pattern:           { type: String, default: null }, // e.g. "solid", "striped", "plaid"
      material:          { type: String, default: null }, // nullable; Gemini only if visually clear
      // Which algorithm produced the hex values: "kmeans" | "vibrant-fallback"
      extraction_method: { type: String, default: null },
    },

    style: {
      tags:     { type: [String], default: [] },  // e.g. ["casual", "streetwear"]
      formality: { type: Number, default: null }, // 1 (casual) – 5 (formal)
    },

    layering: {
      layer_position: {
        type: String,
        enum: ["inner", "mid", "outer", null],
        default: null,
      },
      requires_inner_layer: { type: Boolean, default: false },
      max_bulk_underneath: {
        type: String,
        enum: ["none", "light", "medium", "heavy", null],
        default: null,
      },
    },

    wearability: {
      temperature_range: { type: [Number], default: null }, // [minCelsius, maxCelsius]
      seasons: { type: [String], default: [] }, // derived deterministically from temperature_range
    },

    usage: {
      last_worn_at: { type: Date, default: null },
      wear_count:   { type: Number, default: 0 },
    },

    // Auto-generated at ingestion for optional semantic (caption-based) search
    caption: { type: String, default: null },
  },
  { timestamps: true }
);

const WardrobeItem = mongoose.model("WardrobeItem", wardrobeSchema);
export default WardrobeItem;