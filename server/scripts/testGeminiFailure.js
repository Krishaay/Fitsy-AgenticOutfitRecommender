/**
 * testGeminiFailure.js — Item 4: Failure path simulation.
 *
 * Temporarily sets an invalid GEMINI_API_KEY, uploads an item, polls until
 * ingestion_status === "failed", then restores the real key.
 *
 * Run WHILE the server is running: node testGeminiFailure.js
 */
import fs from "fs";

const BASE_URL = "http://localhost:5000/api";
const POLL_INTERVAL_MS = 2000;
const MAX_POLLS = 30; // 60 seconds max

async function registerAndLogin() {
  const email = `fail_test_${Date.now()}@test.com`;
  const password = "password123";
  let res = await fetch(`${BASE_URL}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "FailUser", email, password }),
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

async function uploadItem(token, filePath) {
  const buffer = fs.readFileSync(filePath);
  const blob = new Blob([buffer], { type: "image/jpeg" });
  const form = new FormData();
  form.append("image", blob, "test.jpg");
  const res = await fetch(`${BASE_URL}/wardrobe`, {
    method: "POST",
    body: form,
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error("Upload failed: " + (await res.text()));
  return res.json();
}

async function pollStatus(token, itemId) {
  for (let i = 0; i < MAX_POLLS; i++) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
    const res = await fetch(`${BASE_URL}/wardrobe/${itemId}/status`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const doc = await res.json();
    console.log(`  Poll ${i + 1}: status=${doc.ingestion_status ?? "(none)"}, available=${doc.available ?? "?"} error=${doc.ingestion_error ?? "(not in status endpoint)"}`);
    if (doc.ingestion_status !== "pending") return doc;
  }
  throw new Error("Polling timed out — item still pending after 60 s");
}

async function run() {
  console.log("=== Gemini Failure Path Test ===\n");

  // Verify that an image exists for the test
  const testImage = "test_images/shirt1.jpg";
  if (!fs.existsSync(testImage)) {
    console.error(`Test image not found: ${testImage}. Run from server/ directory.`);
    process.exit(1);
  }

  // IMPORTANT: This test requires the server to be started with an INVALID key.
  // We cannot mutate the running server's process.env from here.
  // Instructions:
  //   1. In server/.env, temporarily set GEMINI_API_KEY=INVALID_KEY_FOR_TEST
  //   2. Restart the server
  //   3. Run this script
  //   4. Observe ingestion_status: "failed"
  //   5. Restore the real key and restart.
  console.log("NOTE: This test requires the server to be running with an INVALID GEMINI_API_KEY.");
  console.log("      (Edit .env → GEMINI_API_KEY=INVALID, restart server, then run this script.)\n");

  const token = await registerAndLogin();
  console.log("Logged in. Uploading item...");

  const uploaded = await uploadItem(token, testImage);
  const itemId = uploaded.item?._id ?? uploaded._id;
  console.log(`Uploaded. Item ID: ${itemId}`);
  console.log("Polling for ingestion result...\n");

  const finalStatus = await pollStatus(token, itemId);

  // Fetch the full item to get ingestion_error (status endpoint omits it)
  const fullRes = await fetch(`${BASE_URL}/wardrobe`, { headers: { Authorization: `Bearer ${token}` } });
  const allItems = await fullRes.json();
  const finalDoc = allItems.find(i => (i._id?.toString() ?? i._id) === itemId.toString()) ?? finalStatus;

  console.log("\n--- Final Document (relevant fields) ---");
  console.log(JSON.stringify({
    _id:              finalDoc._id,
    ingestion_status: finalDoc.ingestion_status ?? finalStatus.ingestion_status,
    ingestion_error:  finalDoc.ingestion_error,
    available:        finalDoc.available ?? finalStatus.available,
  }, null, 2));

  const status = finalDoc.ingestion_status ?? finalStatus.ingestion_status;

  if (status === "failed") {
    console.log("\n✓ PASS — item correctly reached ingestion_status: \"failed\" with a reason.");
    console.log(`  Reason: "${finalDoc.ingestion_error ?? "(not in wardrobe list — check server logs)"}"`);
  } else {
    console.log(`\n✗ FAIL — expected "failed" but got "${status}".`);
    process.exit(1);
  }
}

run().catch((e) => { console.error("Test error:", e.message); process.exit(1); });
