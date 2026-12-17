// One place for Claude calls (not a route). The key stays server-side in CLAUDE_API_KEY.
import Anthropic from "@anthropic-ai/sdk";

export class AIError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

export async function askClaude({ system, user, schema, maxTokens = 4000 }) {
  if (!process.env.CLAUDE_API_KEY) throw new AIError("AI isn't set up on this deployment.", 503);
  const client = new Anthropic({ apiKey: process.env.CLAUDE_API_KEY, timeout: 30_000, maxRetries: 1 });
  try {
    const msg = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: maxTokens,
      output_config: schema ? { effort: "low", format: { type: "json_schema", schema } } : { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: user }],
    });
    if (msg.stop_reason === "refusal") throw new AIError("The AI declined to answer.");
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
    if (!text) throw new AIError("The AI returned an empty answer. Try again.");
    if (!schema) return text;
    try { return JSON.parse(text); } catch { throw new AIError("The AI's answer was incomplete. Try again."); }
  } catch (err) {
    if (err instanceof AIError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new AIError("The AI key was rejected. Check CLAUDE_API_KEY.", 503);
    if (err instanceof Anthropic.RateLimitError) throw new AIError("Too many AI requests right now. Try again in a minute.", 429);
    if (err instanceof Anthropic.APIError) throw new AIError(`The AI service returned an error (${err.status ?? "network"}). Try again.`);
    throw new AIError("Something went wrong while asking the AI.", 500);
  }
}

// Simple per-user limit so a stolen login can't run up the AI bill.
const hits = new Map();
export function overLimit(user, max = 30, windowMs = 3600_000) {
  const now = Date.now();
  const list = (hits.get(user) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(user, list);
  return list.length > max;
}
