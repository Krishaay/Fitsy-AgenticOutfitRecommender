import { GoogleGenAI } from "@google/genai";

const getVisionModel = () => {
  if (!process.env.VISION_MODEL) {
    throw new Error("VISION_MODEL environment variable is not set");
  }
  return process.env.VISION_MODEL;
};
const getVisionTimeout = () => parseInt(process.env.VISION_TIMEOUT_MS ?? "30000", 10);
const MAX_RETRIES     = 3;

// Gemini-structured response schema — ONLY semantic fields allowed.
// NO hex, NO Lab, NO numeric color values. Those come from colorExtractor.js.
const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    garment_type:          { type: "string",  description: "Specific garment type, e.g. denim_jacket, linen_shirt, chelsea_boots" },
    role: {
      type: "string",
      enum: ["top", "bottom", "shoes", "accessory", "outerwear", "one-piece"],
    },
    dominant_color_name:   { type: "string",  description: "Human-readable color name only, e.g. 'washed blue', 'sage green'. NO hex codes." },
    secondary_color_names: { type: "array",   items: { type: "string" } },
    pattern:               { type: "string",  description: "e.g. solid, striped, plaid, floral, geometric" },
    material:              { type: "string",  description: "Only if visually clear (e.g. denim, leather). Omit if uncertain.", nullable: true },
    style_tags:            { type: "array",   items: { type: "string" }, description: "e.g. casual, streetwear, formal, minimalist" },
    formality:             { type: "number",  description: "1 (very casual) to 5 (very formal)" },
    layer_position:        { type: "string",  enum: ["inner", "mid", "outer"], description: "inner=base layer, mid=over shirt, outer=over everything" },
    requires_inner_layer:  { type: "boolean", description: "True if this item needs something underneath (e.g. a jacket)" },
    max_bulk_underneath:   { type: "string",  enum: ["none", "light", "medium", "heavy"], nullable: true },
    temperature_min:       { type: "number",  description: "Min Celsius temperature this is appropriate for" },
    temperature_max:       { type: "number",  description: "Max Celsius temperature this is appropriate for" },
    confidence_overall:    { type: "number",  description: "0.0 to 1.0 overall confidence in this analysis" },
    low_confidence_fields: { type: "array",   items: { type: "string" }, description: "Field names you are less confident about" },
  },
  required: ["garment_type", "role"],
};

const SYSTEM_PROMPT = `You are a garment analysis model. Analyze the clothing item in the image.

CRITICAL RULES:
- dominant_color_name and secondary_color_names must be plain human-readable text ONLY (e.g. "washed blue", "off-white"). NEVER output hex codes, RGB values, or any numeric color data.
- material: only fill if the fabric is clearly identifiable from the image (e.g. denim, leather, knit). Set to null if uncertain — do NOT guess.
- role must be exactly one of: top, bottom, shoes, accessory, outerwear, one-piece
- layer_position: inner=base layers/t-shirts, mid=sweaters/blazers worn over a shirt, outer=jackets/coats worn over everything
- requires_inner_layer: true for jackets, coats, any outerwear that needs something underneath
- temperature_min/temperature_max: estimated Celsius range for comfort
- confidence_overall: your overall confidence (0.0–1.0)
- low_confidence_fields: list any field names where you are uncertain`;

let _ai = null;
function getAI() {
  if (!_ai) {
    if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
    _ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  }
  return _ai;
}

/**
 * Call Gemini Vision to extract semantic garment data from an image buffer.
 *
 * Retries up to MAX_RETRIES times on malformed/non-JSON responses or timeouts.
 * Throws on unrecoverable failure after all retries exhausted.
 *
 * Returns ONLY the fields in RESPONSE_SCHEMA — never numeric color data.
 *
 * @param {Buffer} imageBuffer
 * @param {string} mimeType - e.g. "image/jpeg"
 * @returns {Promise<object>} structured garment JSON
 * @throws {Error}
 */
export async function analyzeGarmentImage(imageBuffer, mimeType) {
  const ai = getAI();
  let lastError;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const base64Image = imageBuffer.toString("base64");

      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(
          () => reject(new Error(`Gemini Vision timed out after ${getVisionTimeout()}ms`)),
          getVisionTimeout()
        )
      );

      const callPromise = ai.models.generateContent({
        model: getVisionModel(),
        contents: [
          {
            parts: [
              { text: SYSTEM_PROMPT },
              { inlineData: { mimeType, data: base64Image } },
            ],
          },
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema:   RESPONSE_SCHEMA,
        },
      });

      const response = await Promise.race([callPromise, timeoutPromise]);

      // Extract text from response
      const text = response.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) throw new Error("Empty response body from Gemini Vision");

      // Parse and validate
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error(`Non-JSON response from Gemini Vision: ${text.slice(0, 300)}`);
      }

      if (!parsed.garment_type || !parsed.role) {
        throw new Error(`Gemini response missing required fields (garment_type, role). Got: ${JSON.stringify(parsed).slice(0, 300)}`);
      }

      return parsed;

    } catch (err) {
      lastError = err;
      console.warn(`[visionService] Attempt ${attempt}/${MAX_RETRIES} failed: ${err.message}`);
      if (attempt < MAX_RETRIES) {
        // Exponential backoff before retry
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  }

  throw new Error(`Gemini Vision failed after ${MAX_RETRIES} attempts: ${lastError?.message}`);
}
