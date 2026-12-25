import dotenv from "dotenv";
dotenv.config();

import connectDB from "./config/db.js";
import WardrobeItem from "./models/WardrobeItem.js";
import OutfitHistory from "./models/OutfitHistory.js";

async function wipe() {
  await connectDB();
  await WardrobeItem.deleteMany({});
  await OutfitHistory.deleteMany({});
  
  const wCount = await WardrobeItem.countDocuments();
  const oCount = await OutfitHistory.countDocuments();
  
  console.log(`WardrobeItem count: ${wCount}`);
  console.log(`OutfitHistory count: ${oCount}`);
  process.exit(0);
}

wipe();
