/**
 * dropLegacyCollections.js  — One-time full wipe.
 * Uses Google DNS to bypass local resolver issues with Atlas SRV records.
 * Drops: wardrobeitems, outfithistories (Mongoose auto-pluralized names)
 */
import dns from "dns";
dns.setServers(["8.8.8.8", "8.8.4.4"]);

import dotenv from "dotenv";
dotenv.config();

import mongoose from "mongoose";

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) { console.error("[FATAL] MONGO_URI not set."); process.exit(1); }

async function run() {
  let conn;
  try {
    conn = await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 15000 });
    console.log(`\nConnected: ${conn.connection.host}`);
    const db = conn.connection.db;

    const existing = await db.listCollections().toArray();
    const names = existing.map(c => c.name);
    console.log("Collections in DB:", names.join(", ") || "(none)");

    // Mongoose auto-pluralizes: WardrobeItem -> wardrobeitems, OutfitHistory -> outfithistories
    const TARGETS = ["wardrobeitems", "outfithistories"];
    for (const c of TARGETS) {
      if (!names.includes(c)) { console.log(`SKIP (not found): ${c}`); continue; }
      await db.dropCollection(c);
      console.log(`DROPPED: ${c}`);
    }

    const after = (await db.listCollections().toArray()).map(c => c.name);
    console.log("\nCollections remaining:", after.join(", ") || "(none)");
    const stillThere = TARGETS.filter(t => after.includes(t));
    if (stillThere.length === 0) {
      console.log("CONFIRMED: Both target collections are gone. DB is clean.\n");
    } else {
      console.error(`ERROR: Still present: ${stillThere.join(", ")}`);
      process.exit(1);
    }
  } catch (e) {
    console.error("FAILED:", e.message);
    process.exit(1);
  } finally {
    if (conn) await conn.disconnect();
  }
}
run();
