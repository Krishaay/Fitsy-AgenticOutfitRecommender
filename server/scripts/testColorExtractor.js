import dotenv from "dotenv";
dotenv.config();
import fs from "fs";
import path from "path";
import { extractColors } from "./utils/colorExtractor.js";

// ─── Test images ────────────────────────────────────────────────────────────
// shirt1.jpg : beige t-shirt with large blue graphic print  (Gemini: "beige")
// shirt2.jpg : white sweatshirt on gray backdrop            (Gemini: "white")
// jeans.jpg  : black Levi's jeans on dark background       (Gemini: "black")

const testFiles = [
  { file: "test_images/shirt1.jpg", geminiName: "beige" },
  { file: "test_images/shirt2.jpg", geminiName: "white" },
  { file: "test_images/jeans.jpg",  geminiName: "black" },
];

// Very naive hex → rough name mapping for quick sanity checks
function roughName(hex) {
  if (!hex) return "unknown";
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lum = (max + min) / 2 / 255;

  if (lum > 0.85) return "white";
  if (lum < 0.15) return "black";

  // Hue
  const d = max - min;
  if (d < 20) return lum > 0.5 ? "light-gray" : "dark-gray";
  let h = 0;
  if (max === r) h = ((g - b) / d + 6) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = h * 60;

  // Saturation roughly
  const sat = d / (255 * (1 - Math.abs(2 * lum - 1)));
  if (sat < 0.15) return lum > 0.5 ? "light-gray" : "dark-gray";

  if (h < 30 || h >= 330) return "red";
  if (h < 75)  return "yellow/orange";
  if (h < 165) return "green";
  if (h < 255) return "blue";
  if (h < 290) return "indigo/violet";
  return "pink/magenta";
}

async function run() {
  for (const { file, geminiName } of testFiles) {
    const absPath = path.resolve(file);
    console.log(`\n${"=".repeat(60)}`);
    console.log(`FILE        : ${file}`);
    console.log(`GEMINI NAME : "${geminiName}"`);

    const buffer = fs.readFileSync(absPath);
    const result = await extractColors(buffer);

    const dom  = result.dominant_color;
    const sec  = result.secondary_colors ?? [];

    console.log(`METHOD      : ${result._method ?? "unknown"}`);
    if (result._bgLab) {
      const bg = result._bgLab;
      console.log(`BG Lab      : L=${bg[0]}  a=${bg[1]}  b=${bg[2]}`);
    }
    if (result._garmentPixels != null) {
      console.log(`Pixels      : ${result._garmentPixels} garment / ${result._totalSampled} sampled (${result._maskedPixels} masked)`);
    }

    console.log(`\nDOMINANT`);
    console.log(`  hex  : ${dom.hex}`);
    if (dom.lab) console.log(`  Lab  : L=${dom.lab[0]}  a=${dom.lab[1]}  b=${dom.lab[2]}`);
    console.log(`  ~name: ${roughName(dom.hex)}`);

    sec.forEach((s, i) => {
      console.log(`\nSECONDARY[${i + 1}]`);
      console.log(`  hex  : ${s.hex}`);
      if (s.lab) console.log(`  Lab  : L=${s.lab[0]}  a=${s.lab[1]}  b=${s.lab[2]}`);
      console.log(`  ~name: ${roughName(s.hex)}`);
    });

    // Disagreement check: does the dominant hex's rough name match geminiName?
    const domName = roughName(dom.hex);
    const nameMatch =
      domName.includes(geminiName) ||
      geminiName.includes(domName) ||
      (geminiName === "beige" && (domName.includes("yellow") || domName.includes("white") || domName.includes("gray"))) ||
      (geminiName === "sand"  && (domName.includes("yellow") || domName.includes("white") || domName.includes("gray")));

    if (!nameMatch) {
      console.log(`\n⚠  MISMATCH: Gemini="${geminiName}" but extractor dominant is "${domName}" (${dom.hex})`);
    } else {
      console.log(`\n✓  OK: Gemini="${geminiName}" is consistent with dominant "${domName}" (${dom.hex})`);
    }
  }
}

run().catch(console.error);
