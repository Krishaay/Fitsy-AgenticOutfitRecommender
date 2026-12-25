import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.error("GEMINI_API_KEY is not set");
    process.exit(1);
  }

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  const models = await ai.models.list();

  for await (const m of models) {
    if (m.supportedActions && m.supportedActions.includes("generateContent")) {
      console.log(m.name.replace(/^models\//, ""));
    }
  }
}

main().catch((err) => {
  console.error("Error listing models:", err.message);
  process.exit(1);
});
