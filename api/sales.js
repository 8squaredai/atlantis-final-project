// /api/sales — data for the sales-team dashboard. Signed-in staff only (see _auth.js).
// GET   → { kpis, perDay, requests, availability }
// PATCH { id, status } → changes the follow-up status of one visit request.
// Uses the Supabase secret key server-side; visitors can never read visit requests.
import { sessionUser } from "./_auth.js";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://bfngqqkfqvxhpvsaytdn.supabase.co";
const STATUSES = ["new", "contacted", "booked", "visited", "lost"];
const db = (path, init = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: process.env.SUPABASE_SECRET_KEY, "Content-Type": "application/json", Accept: "application/json", ...(init.headers || {}) },
});

const DAY = 86400000;
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);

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
    const [reqRes, unitRes] = await Promise.all([
      db("visit_requests?select=id,created_at,name,email,phone,interest,preferred_day,unit_id,source,status,route,rule_id,assigned_to,agent_reason,routed_at&order=created_at.desc&limit=500"),
      db("units?select=id,floor,unit_type,status"),
    ]);
    if (!reqRes.ok || !unitRes.ok) return res.status(502).json({ error: "Couldn't load data from the database." });
    const requests = await reqRes.json(), units = await unitRes.json();

    const now = Date.now();
    const last7 = requests.filter((r) => now - Date.parse(r.created_at) < 7 * DAY);
    const prev7 = requests.filter((r) => { const a = now - Date.parse(r.created_at); return a >= 7 * DAY && a < 14 * DAY; });
    const routed = requests.filter((r) => r.route);
    const regular = units.filter((u) => u.floor <= 22);
    const open = regular.filter((u) => u.status === "available" || u.status === "last");

    // Requests per day, last 28 days, split by route.
    const perDay = [];
    for (let i = 27; i >= 0; i--) {
      const day = isoDay(now - i * DAY);
      const rows = requests.filter((r) => isoDay(r.created_at) === day);
      perDay.push({ day, priority: rows.filter((r) => r.route === "priority").length, standard: rows.filter((r) => r.route === "standard").length, unrouted: rows.filter((r) => !r.route).length });
    }

    // Availability and interest per layout pair.
    const PAIRS = [["01-03", ["01", "03"], "Open loft"], ["02-06", ["02", "06"], "1 bedroom (N/S)"], ["04-08", ["04", "08"], "1 bedroom (E/W)"], ["05-07", ["05", "07"], "2 bedrooms"]];
    const availability = PAIRS.map(([key, codes, label]) => ({
      key, label,
      available: open.filter((u) => codes.includes(u.unit_type)).length,
      total: regular.filter((u) => codes.includes(u.unit_type)).length,
      requests: requests.filter((r) => r.interest === key).length,
    }));
    availability.push({ key: "penthouse", label: "Penthouse (23–24)", available: null, total: units.filter((u) => u.floor >= 23).length, requests: requests.filter((r) => r.interest === "penthouse").length });

    return res.status(200).json({
      user,
      kpis: {
        requests7: last7.length, requestsPrev7: prev7.length,
        priorityShare: routed.length ? Math.round((routed.filter((r) => r.route === "priority").length / routed.length) * 100) : null,
        waiting: requests.filter((r) => r.status === "new").length,
        waitingPriority: requests.filter((r) => r.status === "new" && r.route === "priority").length,
        booked: requests.filter((r) => r.status === "booked" || r.status === "visited").length,
        available: open.length, availableOf: regular.length,
      },
      perDay, availability,
      requests: requests.slice(0, 200),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
