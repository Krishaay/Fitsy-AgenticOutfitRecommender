import fs from 'fs';
import { Readable } from 'stream';
import { finished } from 'stream/promises';
import path from 'path';

const urls = [
  { name: 'shirt1.jpg', url: 'https://images.unsplash.com/photo-1576566588028-4147f3842f27?w=500' },
  { name: 'shirt2.jpg', url: 'https://images.unsplash.com/photo-1620799140408-edc6dcb6d633?w=500' },
  { name: 'jeans.jpg', url: 'https://images.unsplash.com/photo-1542272604-787c3835535d?w=500' },
  { name: 'sneakers.jpg', url: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?w=500' },
  { name: 'jacket.jpg', url: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?w=500' }
];

async function downloadFile(url, fileName) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`unexpected response ${res.statusText}`);
  const fileStream = fs.createWriteStream(path.resolve('test_images', fileName));
  await finished(Readable.fromWeb(res.body).pipe(fileStream));
}

async function run() {
  if (!fs.existsSync('test_images')) fs.mkdirSync('test_images');
  for (const item of urls) {
    console.log(`Downloading ${item.name}...`);
    await downloadFile(item.url, item.name);
  }
  fs.writeFileSync('test_images/corrupt.jpg', 'This is not an image');
  console.log('Done downloading images.');
}

run().catch(console.error);
