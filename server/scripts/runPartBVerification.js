import "dotenv/config";
import mongoose from "mongoose";
import User from "../models/User.js";
import WardrobeItem from "../models/WardrobeItem.js";
import { toolSearchWardrobe } from "../services/agentTools.js";
import { generateRecommendation } from "../controllers/recommendController.js";
import { generateAgentRecommendation } from "../services/recommendationAgent.js";

async function main() {
  await mongoose.connect(process.env.MONGO_URI);

  // ==========================================
  // STEP 5: Clean test user & Wardrobe Cloning
  // ==========================================
  console.log("\n--- STEP 5: Clean Test User ---");
  const completedItems = await WardrobeItem.find({ ingestion_status: "complete" }).lean();
  if (completedItems.length === 0) {
    console.error("No completed items found in database!");
    process.exit(1);
  }

  // Create clean test user
  const email = `clean_tester_${Date.now()}@test.com`;
  const cleanUser = await User.create({
    username: "CleanTester",
    email,
    password: "hashedpassword123",
  });
  const userId = cleanUser._id.toString();

  // Clone all completed items to this new user (with no Gemini calls)
  const clonedDocs = completedItems.map((item) => {
    const { _id, createdAt, updatedAt, __v, ...rest } = item;
    return {
      ...rest,
      user: cleanUser._id,
      available: true,
      ingestion_status: "complete",
    };
  });
  const insertedItems = await WardrobeItem.insertMany(clonedDocs);

  // Build Step 5 table data
  const tableData = insertedItems.map((item) => {
    const tempRange = item.wearability?.temperature_range;
    const isTempMissing = !tempRange || !Array.isArray(tempRange) || tempRange.length < 2 || tempRange[0] == null;
    return {
      role: item.role,
      garment_type: item.garment_type,
      color_name: item.visual?.dominant_color?.name || "unknown",
      hex: item.visual?.dominant_color?.hex || "none",
      temperature_range: tempRange ? `[${tempRange[0]}, ${tempRange[1]}]` : "MISSING",
      temp_flag: isTempMissing ? "⚠️ MISSING/NULL" : "OK",
      available: item.available,
      ingestion_status: item.ingestion_status,
    };
  });

  // Verify role counts
  const roleCounts = {};
  for (const it of insertedItems) {
    roleCounts[it.role] = (roleCounts[it.role] || 0) + 1;
  }
  const hasMinTops = (roleCounts.top || 0) >= 2;
  const hasMinBottom = (roleCounts.bottom || 0) >= 1;
  const hasMinShoes = (roleCounts.shoes || 0) >= 1;
  const hasMinOuterwear = (roleCounts.outerwear || 0) >= 1;

  console.log(JSON.stringify({
    step: 5,
    userId,
    userEmail: email,
    totalCloned: insertedItems.length,
    roleCounts,
    requirementsMet: {
      atLeast2Tops: hasMinTops,
      atLeast1Bottom: hasMinBottom,
      atLeast1Shoes: hasMinShoes,
      atLeast1Outerwear: hasMinOuterwear,
    },
    table: tableData,
  }, null, 2));

  // ==========================================
  // STEP 6: Retrieval only (no LLM)
  // ==========================================
  console.log("\n--- STEP 6: Retrieval Only ---");
  const tests = [
    { label: "top @20°C", params: { roles: ["top"], targetTemperature: 20 } },
    { label: "bottom @20°C", params: { roles: ["bottom"], targetTemperature: 20 } },
    { label: "shoes @20°C", params: { roles: ["shoes"], targetTemperature: 20 } },
    { label: "outerwear @5°C", params: { roles: ["outerwear"], targetTemperature: 5 } },
    { label: "no filters", params: {} },
  ];

  const retrievalResults = [];
  for (const t of tests) {
    const res = await toolSearchWardrobe(t.params, userId);
    const count = res.candidates ? res.candidates.length : 0;
    retrievalResults.push({
      label: t.label,
      count,
      candidates: (res.candidates || []).map(c => `${c.role}:${c.garment_type}:${c.id}`),
    });
  }

  console.log(JSON.stringify({ step: 6, retrievalResults }, null, 2));

  // ==========================================
  // Helper for Controller Runs
  // ==========================================
  async function runController(occasion, weather) {
    const toolsCalled = [];
    const origLog = console.log;
    console.log = (...args) => {
      const line = args.join(" ");
      const match = line.match(/\[AGENT\] Executing tool: (\w+)/);
      if (match) {
        toolsCalled.push(match[1]);
      }
      origLog(...args);
    };

    let statusCode = 200;
    let responseData = null;
    const req = {
      user: { _id: cleanUser._id },
      body: { occasion, weather },
    };
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(data) {
        responseData = data;
        return this;
      },
      set() {
        return this;
      },
    };

    const start = performance.now();
    try {
      await generateRecommendation(req, res);
    } catch (err) {
      responseData = { error: err.message };
      statusCode = 500;
    } finally {
      console.log = origLog;
    }
    const latency = Math.round(performance.now() - start);

    return {
      statusCode,
      responseData,
      toolsCalled,
      latency,
    };
  }

  // ==========================================
  // STEP 7: Agent Runs (Hot, Mild, Cold)
  // ==========================================
  console.log("\n--- STEP 7: Agent Runs ---");

  // Run Hot (30)
  const hotRes = await runController("Casual summer outing", "Hot (30°C)");
  // Run Mild (20)
  const mildRes = await runController("Casual daily wear", "Mild (20°C)");
  // Run Cold (5)
  const coldRes = await runController("Winter walk", "Cold (5°C)");

  console.log("AGENT RUNS RAW SUMMARY:");
  console.log("HOT:", JSON.stringify(hotRes, null, 2));
  console.log("MILD:", JSON.stringify(mildRes, null, 2));
  console.log("COLD:", JSON.stringify(coldRes, null, 2));

  // ==========================================
  // STEP 8: Model Comparison
  // ==========================================
  console.log("\n--- STEP 8: Model Comparison ---");
  const runtimeVisionModel = process.env.VISION_MODEL;
  const runtimeAgentProvider = process.env.AGENT_PROVIDER;
  const runtimeAgentModel = process.env.AGENT_MODEL;

  async function runAgentDirect(modelName) {
    process.env.AGENT_MODEL = modelName;
    const toolsCalled = [];
    let hadValidJson = false;

    const origLog = console.log;
    console.log = (...args) => {
      const line = args.join(" ");
      const match = line.match(/\[AGENT\] Executing tool: (\w+)/);
      if (match) {
        toolsCalled.push(match[1]);
      }
      origLog(...args);
    };

    let result;
    try {
      result = await generateAgentRecommendation("Casual daily wear", "Mild (20°C)", userId, 20);
      hadValidJson = result.success || result.code === "NO_VALID_OUTFIT";
    } finally {
      console.log = origLog;
    }

    return {
      modelName,
      toolCallCount: toolsCalled.length,
      toolsCalled,
      evaluateOutfitCalled: toolsCalled.includes("evaluate_outfit"),
      hadValidJson,
      resultSuccess: result.success,
      resultCode: result.code,
    };
  }

  // Run 1: current model (gemini-3.5-flash-lite)
  const compRun1 = await runAgentDirect(runtimeAgentModel || "gemini-3.5-flash-lite");
  // Run 2: gemini-2.5-flash
  const compRun2 = await runAgentDirect("gemini-2.5-flash");

  // Reset back to original runtime value
  process.env.AGENT_MODEL = runtimeAgentModel;

  console.log("MODEL COMPARISON RESULTS:");
  console.log(JSON.stringify({
    runtime: {
      VISION_MODEL: runtimeVisionModel,
      AGENT_PROVIDER: runtimeAgentProvider,
      AGENT_MODEL: runtimeAgentModel,
      setInEnv: process.env.AGENT_MODEL !== undefined,
    },
    run1: compRun1,
    run2: compRun2,
  }, null, 2));

  await mongoose.disconnect();
}

main().catch(err => {
  console.error("FATAL ERROR in runPartBVerification:", err);
  process.exit(1);
});
