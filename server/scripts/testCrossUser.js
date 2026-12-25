import dotenv from "dotenv";
dotenv.config();
import connectDB from "./config/db.js";
import { validateProposedOutfit } from "./middleware/validationLayer.js";
import WardrobeItem from "./models/WardrobeItem.js";
import mongoose from "mongoose";

async function test() {
  await connectDB();
  
  // Create dummy item for user A
  const userA = new mongoose.Types.ObjectId();
  const userB = new mongoose.Types.ObjectId();
  
  const item = await WardrobeItem.create({
    user: userA,
    imageUrl: "http://dummy",
    ingestion_status: "complete",
    available: true,
    role: "top",
    layering: { layer_position: "outer" }
  });
  
  console.log(`Item created for User A: ${item._id}`);
  
  try {
    const result = await validateProposedOutfit([item._id.toString()], userB.toString());
    console.log("Validation Result:", result);
  } catch (err) {
    console.error("Validation error:", err.message);
  }
  
  process.exit(0);
}
test();
