/**
 * reIngestAll.js — Re-run color extraction on every existing wardrobe item.
 *
 * Fetches the image for every item from its Cloudinary URL, re-runs
 * extractColors(), and patches visual.* + confidence in MongoDB.
 *
 * Prints: item _id, dominant_color.name (Gemini) vs dominant_color.hex (extractor).
 *
 * Usage:  node scripts/reIngestAll.js
 */

import "dotenv/config";
import dns from "dns";
dns.setServers(["8.8.8.8", "8.8.4.4"]);

import mongoose from "mongoose";
import WardrobeItem from "../models/WardrobeItem.js";
import { extractColors } from "../utils/colorExtractor.js";

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) { console.error("[FATAL] MONGO_URI not set."); process.exit(1); }

async function fetchImageBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

async function run() {
  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 15000 });
  console.log("Connected to MongoDB.\n");

  const items = await WardrobeItem.find({}).lean();
  console.log(`Found ${items.length} item(s) to re-ingest.\n`);

  let ok = 0, failed = 0;

  for (const item of items) {
    const id = item._id.toString();
    console.log(`--- Item ${id} ---`);
    try {
      // 1. Fetch image from Cloudinary
      const buf = await fetchImageBuffer(item.imageUrl);

      // 2. Re-run color extractor
      const colorData = await extractColors(buf);
      const extractionMethod = colorData._method ?? null;

      // 3. Compute updated low-confidence fields
      const existingLow = item.confidence?.low_confidence_fields ?? [];
      const lowConfidenceFields = [...existingLow];
      if (extractionMethod === "vibrant-fallback") {
        if (!lowConfidenceFields.includes("visual.dominant_color")) {
          lowConfidenceFields.push("visual.dominant_color");
        }
      } else {
        // kmeans succeeded — remove the vibrant-fallback flag if present
        const idx = lowConfidenceFields.indexOf("visual.dominant_color");
        if (idx !== -1) lowConfidenceFields.splice(idx, 1);
      }

      // 4. Rebuild secondary colors (keep existing Gemini names)
      const geminiSecondaryNames = (item.visual?.secondary_colors ?? []).map(s => s.name);
      const secondaryColors = colorData.secondary_colors.map((swatch, i) => ({
        name: geminiSecondaryNames[i] ?? null,
        hex:  swatch.hex,
        lab:  swatch.lab,
      }));

      // 5. Patch document
      await WardrobeItem.findByIdAndUpdate(id, {
        "visual.dominant_color.hex":  colorData.dominant_color.hex,
        "visual.dominant_color.lab":  colorData.dominant_color.lab,
        "visual.secondary_colors":    secondaryColors,
        "visual.extraction_method":   extractionMethod,
        "confidence.low_confidence_fields": [...new Set(lowConfidenceFields)],
      });

      const name = item.visual?.dominant_color?.name ?? "(no Gemini name)";
      const hex  = colorData.dominant_color.hex ?? "(null)";
      console.log(`  ✓ method=${extractionMethod ?? "null"}`);
      console.log(`  name="${name}"  hex=${hex}`);
      ok++;
    } catch (err) {
      console.error(`  ✗ FAILED: ${err.message}`);
      failed++;
    }
    console.log();
  }

  console.log(`\nDone. ${ok} succeeded, ${failed} failed.`);
  await mongoose.disconnect();
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(e => { console.error(e); process.exit(1); });
