import fs from "fs";
import { extractColors } from "./utils/colorExtractor.js";

async function test() {
  const buffer = fs.readFileSync("D:\\WebDev\\Praktic\\Fitsy\\.venv\\Lib\\site-packages\\sklearn\\datasets\\images\\flower.jpg");
  const result = await extractColors(buffer);
  console.log(JSON.stringify(result, null, 2));
}

test();
