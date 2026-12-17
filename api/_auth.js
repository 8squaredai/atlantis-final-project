// Sales-team login helpers (not a route: files starting with "_" are not served).
// Username, password and the signing secret come from env vars SALES_USERNAME, SALES_PASSWORD,
// SALES_SESSION_SECRET. The session is a signed, HttpOnly cookie that expires after 8 hours.
import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "atl_sales";
const HOURS = 8;

const secret = () => process.env.SALES_SESSION_SECRET || "";
const sign = (payload) => createHmac("sha256", secret()).update(payload).digest("base64url");

export function configured() {
  return !!(process.env.SALES_USERNAME && process.env.SALES_PASSWORD && secret().length >= 32);
}

// Compare without leaking timing information.
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function sessionCookie(user, req) {
  const exp = Date.now() + HOURS * 3600 * 1000;
  const payload = `${Buffer.from(user).toString("base64url")}.${exp}`;
  const secure = /localhost|127\.0\.0\.1/.test(req.headers.host || "") ? "" : "; Secure";
  return `${COOKIE}=${payload}.${sign(payload)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${HOURS * 3600}${secure}`;
}

export const clearCookie = `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;

// Returns the signed-in username, or null.
export function sessionUser(req) {
  if (!configured()) return null;
  const raw = String(req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [u, exp, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!u || !exp || !sig || !safeEqual(sig, sign(`${u}.${exp}`)) || Number(exp) < Date.now()) return null;
  const user = Buffer.from(u, "base64url").toString();
  // A changed username signs everyone out who signed in under the old one.
  return safeEqual(user, process.env.SALES_USERNAME) ? user : null;
}
