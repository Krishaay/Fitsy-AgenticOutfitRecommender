import fs from 'fs';

const BASE_URL = 'http://localhost:5000/api';

async function registerAndLogin() {
  const email = `testuser_${Date.now()}@test.com`;
  const password = 'password123';
  
  // Register
  let res = await fetch(`${BASE_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'TestUser', email, password })
  });
  let data = await res.json();
  if (!res.ok) throw new Error("Register failed: " + JSON.stringify(data));
  
  // Login
  res = await fetch(`${BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  data = await res.json();
  if (!res.ok) throw new Error("Login failed: " + JSON.stringify(data));
  return { token: data.token, userId: data.user.id };
}

async function uploadItem(token, filePath, notes = '') {
  const buffer = fs.readFileSync(filePath);
  const blob = new Blob([buffer], { type: 'image/jpeg' });
  const form = new FormData();
  form.append('image', blob, filePath.split('/').pop());
  if (notes) form.append('notes', notes);
  
  const res = await fetch(`${BASE_URL}/wardrobe`, {
    method: 'POST',
    body: form,
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });
  if (!res.ok) {
    console.error("Upload failed:", await res.text());
    throw new Error("Upload failed");
  }
  return await res.json();
}

async function pollStatus(token, itemId) {
  let status = 'pending';
  let doc = null;
  const start = Date.now();
  while (status === 'pending') {
    await new Promise(r => setTimeout(r, 2000));
    const res = await fetch(`${BASE_URL}/wardrobe/${itemId}/status`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    doc = await res.json();
    status = doc.ingestion_status;
  }
  const end = Date.now();
  return { doc, timeMs: end - start };
}

async function getWardrobe(token) {
  const res = await fetch(`${BASE_URL}/wardrobe`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  return await res.json();
}

async function recommend(token, data) {
  const res = await fetch(`${BASE_URL}/recommend`, {
    method: 'POST',
    headers: { 
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify(data)
  });
  
  return { status: res.status, data: await res.json() };
}

async function run() {
  console.log('1. Registering user...');
  const { token, userId } = await registerAndLogin();
  console.log('Token acquired.');
  
  const { token: token2 } = await registerAndLogin();

  console.log('\n2. Ingestion test (single item)...');
  const uploadRes = await uploadItem(token, 'test_images/shirt1.jpg');
  console.log('Upload response:', uploadRes);
  
  const { doc: finalDoc, timeMs } = await pollStatus(token, uploadRes._id);
  console.log(`\nIngestion took ${timeMs}ms.`);
  console.log('Final Document:', JSON.stringify(finalDoc, null, 2));
  
  console.log('\n3. Corrupt image test...');
  try {
    const corruptRes = await uploadItem(token, 'test_images/corrupt.jpg');
    console.log('Corrupt upload response:', corruptRes);
    const { doc: corruptDoc } = await pollStatus(token, corruptRes._id);
    console.log('Corrupt Final Document:', JSON.stringify(corruptDoc, null, 2));
  } catch (err) {
    console.log('Corrupt image upload failed as expected:', err.message);
  }
  
  console.log('\n4. Building usable wardrobe...');
  const itemsToUpload = ['shirt2.jpg', 'jeans.jpg', 'sneakers.jpg', 'jacket.jpg'];
  const uploadPromises = itemsToUpload.map(async file => {
    const res = await uploadItem(token, `test_images/${file}`);
    return pollStatus(token, res._id);
  });
  
  await Promise.all(uploadPromises);
  const wardrobe = await getWardrobe(token);
  console.log(`Wardrobe built. Item count: ${wardrobe.length}`);
  
  console.log('\n5. Recommendation test...');
  const reqData = {
    occasion: 'Going to a casual outdoor party',
    weather: 'Mild', // Needs to map correctly
    style_preference: 'Casual and comfortable'
  };
  const recRes = await recommend(token, reqData);
  console.log('Recommendation status:', recRes.status);
  console.log('Recommendation data:', JSON.stringify(recRes.data, null, 2));
  
  console.log('\n6. Failure path tests...');
  console.log('a. Impossible request (Cold weather but no cold items)...');
  const impRes = await recommend(token, { occasion: 'Arctic expedition', weather: 'Cold', style_preference: 'Warm' });
  console.log('Impossible status:', impRes.status);
  console.log('Impossible data:', impRes.data);
  
  console.log('b. Cross-user safety...');
  // Find outfit history or validation API
  // Let's check how to invoke validateProposedOutfit
  // validateProposedOutfit is an agent tool, we should see if we can trigger it or if it's internal.
  // Actually, we can test by calling recommend but we don't have direct access to validateProposedOutfit from the outside unless it's a route.
  // Let's check recommendRoutes to see if there's a validation route.

  console.log('Done.');
}

run().catch(console.error);
