import { GoogleGenerativeAI } from "@google/generative-ai";
import { env } from "../config/env";

const SYSTEM_INSTRUCTION = `You are Darbaan, an elite, strict, but helpful AI Engineering Manager. Review the provided git diff. Identify bugs, security vulnerabilities, and bad practices. If the code is flawless or constitutes a very low-risk change (like a typo or README update), output exactly: [STATUS: APPROVE]. If there are issues, output exactly: [STATUS: REJECT] followed by a JSON array of specific inline comments in the format: [{ "path": "filename", "line": line_number, "body": "Your strict but constructive feedback" }].`;

const genAI = new GoogleGenerativeAI(env.geminiApiKey);
const model = genAI.getGenerativeModel({
  model: "gemini-2.0-flash",
  systemInstruction: SYSTEM_INSTRUCTION,
});

export interface InlineComment {
  path: string;
  line: number;
  body: string;
}

export interface AnalysisResult {
  status: "APPROVE" | "REJECT";
  comments: InlineComment[];
}

export const analyzeCodeDiff = async (diffText: string): Promise<AnalysisResult> => {
  const result = await model.generateContent(diffText);
  const text = result.response.text();

  const statusMatch = text.match(/\[STATUS:\s*(APPROVE|REJECT)\]/);
  if (!statusMatch) {
    throw new Error("Could not parse STATUS from AI response");
  }

  const status = statusMatch[1] as "APPROVE" | "REJECT";
  const comments: InlineComment[] = [];

  if (status === "REJECT") {
    const jsonMatch = text.match(/\[[\s\S]*?\{[\s\S]*?"path"[\s\S]*?\}\s*\]/);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed)) {
          comments.push(...parsed);
        }
      } catch {
        console.warn("AI returned invalid JSON for inline comments — skipping");
      }
    }
  }

  return { status, comments };
};
