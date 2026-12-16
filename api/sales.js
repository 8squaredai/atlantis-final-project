// /api/sales — data for the sales-team dashboard. Signed-in staff only (see _auth.js).
// GET   → { user, now, queue, pipeline, weeks, sellout, kpis, requests }
// PATCH { id, status } → changes the follow-up status of one visit request.
// Uses the Supabase secret key server-side; visitors can never read visit requests.
import { sessionUser } from "./_auth.js";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://bfngqqkfqvxhpvsaytdn.supabase.co";
const STATUSES = ["new", "contacted", "booked", "visited", "lost"];
const DAY = 86400000, WEEKS = 8;
const LAYOUTS = [
  ["05-07", ["05", "07"], "2-bedroom corners (05 / 07)"],
  ["01-03", ["01", "03"], "Open lofts (01 / 03)"],
  ["04-08", ["04", "08"], "1-bedroom, east & west (04 / 08)"],
  ["02-06", ["02", "06"], "1-bedroom, north & south (02 / 06)"],
];

const db = (path, init = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: process.env.SUPABASE_SECRET_KEY, "Content-Type": "application/json", Accept: "application/json", ...(init.headers || {}) },
});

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
      db("visit_requests?select=id,created_at,name,email,phone,interest,preferred_day,unit_id,source,status,route,rule_id,assigned_to,agent_reason,next_step&order=created_at.desc&limit=1000"),
      db("units?select=id,floor,unit_type,status"),
    ]);
    if (!reqRes.ok || !unitRes.ok) return res.status(502).json({ error: "Couldn't load data from the database." });
    const requests = await reqRes.json(), units = await unitRes.json();
    const now = Date.now(), age = (r) => now - Date.parse(r.created_at);

    // Who to call now: priority requests nobody has contacted yet, oldest first.
    const queue = requests.filter((r) => r.route === "priority" && r.status === "new")
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
      .map(({ id, created_at, name, phone, email, interest, unit_id, preferred_day }) => ({ id, created_at, name, phone, email, interest, unit_id, preferred_day }));

    // Pipeline: how many requests are at each stage.
    const pipeline = STATUSES.map((s) => ({ status: s, count: requests.filter((r) => r.status === s).length }));

    // Requests per week, last 8 weeks (week 8 = the 7 days up to now).
    const weeks = [];
    for (let w = WEEKS - 1; w >= 0; w--) {
      const rows = requests.filter((r) => age(r) >= w * 7 * DAY && age(r) < (w + 1) * 7 * DAY);
      weeks.push({
        start: new Date(now - (w + 1) * 7 * DAY + DAY).toISOString().slice(0, 10),
        end: new Date(now - w * 7 * DAY).toISOString().slice(0, 10),
        total: rows.length,
        priority: rows.filter((r) => r.route === "priority").length,
        current: w === 0,
      });
    }

    // What sells out first: requests in the last 8 weeks per residence still available (floors 2–22).
    const recent = requests.filter((r) => age(r) < WEEKS * 7 * DAY);
    const open = units.filter((u) => u.floor <= 22 && (u.status === "available" || u.status === "last"));
    const sellout = LAYOUTS.map(([key, codes, label]) => {
      const available = open.filter((u) => codes.includes(u.unit_type)).length;
      const n = recent.filter((r) => r.interest === key).length;
      return { key, label, requests: n, available, ratio: available ? Math.round((n / available) * 10) / 10 : null };
    }).sort((a, b) => (b.ratio ?? Infinity) - (a.ratio ?? Infinity));
    const penthouse = { requests: recent.filter((r) => r.interest === "penthouse").length, residences: units.filter((u) => u.floor >= 23).length };

    const last7 = weeks[WEEKS - 1].total;
    const avgPrev = Math.round((weeks.slice(0, -1).reduce((s, w) => s + w.total, 0) / (WEEKS - 1)) * 10) / 10;

    return res.status(200).json({
      user, now: new Date(now).toISOString(),
      queue, pipeline, weeks, sellout, penthouse,
      kpis: {
        waiting: requests.filter((r) => r.status === "new").length,
        requests7: last7, avgPrevWeek: avgPrev,
        available: open.length, availableOf: units.filter((u) => u.floor <= 22).length,
      },
      requests: requests.slice(0, 500),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
