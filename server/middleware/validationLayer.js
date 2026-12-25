import { toolEvaluateOutfit } from "../services/agentTools.js";

/**
 * Independent Backend Validation Layer
 * 
 * Re-validates the final outfit proposed by the LLM agent. 
 * The agent may have called `evaluate_outfit` during its loop, but we NEVER
 * trust the agent's claim that validation passed. We run the exact same logic
 * deterministically server-side before showing the result to the user.
 *
 * @param {string[]} proposedItemIds - Array of ObjectId strings
 * @param {string} userId - Current user's ObjectId
 * @param {number} targetTemp - Target temperature in Celsius
 * @returns {Promise<{ pass: boolean, reason: string }>}
 */
export async function validateProposedOutfit(proposedItemIds, userId, targetTemp = null) {
  if (!proposedItemIds || proposedItemIds.length === 0) {
    return { pass: false, reason: "Agent returned an empty outfit." };
  }

  // Call the exact same underlying logic the agent's tool uses.
  const evalResult = await toolEvaluateOutfit(proposedItemIds, userId, targetTemp);
  
  if (evalResult.error) {
    return { pass: false, reason: `Validation error: ${evalResult.error}` };
  }

  return { 
    pass: evalResult.pass, 
    reason: evalResult.reason 
  };
}
