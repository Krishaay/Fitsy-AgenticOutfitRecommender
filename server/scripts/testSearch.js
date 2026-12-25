import dotenv from "dotenv";
dotenv.config();
import connectDB from "./config/db.js";
import WardrobeItem from "./models/WardrobeItem.js";
import { toolSearchWardrobe } from "./services/agentTools.js";

async function test() {
  await connectDB();
  const items = await WardrobeItem.find({});
  console.log("Total items in DB:", items.length);
  if (items.length > 0) {
    console.log("Sample item roles/available:", items.map(i => ({ id: i._id, role: i.role, available: i.available })));
    
    // Test search_wardrobe for the first user
    const res = await toolSearchWardrobe({ roles: ['top'] }, items[0].user.toString());
    console.log("Search result for top:", JSON.stringify(res, null, 2));
  }
  process.exit(0);
}
test();
