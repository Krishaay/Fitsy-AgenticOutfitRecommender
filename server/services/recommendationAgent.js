import { GoogleGenAI } from "@google/genai";
import {
  toolSearchWardrobe,
  toolGetItemDetails,
  toolEvaluateOutfit
} from "./agentTools.js";
import { LAYERING_COLD_TOLERANCE_C } from "../config/config.js";

// Tool declarations in generic format
const agentTools = [
  {
    name: "search_wardrobe",
    description: "Search the wardrobe for items matching constraints.",
    parameters: {
      type: "object",
      properties: {
        roles: { type: "array", items: { type: "string" }, description: "e.g. ['top', 'bottom']" },
        targetTemperature: { type: "number", description: "Target temperature in Celsius" },
        targetFormality: { type: "number", description: "1-5 scale" },
        excludeIds: { type: "array", items: { type: "string" } },
        anchorItemId: { type: "string", description: "ID of an item already chosen. Results are ranked by how well their color and formality go with it." },
        freeTextQuery: { type: "string", description: "Semantic search query" }
      }
    }
  },
  {
    name: "get_item_details",
    description: "Get full details of a specific item.",
    parameters: {
      type: "object",
      properties: {
        itemId: { type: "string" }
      },
      required: ["itemId"]
    }
  },
  {
    name: "evaluate_outfit",
    description: "Check if a proposed combination of item IDs is valid, has the required roles, and fits the weather.",
    parameters: {
      type: "object",
      properties: {
        itemIds: { type: "array", items: { type: "string" } },
        targetTemp: { type: "number", nullable: true }
      },
      required: ["itemIds"]
    }
  }
];

export class RateLimitExhaustedError extends Error {
  constructor(message, retryAfter = 30) {
    super(message);
    this.name = "RateLimitExhaustedError";
    this.statusCode = 503;
    this.retryAfter = retryAfter;
  }
}

function isDailyQuotaError(error) {
  const msg = (error?.message || "").toLowerCase();
  const detailsStr = JSON.stringify(error?.errorDetails || error?.details || "").toLowerCase();
  const combined = `${msg} ${detailsStr}`;
  return (
    combined.includes("perday") ||
    combined.includes("per day") ||
    combined.includes("daily") ||
    combined.includes("freetierlimitperday") ||
    combined.includes("day_limit")
  );
}

function is429Error(error) {
  if (error?.status === 429 || error?.statusCode === 429) return true;
  const msg = (error?.message || "").toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota exceeded") ||
    msg.includes("rate limit")
  );
}

function parseRetryDelayMs(error, attempt) {
  const details = error?.errorDetails || error?.details;
  if (Array.isArray(details)) {
    for (const d of details) {
      if (d.retryDelay) {
        const m = String(d.retryDelay).match(/^([0-9.]+)\s*s?$/i);
        if (m) return Math.ceil(parseFloat(m[1]) * 1000);
      }
    }
  }

  const headerVal = error?.response?.headers?.get?.("retry-after") || error?.headers?.["retry-after"];
  if (headerVal) {
    const parsed = parseFloat(headerVal);
    if (!isNaN(parsed) && parsed > 0) return Math.ceil(parsed * 1000);
  }

  const msg = error?.message || "";
  const match = msg.match(/retry\s+(?:after|in)\s+([0-9.]+)\s*s/i) || msg.match(/retrydelay["':\s]+([0-9.]+)\s*s/i);
  if (match) {
    const s = parseFloat(match[1]);
    if (!isNaN(s) && s > 0) return Math.ceil(s * 1000);
  }

  const baseMs = 1000 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 200);
  return Math.min(baseMs + jitter, 10000);
}

// Abstracted LLM Call
async function callLLM(messages, tools) {
  const provider = process.env.AGENT_PROVIDER || "gemini";
  const modelName = process.env.AGENT_MODEL;
  if (!modelName) {
    throw new Error("AGENT_MODEL environment variable is not set");
  }
  console.log(`[AGENT] Handling call with provider: ${provider}, model: ${modelName}`);

  if (provider === "gemini") {
    if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    
    // Convert generic messages array to Gemini format
    const contents = messages.map(msg => {
      if (msg.role === "system") {
        return { role: "user", parts: [{ text: `SYSTEM INSTRUCTION: ${msg.content}` }] };
      }
      if (msg.role === "assistant") {
        if (msg._geminiRawParts) {
          return { role: "model", parts: msg._geminiRawParts };
        }
        // Fallback for cases without _geminiRawParts
        if (msg.toolCalls) {
          return {
            role: "model",
            parts: msg.toolCalls.map(tc => ({
              functionCall: { name: tc.name, args: JSON.parse(tc.arguments) }
            }))
          };
        }
        return { role: "model", parts: [{ text: msg.content || "" }] };
      }
      if (msg.role === "tool") {
        return {
          role: "user",
          parts: [{
            functionResponse: {
              name: msg.name,
              response: { result: msg.content }
            }
          }]
        };
      }
      return { role: "user", parts: [{ text: msg.content }] };
    });

    const MAX_RETRIES = 3;
    let lastRetryDelaySec = 30;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            tools: [{ functionDeclarations: tools || [] }]
          }
        });

        const functionCalls = response.functionCalls;
        if (functionCalls && functionCalls.length > 0) {
          return {
            role: "assistant",
            _geminiRawParts: response.candidates[0].content.parts, // Gemini-specific; keep for replay fidelity
            toolCalls: functionCalls.map(fc => ({
              id: `call_${Math.random().toString(36).substring(7)}`,
              name: fc.name,
              arguments: JSON.stringify(fc.args)
            }))
          };
        }

        const text = response.text || "";
        return { role: "assistant", content: text, _geminiRawParts: response.candidates[0].content.parts };

      } catch (err) {
        if (is429Error(err)) {
          if (isDailyQuotaError(err)) {
            console.warn("[AGENT] Daily quota limit reached — not retrying per-minute backoff.");
            throw err;
          }

          const delayMs = parseRetryDelayMs(err, attempt);
          lastRetryDelaySec = Math.max(1, Math.ceil(delayMs / 1000));

          if (attempt < MAX_RETRIES) {
            console.warn(`[AGENT] 429 rate limit encountered. Retrying in ${delayMs}ms (retry ${attempt + 1}/${MAX_RETRIES})...`);
            await new Promise(r => setTimeout(r, delayMs));
            continue;
          } else {
            console.error(`[AGENT] 429 retries exhausted after ${MAX_RETRIES} attempts.`);
            throw new RateLimitExhaustedError(`Rate limit retries exhausted: ${err.message}`, lastRetryDelaySec);
          }
        }
        throw err;
      }
    }

  } else if (provider === "openai") {
    // Placeholder for OpenAI implementation if switched later
    throw new Error("OpenAI provider not yet fully implemented in callLLM adapter");
  } else {
    throw new Error(`Unsupported AGENT_PROVIDER: ${provider}`);
  }
}

/**
 * Executes the tool call logic
 */
async function executeToolCall(toolCall, userId) {
  const { name, arguments: argsJson } = toolCall;
  let args;
  try {
    args = JSON.parse(argsJson);
    console.log(`[AGENT] Executing tool: ${name} with args:`, args);
  } catch (err) {
    return { error: `Malformed arguments for tool ${name}: ${err.message}` };
  }
  
  if (name === "search_wardrobe") {
    return await toolSearchWardrobe(args, userId);
  } else if (name === "get_item_details") {
    return await toolGetItemDetails(args.itemId, userId);
  } else if (name === "evaluate_outfit") {
    return await toolEvaluateOutfit(args.itemIds, userId, args.targetTemp);
  } else {
    return { error: `Unknown tool: ${name}` };
  }
}

/**
 * Main Agent Loop
 * Capped at 5 iterations.
 */
export async function generateAgentRecommendation(occasion, weather, userId, targetTemp, rejectionReason = null) {
  const messages = [
    {
      role: "system",
      content: `You are the Fitsy outfit recommendation agent. Your goal is to curate a perfect outfit for the user's occasion and weather.
1. The target temperature for the weather is ${targetTemp}°C. Use this when searching for items and evaluating outfits.
2. Use search_wardrobe to find candidate items. DO NOT repeat near-identical searches. Choose the main piece first (a top or one-piece). Then pass its ID as anchorItemId when you search for bottoms, shoes, outerwear and accessories, so their colors match it.
3. You MUST call evaluate_outfit on your final candidate set before answering. Do not provide a final answer until evaluate_outfit returns a success for your chosen IDs.
4. Do NOT invent item IDs. You can only recommend IDs that were returned by search_wardrobe.
5. If you cannot find a complete, valid outfit after searching, explain the gap honestly. Do NOT hallucinate items to fill the gap.
6. If role-specific searches with the temperature come back empty, retry at most twice, then report the gap using that information. Don’t keep varying keywords.
   Search results may list excluded_by_temperature: items the user OWNS that don't suit ${targetTemp}°C. Never say the user lacks such an item, and never put it in the outfit. If the user asked for it, say they own it, give its temperature range, and recommend an outfit without it.
7. You MUST ALWAYS conclude your final response with a JSON block at the very end in exactly this format:
\`\`\`json
{
  "item_ids": ["id1", "id2"],
  "explanation": "Why you chose these items..."
}
\`\`\`
When no valid outfit exists in the wardrobe (e.g. missing required items, incompatible weather), you MUST return item_ids: [] plus an honest explanation of what is missing:
\`\`\`json
{
  "item_ids": [],
  "explanation": "Honest explanation of what is missing (e.g. no shoes in the wardrobe)..."
}
\`\`\`

Outfit rules, which evaluate_outfit enforces:
- A top and a bottom, or a one-piece, and always shoes.
- Never more than one bottom, pair of shoes or one-piece.
- Two tops only for layering: one with layer_position "inner" and one with "mid". Never three.
- Outerwear must cover the target temperature exactly.
- Shoes and accessories have no temperature limit. Still prefer ones that make sense for the weather (for example, boots over sandals in the cold, and no wool scarf in summer).
- Other items may be up to ${LAYERING_COLD_TOLERANCE_C}°C too warm for the weather ONLY if the outfit includes outerwear covering the target temperature. So in cold weather, search for outerwear too.
- Nothing may have a maximum below the target temperature.`
    },
    {
      role: "user",
      content: `I need an outfit for: ${occasion}. The temperature is ${targetTemp}°C. Please search my wardrobe and recommend a full valid outfit using this exact temperature for filtering and evaluation.`
    }
  ];

  if (rejectionReason) {
    messages.push({
      role: "user",
      content: `Your previous outfit was rejected: ${rejectionReason} Choose a different combination that fixes this, or return item_ids: [] if none exists.`
    });
  }

  const MAX_ITERATIONS = 7;
  // Track ALL item-ID sets ever passed to evaluate_outfit this loop (compared as sets).
  const evaluatedIdSets = new Set();
  const setToKey = (ids) => JSON.stringify([...new Set((ids || []).map(String))].sort());

  const extractJsonBlock = (text) => {
    if (!text) return null;
    const match = text.match(/```json\s*([\s\S]*?)\s*```/);
    if (!match) return null;
    try {
      return JSON.parse(match[1]);
    } catch {
      return null;
    }
  };

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const responseMsg = await callLLM(messages, agentTools);
    messages.push(responseMsg);

    if (responseMsg.toolCalls) {
      // Execute all tool calls
      for (const tc of responseMsg.toolCalls) {
        if (tc.name === "evaluate_outfit") {
          try {
            const parsedArgs = JSON.parse(tc.arguments);
            if (Array.isArray(parsedArgs.itemIds)) {
              evaluatedIdSets.add(setToKey(parsedArgs.itemIds));
            }
          } catch {}
        }
        const result = await executeToolCall(tc, userId);
        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          name: tc.name,
          content: result // object, adapter stringifies or formats it
        });
      }
    } else {
      // Agent provided final text response
      let content = responseMsg.content;
      let parsed = extractJsonBlock(content);

      if (!parsed) {
        // Do one corrective turn
        console.log("[AGENT] No valid JSON block found. Attempting one corrective turn...");
        messages.push({ role: "user", content: "Reply again with only the JSON block" });
        const retryMsg = await callLLM(messages, agentTools);
        messages.push(retryMsg);
        content = retryMsg.content;
        parsed = extractJsonBlock(content);

        if (!parsed) {
          return {
            success: false,
            code: "MALFORMED_RESPONSE",
            reason: "Agent failed to provide a valid JSON block after corrective turn",
            raw_response: content
          };
        }
      }

      // We have a parsed JSON block (either initially or from the corrective retry)
      const finalItemIds = Array.isArray(parsed.item_ids) ? parsed.item_ids : [];
      const explanation = parsed.explanation || content;

      // Never return success: true with an empty list
      if (finalItemIds.length === 0) {
        return {
          success: false,
          code: "NO_VALID_OUTFIT",
          reason: explanation,
          explanation: explanation
        };
      }

      // Warn only when the final IDs are non-empty and match none of the evaluated sets (compare as sets)
      const finalKey = setToKey(finalItemIds);
      if (finalItemIds.length > 0 && !evaluatedIdSets.has(finalKey)) {
        console.warn(
          `[AGENT WARNING] Final answer item IDs were NOT passed through evaluate_outfit in this loop. ` +
          `Final IDs: [${finalItemIds.join(", ")}]. ` +
          `Evaluated sets: ${[...evaluatedIdSets].join(" | ") || "(none)"}`
        );
      }

      return {
        success: true,
        item_ids: finalItemIds,
        explanation: explanation
      };
    }
  }

  // Exhausted iterations without returning
  return { 
    success: false, 
    code: "NO_VALID_OUTFIT",
    reason: `Agent exhausted tool call cap (${MAX_ITERATIONS} iterations) without finding a valid outfit.`, 
    explanation: `Agent exhausted tool call cap (${MAX_ITERATIONS} iterations) without finding a valid outfit.`,
    partial_items: [] 
  };
}
