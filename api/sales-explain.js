// POST /api/sales-explain — "Explain with AI" on the sales dashboard. Signed-in staff only.
// The server computes the figures itself (never trusts numbers from the browser) and sends Claude
// only aggregates: no names, phone numbers or emails.
import { sessionUser } from "./_auth.js";
import { loadDashboard, figures } from "./_sales-data.js";
import { askClaude, AIError, overLimit } from "./_claude.js";

export const maxDuration = 60;

const SYSTEM = `You explain the Atlantis condo sales dashboard to the sales manager.
Use only the figures provided and keep their units. Never invent numbers.
Write at most three short sentences in plain text (no Markdown, no lists):
1. what changed this week compared with the previous 7-week average, and where demand is strongest;
2. one possible reason, starting with "Hypothesis:";
3. one concrete thing the team could check, starting with "Check:".`;

const cache = new Map(); // same figures → same answer for 10 minutes (per warm instance)

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Use POST." }); }

  let fig;
  try { fig = figures(await loadDashboard()); }
  catch { return res.status(502).json({ error: "Couldn't load the figures from the database." }); }

  const key = JSON.stringify(fig);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 600_000) return res.status(200).json(hit.out);
  if (overLimit(user)) return res.status(429).json({ error: "AI limit reached for this hour. Try again later." });

  try {
    const explanation = await askClaude({ system: SYSTEM, user: `Dashboard figures (JSON):\n${JSON.stringify(fig, null, 2)}` });
    const out = { explanation, figures: fig };
    cache.set(key, { at: Date.now(), out });
    return res.status(200).json(out);
  } catch (err) {
    const status = err instanceof AIError ? err.status : 500;
    return res.status(status).json({ error: err.message || "Something went wrong." });
  }
}
