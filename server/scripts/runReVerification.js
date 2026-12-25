import "dotenv/config";
import connectDB from "../config/db.js";
import User from "../models/User.js";
import WardrobeItem from "../models/WardrobeItem.js";
import { generateRecommendation } from "../controllers/recommendController.js";

async function main() {
  await connectDB();

  // Find existing clean test user or clone a new one
  let cleanUser = await User.findOne({ email: /^clean_tester_/ }).sort({ createdAt: -1 });

  if (!cleanUser) {
    const completedItems = await WardrobeItem.find({ ingestion_status: "complete" }).lean();
    if (completedItems.length === 0) {
      console.error("No completed wardrobe items found in database");
      process.exit(1);
    }

    const email = `clean_tester_${Date.now()}@test.com`;
    cleanUser = await User.create({
      username: "CleanTester",
      email,
      password: "hashedpassword123",
    });

    const cloned = completedItems.map(({ _id, createdAt, updatedAt, __v, ...rest }) => ({
      ...rest,
      user: cleanUser._id,
      available: true,
      ingestion_status: "complete",
    }));
    await WardrobeItem.insertMany(cloned);
  }

  console.log(`Using clean test user: ${cleanUser.email} (${cleanUser._id})`);

  async function runController(occasion, weather) {
    const toolsCalled = [];
    const origLog = console.log;
    console.log = (...args) => {
      const line = args.join(" ");
      const match = line.match(/\[AGENT\] Executing tool:\s*(\w+)/);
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
      statusCode = 500;
      responseData = { error: err.message };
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

  const runs = [
    { name: "Hot", occasion: "Casual summer outing", weather: "Hot (30°C)" },
    { name: "Mild", occasion: "Casual daily wear", weather: "Mild (20°C)" },
    { name: "Cold", occasion: "Winter walk", weather: "Cold (5°C)" },
  ];

  const results = [];

  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (i > 0) {
      console.log(`Waiting 6 seconds before next run...`);
      await new Promise((resolve) => setTimeout(resolve, 6000));
    }
    console.log(`\n--- Running ${r.name} ---`);
    const result = await runController(r.occasion, r.weather);
    results.push({ name: r.name, ...result });
  }

  console.log("\n==================== ONE-LINE REPORTS ====================");
  for (const r of results) {
    const toolsStr = r.toolsCalled.length > 0 ? r.toolsCalled.join(" -> ") : "none";
    let itemsStr = "none";
    let validationStr = "FAILED";

    if (r.statusCode === 200 && r.responseData?.outfit?.items) {
      validationStr = "PASSED";
      itemsStr = r.responseData.outfit.items
        .map((it) => `${it.role}:${it.garment_type}`)
        .join(", ");
    } else if (r.responseData?.code === "NO_VALID_OUTFIT" || r.statusCode === 400) {
      validationStr = `NO_VALID_OUTFIT (${r.responseData?.reason || "Constraints not met"})`;
    }

    console.log(
      `[${r.name}] Tools: [${toolsStr}] | Final Items: [${itemsStr}] | Validation: ${validationStr} | Latency: ${r.latency}ms`
    );
    if (r.responseData?.explanation) {
      console.log(`  Explanation: ${r.responseData.explanation}`);
    }
  }

  process.exit(0);
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});
