import dotenv from "dotenv";
dotenv.config();
import connectDB from "./config/db.js";
import WardrobeItem from "./models/WardrobeItem.js";
import { generateAgentRecommendation } from "./services/recommendationAgent.js";

async function test() {
  await connectDB();
  const item = await WardrobeItem.findOne();
  if (!item) {
    console.log("No items in DB");
    process.exit(1);
  }
  const userId = item.user;
  console.log(`Using user: ${userId}`);
  
  for (const weather of ["Hot", "Mild", "Cold"]) {
    let targetTemp = 20;
    if (weather === "Hot") targetTemp = 30;
    if (weather === "Cold") targetTemp = 5;

    console.log(`\n--- Testing Weather: ${weather} (${targetTemp}°C) ---`);
    const res = await generateAgentRecommendation("Going to a casual outdoor party", weather, userId.toString(), targetTemp);
    console.log("Recommendation Response:", JSON.stringify(res, null, 2));
  }
  
  process.exit(0);
}
test();
