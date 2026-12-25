/**
 * testWeatherValidation.js — Item 2: Weather validation + Recommendation runner.
 *
 * Tests Hot / Mild / Cold through the live HTTP API.
 * Shows: final outfit items, validation result, and for Cold the exact reason string.
 *
 * Requires server running on localhost:5000.
 * Usage: node testWeatherValidation.js
 */
import fs from "fs";

const BASE_URL = "http://localhost:5000/api";

async function registerAndLogin() {
  const email = `wx_test_${Date.now()}@test.com`;
  const password = "password123";
  let res = await fetch(`${BASE_URL}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "WxTester", email, password }),
  });
  if (!res.ok) throw new Error("Register failed: " + (await res.text()));
  res = await fetch(`${BASE_URL}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error("Login failed: " + JSON.stringify(data));
  return data.token;
}

async function uploadAndWait(token, filePath, label) {
  const buffer = fs.readFileSync(filePath);
  const blob = new Blob([buffer], { type: "image/jpeg" });
  const form = new FormData();
  form.append("image", blob, filePath.split("/").pop());
  const res = await fetch(`${BASE_URL}/wardrobe`, {
    method: "POST",
    body: form,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Upload ${label} failed: ${await res.text()}`);
  const uploaded = await res.json();
  process.stdout.write(`  Ingesting ${label}...`);
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const r2 = await fetch(`${BASE_URL}/wardrobe/${uploaded._id}/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const doc = await r2.json();
    if (doc.ingestion_status === "complete") { process.stdout.write(" done\n"); return doc; }
    if (doc.ingestion_status === "failed")   { process.stdout.write(` FAILED: ${doc.ingestion_error}\n`); return doc; }
    process.stdout.write(".");
  }
  process.stdout.write(" TIMEOUT\n");
  return null;
}

async function recommend(token, weather) {
  const start = Date.now();
  const res = await fetch(`${BASE_URL}/recommend`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ occasion: "Casual outdoor outing", weather }),
  });
  const latencyMs = Date.now() - start;
  const data = await res.json();
  return { status: res.status, data, latencyMs };
}

async function run() {
  console.log("=== Weather Validation Test ===\n");

  // Check that we have test images
  const images = [
    "test_images/shirt1.jpg",
    "test_images/shirt2.jpg",
    "test_images/jeans.jpg",
    "test_images/sneakers.jpg",
    "test_images/jacket.jpg",
  ];
  for (const img of images) {
    if (!fs.existsSync(img)) {
      console.warn(`  Warning: ${img} not found — skipping wardrobe build`);
    }
  }

  const token = await registerAndLogin();
  console.log("Logged in. Building wardrobe...\n");

  for (const img of images) {
    if (fs.existsSync(img)) {
      await uploadAndWait(token, img, img.split("/").pop());
    }
  }

  console.log("\n--- Recommendation Tests ---\n");

  for (const weather of ["Hot", "Mild", "Cold"]) {
    const targetTemp = weather === "Hot" ? 30 : weather === "Cold" ? 5 : 20;
    console.log(`\n=== Weather: ${weather} → targetTemp=${targetTemp}°C ===`);
    const { status, data, latencyMs } = await recommend(token, weather);
    console.log(`HTTP status: ${status}  |  Latency: ${latencyMs}ms`);

    if (status === 200) {
      const items = data.outfit?.items ?? [];
      console.log(`Outfit (${items.length} items):`);
      for (const item of items) {
        console.log(`  [${item.role ?? "?"}] ${item.garment_type ?? "?"} — ${item.visual?.dominant_color?.name ?? "?"} ${item.visual?.dominant_color?.hex ?? ""}`);
      }
      console.log(`Explanation: ${data.explanation?.slice(0, 200) ?? "(none)"}...`);
    } else {
      console.log(`Agent response: ${JSON.stringify(data)}`);
      if (weather === "Cold") {
        console.log(`[Cold] Exact reason string: "${data.reason ?? "(not returned)"}"`);
      }
    }
  }

  console.log("\nDone.");
}

run().catch((e) => { console.error("Test error:", e); process.exit(1); });
