// /api/sales-propose — "AI proposes, you approve". Signed-in staff only.
// GET  → { signals, pending, history }: what the fixed rules found, the open proposal, past decisions.
// POST → fixed rules decide IF there is something to act on; Claude picks ONE action (email or Trello)
//        and drafts it. The draft is saved as "pending". Nothing is sent here: only /api/sales-decide
//        sends, after a person approves.
import { sessionUser } from "./_auth.js";
import { db, loadDashboard, signals } from "./_sales-data.js";
import { askClaude, AIError, overLimit } from "./_claude.js";

export const maxDuration = 60;

const SYSTEM = `You propose ONE follow-up action for the Atlantis condo sales team (a class project with sample data).
You get the alerts that fixed rules found. Pick the alert that matters most for sales today and ONE action:
- "trello": a task card on the sales team's Trello board. Use it when someone has to DO something (call visitors, clear a backlog).
- "email": an email to the sales manager. Use it to INFORM or ask for a decision (demand, pricing, marketing).
Write the draft in plain English for the sales team: say what happened using only the facts given (keep the numbers exactly),
give one possible reason labelled "Hypothesis:" if useful, and end with one concrete next step.
Never invent numbers, never include phone numbers or email addresses, plain text only (no Markdown).
Title under 90 characters, body under 900 characters.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["signal", "action", "why", "title", "body"],
  properties: {
    signal: { type: "string", description: "The id of the alert you act on." },
    action: { type: "string", enum: ["email", "trello"] },
    why: { type: "string", description: "One sentence: why this alert and this action." },
    title: { type: "string", description: "Email subject or Trello card title." },
    body: { type: "string", description: "Email text or Trello card description." },
  },
};

const FIELDS = "id,created_at,created_by,action,why,title,body,status,decided_by,decided_at,edited,sent_action,sent_title,sent_body,result,signals";

async function openAndHistory() {
  const [p, h] = await Promise.all([
    db(`ai_proposals?select=${FIELDS}&status=in.(pending,sending)&order=created_at.desc&limit=1`),
    db(`ai_proposals?select=${FIELDS}&status=in.(approved,rejected,failed)&order=decided_at.desc&limit=6`),
  ]);
  if (!p.ok || !h.ok) throw new Error("database");
  return { pending: (await p.json())[0] || null, history: await h.json() };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in." });

  let d, state;
  try { [d, state] = await Promise.all([loadDashboard(), openAndHistory()]); }
  catch { return res.status(502).json({ error: "Couldn't load data from the database." }); }
  const found = signals(d);

  if (req.method === "GET") return res.status(200).json({ signals: found, ...state });
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Use GET or POST." }); }

  if (state.pending) return res.status(409).json({ error: "Approve or reject the open proposal first.", signals: found, ...state });
  if (!found.length) return res.status(200).json({ signals: found, ...state, message: "No rule is triggered right now, so there is nothing to propose." });
  if (overLimit(user)) return res.status(429).json({ error: "AI limit reached for this hour. Try again later." });

  let p;
  try { p = await askClaude({ system: SYSTEM, schema: SCHEMA, user: `Alerts found by the rules (JSON):\n${JSON.stringify(found, null, 2)}` }); }
  catch (err) { return res.status(err instanceof AIError ? err.status : 500).json({ error: err.message }); }

  const signal = found.find((s) => s.id === p.signal);
  const title = String(p.title || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  const body = String(p.body || "").trim().slice(0, 4000);
  if (!signal || !["email", "trello"].includes(p.action) || !title || !body) return res.status(502).json({ error: "The AI's proposal was incomplete. Try again." });

  const ins = await db("ai_proposals", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ created_by: user, signals: { chosen: signal, all: found.map((s) => s.id) }, action: p.action, why: String(p.why || "").slice(0, 300), title, body }),
  });
  if (!ins.ok) return res.status(502).json({ error: "Couldn't save the proposal." });
  const [pending] = await ins.json();
  return res.status(201).json({ signals: found, pending, history: state.history });
}
