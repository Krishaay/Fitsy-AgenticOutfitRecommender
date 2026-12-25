import OutfitHistory from "../models/OutfitHistory.js";
import WardrobeItem from "../models/WardrobeItem.js";
import { findWardrobeGap, isMissingRequiredPiece } from "../services/agentTools.js";
import { generateAgentRecommendation, RateLimitExhaustedError } from "../services/recommendationAgent.js";
import { validateProposedOutfit } from "../middleware/validationLayer.js";

// Temperature resolution order:
//   1. req.body.temperature  – explicit numeric °C from the new frontend field.
//      Valid range: -30 to 50 (inclusive). Out-of-range → 400.
//   2. req.body.weather string – keyword ("hot"/"cold") or embedded number.
//      This path is kept for backward compatibility with any client that omits temperature.
// The resolved value is passed to both the agent and validateProposedOutfit.

function resolveTargetTemp(temperature, weather) {
  // Branch 1: explicit numeric temperature field
  if (temperature !== undefined && temperature !== null && temperature !== "") {
    const parsed = parseFloat(temperature);
    if (!isFinite(parsed)) {
      return { error: "temperature must be a finite number." };
    }
    if (parsed < -30 || parsed > 50) {
      return { error: `temperature ${parsed}°C is out of range (-30 to 50).` };
    }
    return { targetTemp: parsed };
  }

  // Branch 2: fall back to weather string
  if (!weather) return { targetTemp: 20 };

  const wLower = String(weather).toLowerCase();
  const embedded = parseFloat(weather);
  if (!isNaN(embedded) && isFinite(embedded)) {
    return { targetTemp: embedded };
  }
  if (wLower.includes("hot"))  return { targetTemp: 30 };
  if (wLower.includes("cold")) return { targetTemp: 5 };
  return { targetTemp: 20 };
}

export const generateRecommendation = async (req, res) => {
  try {
    const userId = req.user._id;
    const { occasion, weather, temperature } = req.body;

    if (!occasion || !weather) {
      return res.status(400).json({ message: "Occasion and weather required" });
    }

    const resolved = resolveTargetTemp(temperature, weather);
    if (resolved.error) {
      return res.status(400).json({ message: resolved.error });
    }
    const { targetTemp } = resolved;

    console.log(`[Recommend] targetTemp resolved to ${targetTemp}°C (temperature=${temperature}, weather=${weather})`);

    // Ask the agent, check its answer server-side, and give it one chance to
    // correct a rejected outfit.
    const loadWardrobe = () => WardrobeItem.find({ user: userId, available: true }).lean();
    const describeGap = async () => findWardrobeGap(await loadWardrobe(), targetTemp);

    const noOutfit = async (reason) =>
      res.status(400).json({
        code: "NO_VALID_OUTFIT",
        reason,
        explanation: reason,
        missingPiece: isMissingRequiredPiece(await loadWardrobe())
      });

    let rejectionReason = null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      const agentResult = await generateAgentRecommendation(occasion, weather, userId.toString(), targetTemp, rejectionReason);

      if (!agentResult.success) {
        if (agentResult.code === "NO_VALID_OUTFIT") {
          return noOutfit((await describeGap()) || agentResult.explanation);
        }
        if (agentResult.code === "MALFORMED_RESPONSE") {
          return res.status(502).json({
            code: "MALFORMED_RESPONSE",
            message: "Agent returned a malformed response",
            reason: agentResult.reason
          });
        }
        return res.status(400).json({
          message: "Agent failed to generate a valid outfit",
          reason: agentResult.reason
        });
      }

      const { item_ids, explanation } = agentResult;

      // Re-execute checks server-side independently of the agent
      const validation = await validateProposedOutfit(item_ids, userId.toString(), targetTemp);

      if (!validation.pass) {
        console.warn(`[Recommend] Attempt ${attempt} rejected: ${validation.reason}`);
        // Retrying can't help if the wardrobe is missing something
        const gap = await describeGap();
        if (gap || attempt === 2) {
          return noOutfit(gap || "Couldn't put together a suitable outfit this time. Please try again.");
        }
        rejectionReason = validation.reason;
        continue;
      }

      // Save to History (Using flexible array schema)
      const historyDoc = await OutfitHistory.create({
        user: userId,
        item_ids,
        occasion,
        explanation
      });

      // Populate for frontend
      const populated = await historyDoc.populate("item_ids");

      return res.json({
        outfit: {
          items: populated.item_ids, // array of full item docs
        },
        explanation: explanation
      });
    }

  } catch (error) {
    console.error("Recommendation Error:", error);

    // HTTP 503 with Retry-After if rate limits are exhausted
    if (
      error instanceof RateLimitExhaustedError ||
      error.statusCode === 503 ||
      error.status === 429 ||
      error.retryAfter
    ) {
      const retryAfter = error.retryAfter || 30;
      res.set("Retry-After", String(retryAfter));
      return res.status(503).json({
        message: "Recommendation service temporarily unavailable",
        retryAfter
      });
    }

    res.status(500).json({ message: error.message || "Internal server error" });
  }
};