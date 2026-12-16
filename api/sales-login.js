// POST /api/sales-login { username, password } → sets the session cookie.
// DELETE /api/sales-login → signs out. GET → { user } if signed in.
import { configured, safeEqual, sessionCookie, clearCookie, sessionUser } from "./_auth.js";

// Slow down guessing: 5 failed attempts per 15 minutes per visitor (per server instance).
const fails = new Map();
const blocked = (ip) => (fails.get(ip) || []).filter((t) => Date.now() - t < 15 * 60 * 1000).length >= 5;
const fail = (ip) => { fails.set(ip, [...(fails.get(ip) || []), Date.now()].slice(-10)); if (fails.size > 5000) fails.clear(); };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "GET") return res.status(200).json({ user: sessionUser(req) });
  if (req.method === "DELETE") { res.setHeader("Set-Cookie", clearCookie); return res.status(200).json({ ok: true }); }
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST, DELETE"); return res.status(405).json({ error: "Use POST." }); }
  if (!configured()) return res.status(503).json({ error: "Sales login isn't set up on this deployment." });

  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();
  if (blocked(ip)) return res.status(429).json({ error: "Too many failed attempts. Try again in 15 minutes." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  const user = String(body?.username || "").trim(), pass = String(body?.password || "");
  // Check both, always, so a wrong username takes as long as a wrong password.
  const okUser = safeEqual(user, process.env.SALES_USERNAME), okPass = safeEqual(pass, process.env.SALES_PASSWORD);
  if (!(okUser && okPass)) { fail(ip); return res.status(401).json({ error: "Wrong username or password." }); }

  res.setHeader("Set-Cookie", sessionCookie(user, req));
  return res.status(200).json({ user });
}
