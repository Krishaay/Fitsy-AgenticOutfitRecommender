import "dotenv/config";
import mongoose from "mongoose";
import User from "../models/User.js";
import { generateAgentRecommendation } from "../services/recommendationAgent.js";

async function main() {
  await mongoose.connect(process.env.MONGO_URI);

  // Find the clean tester user
  const user = await User.findOne({ email: /^clean_tester_/ }).sort({ createdAt: -1 });
  if (!user) {
    console.error("Clean test user not found!");
    process.exit(1);
  }
  const userId = user._id.toString();

  const runtimeVisionModel = process.env.VISION_MODEL;
  const runtimeAgentProvider = process.env.AGENT_PROVIDER;
  const runtimeAgentModel = process.env.AGENT_MODEL;

  async function runWithRetry(modelName, maxRetries = 3) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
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
          item_ids: result.item_ids || [],
        };
      } catch (err) {
        if (err.status === 429 && attempt < maxRetries) {
          console.log(`[429 Quota] Retrying model ${modelName} after 25s pause... (attempt ${attempt}/${maxRetries})`);
          await new Promise(r => setTimeout(r, 25000));
        } else {
          throw err;
        }
      }
    }
  }

  console.log("Running Model Comparison Run 1: current AGENT_MODEL (" + runtimeAgentModel + ")...");
  const compRun1 = await runWithRetry(runtimeAgentModel || "gemini-3.5-flash-lite");

  console.log("Waiting 10s before Run 2...");
  await new Promise(r => setTimeout(r, 10000));

  console.log("Running Model Comparison Run 2: gemini-2.5-flash...");
  const compRun2 = await runWithRetry("gemini-2.5-flash");

  // Reset back to original runtime value
  process.env.AGENT_MODEL = runtimeAgentModel;

  console.log("MODEL_COMPARISON_JSON_START");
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
  console.log("MODEL_COMPARISON_JSON_END");

  await mongoose.disconnect();
}

main().catch(err => {
  console.error("FATAL ERROR in runModelComparison:", err.message);
  process.exit(1);
});
