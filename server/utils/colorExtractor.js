import { Vibrant } from "node-vibrant/node";
import { converter, formatHex } from "culori";
import sharp from "sharp";

const toLab = converter("lab");
const toRgb = converter("rgb");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Hex → CIELAB [L, a, b]  — never throws. */
function hexToLab(hex) {
  try {
    const lab = toLab(hex);
    if (!lab) return null;
    return [
      parseFloat(lab.l.toFixed(2)),
      parseFloat(lab.a.toFixed(2)),
      parseFloat(lab.b.toFixed(2)),
    ];
  } catch {
    return null;
  }
}

/** sRGB channel (0-255) → linear light. */
function srgbToLinear(c) {
  const n = c / 255;
  return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
}

/** RGB (0-255 each) → CIELAB [L, a, b]. */
function rgbToLab(r, g, b) {
  // sRGB → linear
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  // linear RGB → XYZ (D65)
  const X = rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375;
  const Y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750;
  const Z = rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041;

  // XYZ → Lab (D65 white point)
  const xn = X / 0.95047, yn = Y / 1.00000, zn = Z / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(xn), fy = f(yn), fz = f(zn);

  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Euclidean distance² in Lab. */
function labDistSq(a, b) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

/** CIE ΔE 76 — good enough for background masking thresholds. */
function deltaE(a, b) {
  return Math.sqrt(labDistSq(a, b));
}

/** Lab centroid → hex string via culori. */
function labToHex(L, a, b) {
  try {
    const rgb = toRgb({ mode: "lab", l: L, a, b });
    if (!rgb) return null;
    // Clamp to [0, 1]
    return formatHex({
      mode: "rgb",
      r: Math.max(0, Math.min(1, rgb.r)),
      g: Math.max(0, Math.min(1, rgb.g)),
      b: Math.max(0, Math.min(1, rgb.b)),
    });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// k-means in Lab space
// ---------------------------------------------------------------------------

/**
 * k-means clustering on an array of Lab pixels.
 * Uses k-means++ seeding for a better initial spread.
 *
 * @param {number[][]} pixels  — each element is [L, a, b]
 * @param {number}     k
 * @param {number}     maxIter
 * @returns {{ centroid: number[], count: number }[]}  sorted by count desc
 */
function kMeansLab(pixels, k, maxIter = 20) {
  if (pixels.length === 0) return [];
  k = Math.min(k, pixels.length);

  // k-means++ initialisation
  const centroids = [pixels[Math.floor(Math.random() * pixels.length)]];
  while (centroids.length < k) {
    const dists = pixels.map((p) =>
      Math.min(...centroids.map((c) => labDistSq(p, c)))
    );
    const total = dists.reduce((s, d) => s + d, 0);
    let r = Math.random() * total;
    for (let i = 0; i < pixels.length; i++) {
      r -= dists[i];
      if (r <= 0) { centroids.push(pixels[i]); break; }
    }
    if (centroids.length < k) centroids.push(pixels[pixels.length - 1]);
  }

  let assignments = new Int32Array(pixels.length);

  for (let iter = 0; iter < maxIter; iter++) {
    // Assign each pixel to nearest centroid
    let changed = false;
    for (let i = 0; i < pixels.length; i++) {
      let best = 0, bestD = Infinity;
      for (let j = 0; j < k; j++) {
        const d = labDistSq(pixels[i], centroids[j]);
        if (d < bestD) { bestD = d; best = j; }
      }
      if (assignments[i] !== best) { assignments[i] = best; changed = true; }
    }
    if (!changed) break;

    // Recompute centroids
    const sums   = Array.from({ length: k }, () => [0, 0, 0]);
    const counts = new Int32Array(k);
    for (let i = 0; i < pixels.length; i++) {
      const j = assignments[i];
      sums[j][0] += pixels[i][0];
      sums[j][1] += pixels[i][1];
      sums[j][2] += pixels[i][2];
      counts[j]++;
    }
    for (let j = 0; j < k; j++) {
      if (counts[j] > 0) {
        centroids[j] = [
          sums[j][0] / counts[j],
          sums[j][1] / counts[j],
          sums[j][2] / counts[j],
        ];
      }
    }
  }

  const clusters = centroids.map((c) => ({ centroid: c, count: 0 }));
  for (let i = 0; i < pixels.length; i++) clusters[assignments[i]].count++;
  return clusters.filter((c) => c.count > 0).sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------------------
// Border background estimation
// ---------------------------------------------------------------------------

/**
 * Estimate the background Lab color from the outer edge band of the image.
 * Returns the median Lab of those border pixels.
 *
 * @param {Buffer}  rawRgba        — raw RGBA pixel buffer from sharp
 * @param {number}  width
 * @param {number}  height
 * @param {number}  edgeFraction   — fraction of image width/height to treat as border
 * @returns {number[]} [L, a, b]
 */
function estimateBackgroundLab(rawRgba, width, height, edgeFraction = 0.05) {
  const borderW = Math.max(1, Math.round(width  * edgeFraction));
  const borderH = Math.max(1, Math.round(height * edgeFraction));

  const labs = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isEdge =
        x < borderW || x >= width  - borderW ||
        y < borderH || y >= height - borderH;
      if (!isEdge) continue;
      const idx   = (y * width + x) * 4;
      const alpha = rawRgba[idx + 3];
      if (alpha < 128) continue; // skip transparent
      labs.push(rgbToLab(rawRgba[idx], rawRgba[idx + 1], rawRgba[idx + 2]));
    }
  }

  if (labs.length === 0) return [50, 0, 0]; // neutral gray fallback

  // Per-channel median
  const Ls = labs.map((l) => l[0]).sort((a, b) => a - b);
  const As = labs.map((l) => l[1]).sort((a, b) => a - b);
  const Bs = labs.map((l) => l[2]).sort((a, b) => a - b);
  const mid = Math.floor(labs.length / 2);
  return [Ls[mid], As[mid], Bs[mid]];
}

// ---------------------------------------------------------------------------
// Pixel sampler with background masking
// ---------------------------------------------------------------------------

/**
 * Collect garment pixels (Lab) after masking out background-similar pixels.
 * Uses a stride so we never process more than ~40 000 pixels.
 *
 * Threshold rationale: studio backdrops are typically within ΔE 8–10 of the
 * estimated bg. A beige garment on a light-gray backdrop is ~13 ΔE away.
 * ΔE = 12 sits safely between backdrop and a warm-neutral garment body.
 *
 * @param {Buffer}   rawRgba
 * @param {number}   width
 * @param {number}   height
 * @param {number[]} bgLab          — background Lab to mask out
 * @param {number}   deltaEThresh   — pixels within this ΔE of bg are skipped
 * @returns {{ pixels: number[][], bgMasked: number, total: number }}
 */
function sampleGarmentPixels(rawRgba, width, height, bgLab, deltaEThresh = 12) {
  const totalPixels = width * height;
  const stride = Math.max(1, Math.floor(totalPixels / 40_000));
  const pixels = [];
  let bgMasked = 0;

  for (let i = 0; i < totalPixels; i += stride) {
    const idx   = i * 4;
    const alpha = rawRgba[idx + 3];
    if (alpha < 128) { bgMasked++; continue; }

    const lab = rgbToLab(rawRgba[idx], rawRgba[idx + 1], rawRgba[idx + 2]);
    if (deltaE(lab, bgLab) < deltaEThresh) { bgMasked++; continue; }
    pixels.push(lab);
  }

  return { pixels, bgMasked, total: Math.ceil(totalPixels / stride) };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Extract dominant and secondary color swatches from an image buffer.
 *
 * Strategy:
 *  1. Downscale to ~200px wide with sharp (speed + noise reduction).
 *  2. Read raw RGBA pixels.
 *  3. Estimate background color from border pixels (median Lab of outer 5%).
 *  4. Mask out pixels within ΔE < 12 of the background (removes studio backdrop).
 *  5. k-means (k=5) on remaining garment pixels in Lab space, rank by pixel count.
 *  6. dominant_color = largest cluster; secondary_colors = next 2.
 *  7. Fall back to node-vibrant highest-population swatch if fewer than
 *     15% of sampled pixels survive masking (garment color ≈ background).
 */
export async function extractColors(imageBuffer) {
  try {
    // 1. Downscale
    const { data: rawRgba, info } = await sharp(imageBuffer)
      .resize({ width: 200, withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const { width, height } = info;

    // 2. Border background Lab
    const bgLab = estimateBackgroundLab(rawRgba, width, height, 0.05);

    // 3. Sample garment pixels
    const { pixels, bgMasked, total } = sampleGarmentPixels(
      rawRgba, width, height, bgLab, /* deltaEThresh= */ 12
    );

    // Fallback when too few pixels survive masking — e.g. a garment whose
    // color is indistinguishable from the background (black item on dark bg).
    // Threshold: 15% of sampled pixels must survive to trust k-means.
    const MIN_RATIO = 0.15;

    if (pixels.length >= MIN_RATIO * total) {
      // 4. k-means clustering
      const clusters = kMeansLab(pixels, /* k= */ 5);

      const swatches = clusters
        .map((c) => {
          const hex = labToHex(c.centroid[0], c.centroid[1], c.centroid[2]);
          return {
            hex,
            lab: hex
              ? hexToLab(hex)
              : c.centroid.map((v) => parseFloat(v.toFixed(2))),
            count: c.count,
          };
        })
        .filter((s) => s.hex);

      return {
        dominant_color:   swatches[0] ?? { hex: null, lab: null },
        secondary_colors: swatches.slice(1, 3),
        _method:          "kmeans",
        _bgLab:           bgLab.map((v) => parseFloat(v.toFixed(1))),
        _garmentPixels:   pixels.length,
        _maskedPixels:    bgMasked,
        _totalSampled:    total,
      };
    }

    // 5. Fallback: node-vibrant, highest population
    console.warn(
      `[colorExtractor] Too few garment pixels after bg masking ` +
      `(${pixels.length}/${total} sampled = ${((pixels.length/total)*100).toFixed(1)}%, need ≥${(MIN_RATIO*100).toFixed(0)}%). ` +
      `Falling back to node-vibrant.`
    );
    const palette  = await Vibrant.from(imageBuffer).getPalette();
    const swatches = Object.values(palette)
      .filter(Boolean)
      .sort((a, b) => b.population - a.population)
      .map((s) => ({
        hex: s.hex ?? null,
        lab: s.hex ? hexToLab(s.hex) : null,
      }));

    return {
      dominant_color:   swatches[0]     ?? { hex: null, lab: null },
      secondary_colors: swatches.slice(1, 3),
      _method:          "vibrant-fallback",
    };

  } catch (err) {
    // Graceful fallback — a difficult image should not crash ingestion.
    console.warn("[colorExtractor] Extraction failed, using null fallback:", err.message);
    return {
      dominant_color:   { hex: null, lab: null },
      secondary_colors: [],
    };
  }
}
