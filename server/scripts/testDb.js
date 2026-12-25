import dotenv from "dotenv";
dotenv.config();

import connectDB from "./config/db.js";

async function test() {
  await connectDB();
  console.log("TEST SUCCESSFUL");
  process.exit(0);
}

test();
