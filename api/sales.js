// /api/sales — data for the sales-team dashboard. Signed-in staff only (see _auth.js).
// GET   → { user, now, queue, pipeline, weeks, sellout, kpis, requests }
// PATCH { id, status } → changes the follow-up status of one visit request.
// Uses the Supabase secret key server-side; visitors can never read visit requests.
import { sessionUser } from "./_auth.js";
import { db, STATUSES, loadDashboard } from "./_sales-data.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const user = sessionUser(req);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  if (!process.env.SUPABASE_SECRET_KEY) return res.status(503).json({ error: "Database key missing on this deployment." });

  if (req.method === "PATCH") {
    let body = req.body;
    if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
    const id = Number(body?.id), status = body?.status;
    if (!Number.isInteger(id) || id <= 0 || !STATUSES.includes(status)) return res.status(400).json({ error: "Unknown request or status." });
    const r = await db(`visit_requests?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status }) });
    const rows = r.ok ? await r.json() : [];
    if (!rows.length) return res.status(404).json({ error: "Request not found." });
    return res.status(200).json({ id, status: rows[0].status });
  }
  if (req.method !== "GET") { res.setHeader("Allow", "GET, PATCH"); return res.status(405).json({ error: "Use GET." }); }

  try {
    const d = await loadDashboard();
    return res.status(200).json({ user, ...d, requests: d.requests.slice(0, 500) });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
