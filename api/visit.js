// POST /api/visit — "Book a visit".
// 1. Checks the form fields and saves the request in Supabase (secret key, server-side only).
// 2. Sends only the routing fields (no name or email) to the n8n visit agent, which reads the
//    visit-routing guide and answers with one of two hand-offs (priority R1 / standard R2).
// 3. Saves that decision on the same row, reads the stored row back and returns it to the page.
// If n8n is down, the request is still saved and the visitor gets a neutral confirmation.
const SUPABASE_URL = process.env.SUPABASE_URL || "https://bfngqqkfqvxhpvsaytdn.supabase.co";
const HEADER_NAME = "X-Webhook-Secret";
const INTERESTS = ["not-sure", "01-03", "02-06", "04-08", "05-07", "penthouse"];
const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday"];
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const UNIT = /^(0[2-9]|1\d|2[0-2])-0[1-8]$/;
const FALLBACK_STEP = "The sales team will contact you to confirm a time for your visit.";

const db = (path, init = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: process.env.SUPABASE_SECRET_KEY, "Content-Type": "application/json", Accept: "application/json", ...(init.headers || {}) },
});

// Best-effort limit per visitor: 5 requests per 10 minutes (per server instance).
const hits = new Map();
function tooMany(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now); hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 5;
}

const clean = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const publicRow = (r) => ({ id: r.id, route: r.route || null, assigned_to: r.assigned_to || null, next_step: r.next_step || FALLBACK_STEP, unit_id: r.unit_id || null, preferred_day: r.preferred_day || null });

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Use POST." }); }
  if (!process.env.SUPABASE_SECRET_KEY) return res.status(503).json({ error: "Booking isn't set up yet. Please call (787) 430-2828." });

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();
  if (tooMany(ip)) return res.status(429).json({ error: "Too many requests in a short time. Please call (787) 430-2828." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const v = {
    name: clean(body?.name, 120),
    email: clean(body?.email, 200).toLowerCase(),
    phone: clean(body?.phone, 40).replace(/[^\d+()\-.\s]/g, "") || null,
    interest: INTERESTS.includes(body?.interest) ? body.interest : "not-sure",
    preferred_day: DAYS.includes(body?.preferred_day) ? body.preferred_day : null,
    unit_id: UNIT.test(body?.unit_id || "") ? body.unit_id : null,
  };
  if (!v.name) return res.status(400).json({ error: "Please add your name." });
  if (!EMAIL.test(v.email)) return res.status(400).json({ error: "Please add a valid email address." });

  try {
    // Same person, same choice, within 2 minutes (a double click or a resend): return the first request.
    const since = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const dupQ = `visit_requests?select=*&email=eq.${encodeURIComponent(v.email)}&interest=eq.${v.interest}&created_at=gte.${since}&order=id.desc&limit=1`;
    const dup = await db(dupQ).then((r) => (r.ok ? r.json() : []));
    if (dup.length) return res.status(200).json({ ...publicRow(dup[0]), duplicate: true });

    let unitStatus = null;
    if (v.unit_id) {
      const u = await db(`units?select=status&id=eq.${v.unit_id}`).then((r) => (r.ok ? r.json() : []));
      unitStatus = u[0]?.status || null;
      if (!u.length) v.unit_id = null;
    }

    const ins = await db("visit_requests", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ ...v, source: "website" }) });
    if (!ins.ok) { console.error("insert", ins.status, await ins.text()); return res.status(502).json({ error: "Your request could not be saved. Please call (787) 430-2828." }); }
    const [row] = await ins.json();

    // Ask the n8n agent to route it. Only routing fields leave the server.
    let decision = null;
    if (process.env.N8N_WEBHOOK_URL && process.env.N8N_WEBHOOK_SECRET) {
      try {
        const r = await fetch(process.env.N8N_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", [HEADER_NAME]: process.env.N8N_WEBHOOK_SECRET },
          body: JSON.stringify({ request: { request_id: row.id, interest: v.interest, unit_id: v.unit_id, unit_status: unitStatus, preferred_day: v.preferred_day, phone_given: !!v.phone } }),
          signal: AbortSignal.timeout(40_000),
        });
        const d = await r.json().catch(() => null);
        const ok = r.ok && d && Number(d.request_id) === row.id &&
          ((d.route === "priority" && d.rule_id === "R1") || (d.route === "standard" && d.rule_id === "R2"));
        if (ok) decision = d; else console.warn("n8n", r.status, d);
      } catch (err) { console.warn("n8n unreachable", err?.name); }
    }

    if (decision) {
      // Save once: only a row that has no route yet is updated.
      const up = await db(`visit_requests?id=eq.${row.id}&route=is.null`, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          route: decision.route, rule_id: decision.rule_id,
          agent_reason: clean(decision.agent_reason, 400), assigned_to: clean(decision.assigned_to, 60),
          next_step: clean(decision.next_step, 300), guide_version: Number(decision.guide_version) || null,
          routed_at: new Date().toISOString(),
        }),
      });
      if (!up.ok) console.error("update", up.status, await up.text());
    }

    // Read the stored row back, so the page shows what is really in the database.
    const saved = await db(`visit_requests?select=*&id=eq.${row.id}`).then((r) => (r.ok ? r.json() : [row]));
    return res.status(200).json(publicRow(saved[0] || row));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong. Please call (787) 430-2828." });
  }
}
