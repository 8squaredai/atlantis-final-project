// POST /api/sales-decide — a signed-in person approves or rejects the AI's proposal.
// { id, decision: "approved" | "rejected", accessKey?, action?, title?, body? }
// action lets the approver switch the AI's channel (email ↔ trello); the AI's choice stays in "action",
// the channel actually used is saved in "sent_action".
// Reject: nothing is sent; who/when is saved.
// Approve: the (optionally edited) draft runs through the course Action Lab (/api/actions):
//   email → the sales manager's test inbox, trello → a card on the team's board.
//   The lab access key is typed by the approver, forwarded once, never stored or logged.
// The proposal is "claimed" first (pending → sending), so a double click can't send twice.
import { randomUUID } from "node:crypto";
import { sessionUser } from "./_auth.js";
import { db } from "./_sales-data.js";

export const maxDuration = 60;
const ACTION_LAB = process.env.ACTION_LAB_URL || "https://northstar-action-lab-six.vercel.app";

async function lab(method, key, body) {
  try {
    const res = await fetch(`${ACTION_LAB}/api/actions`, {
      method,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(40000),
    });
    let data = {};
    try { data = await res.json(); } catch { /* keep empty */ }
    return { status: res.status, data };
  } catch {
    return { status: 599, data: {} };
  }
}

const patch = (id, where, fields) => db(`ai_proposals?id=eq.${id}${where}`, {
  method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify(fields),
}).then(async (r) => (r.ok ? r.json() : []));

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Use POST." }); }
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};

  const id = Number(body.id);
  const decision = body.decision;
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: "Unknown proposal." });
  if (!["approved", "rejected"].includes(decision)) return res.status(400).json({ error: "Choose Approve or Reject." });
  const now = new Date().toISOString();

  if (decision === "rejected") {
    const [row] = await patch(id, "&status=eq.pending", { status: "rejected", decided_by: user, decided_at: now, result: { sent: false, note: "Rejected: nothing was sent." } });
    if (!row) return res.status(409).json({ error: "This proposal was already decided." });
    return res.status(200).json({ state: "rejected", message: "Rejected. Nothing was sent.", proposal: row });
  }

  const key = typeof body.accessKey === "string" ? body.accessKey.trim() : "";
  if (key.length < 32 || key.length > 256) return res.status(400).json({ error: "Enter your lab access key to approve. Nothing was sent." });

  // Claim the proposal so a second click or tab can't send it again.
  const [p] = await patch(id, "&status=eq.pending", { status: "sending", decided_by: user, decided_at: now });
  if (!p) return res.status(409).json({ error: "This proposal was already decided." });
  const release = (msg, status) => patch(id, "&status=eq.sending", { status: "pending", decided_by: null, decided_at: null })
    .then(() => res.status(status).json({ error: msg }));

  // The person may edit the AI's draft before approving.
  const title = (typeof body.title === "string" ? body.title : p.title).replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  const draftBody = (typeof body.body === "string" ? body.body : p.body).trim();
  if (!title || !draftBody || draftBody.length > 4000) return release("Title and text can't be empty (text up to 4000 characters). Nothing was sent.", 400);
  const edited = title !== p.title || draftBody !== p.body;
  const action = ["email", "trello"].includes(body.action) ? body.action : p.action;

  // 1) Is the key accepted, and is this action set up in the lab?
  const who = await lab("GET", key);
  if (who.status >= 500 || !who.data?.integrations) return release("The action service isn't reachable. Nothing was sent.", 502);
  if (!who.data.authenticated) return release("Access key not accepted. Nothing was sent.", 401);
  if (!who.data.integrations[action]?.configured) return release(`The ${action} action isn't set up in the action lab. Nothing was sent.`, 503);

  // 2) Preview (gives the configured inbox and a snapshot), 3) execute with that snapshot.
  const prev = await lab("POST", key, { operation: "preview", action: action });
  if (prev.status !== 200 || !prev.data?.snapshot) return release(prev.data?.message || "The action service couldn't prepare the action. Nothing was sent.", 502);
  const stamp = now.replace("T", " ").slice(0, 16) + " UTC";
  const text = `${draftBody}\n\n—\nApproved by ${user} on ${stamp} in the Atlantis sales dashboard (AI-drafted${edited ? ", edited" : ""}, human-approved). Proposal #${id}.`;
  const draft = action === "email" ? { to: prev.data.defaults?.to, subject: title, body: text } : { title, description: text };
  if (action === "email" && !draft.to) return release("No email address is set up in the action lab. Nothing was sent.", 503);

  const run = await lab("POST", key, { operation: "execute", action: action, requestId: randomUUID(), confirmed: true, snapshot: prev.data.snapshot, draft });
  const ok = run.status === 200 && ["accepted", "verified"].includes(run.data?.state);
  const result = { sent: ok, state: run.data?.state || "unknown", id: run.data?.id ?? null, url: run.data?.url ?? null, message: run.data?.message || null };

  // 4) Record the outcome (also when the action failed).
  const [row] = await patch(id, "&status=eq.sending", { status: ok ? "approved" : "failed", edited, sent_action: action, sent_title: title, sent_body: text, result });
  return res.status(ok ? 200 : 502).json({
    state: ok ? "approved" : "failed",
    message: ok
      ? (action === "email" ? "Approved. The email was accepted for delivery." : "Approved. The Trello card was created.")
      : (run.data?.message || "The action did not go through."),
    result,
    proposal: row || null,
  });
}
