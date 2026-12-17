// Shared by the sales routes (not a route: files starting with "_" are not served).
// loadDashboard() reads visit requests and units with the Supabase secret key and computes
// everything the sales page and the AI features need, so the AI only ever sees server figures.
const SUPABASE_URL = process.env.SUPABASE_URL || "https://bfngqqkfqvxhpvsaytdn.supabase.co";
export const STATUSES = ["new", "contacted", "booked", "visited", "lost"];
const DAY = 86400000, WEEKS = 8;
export const LAYOUTS = [
  ["05-07", ["05", "07"], "2-bedroom corners (05 / 07)"],
  ["01-03", ["01", "03"], "Open lofts (01 / 03)"],
  ["04-08", ["04", "08"], "1-bedroom, east & west (04 / 08)"],
  ["02-06", ["02", "06"], "1-bedroom, north & south (02 / 06)"],
];

export const db = (path, init = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: process.env.SUPABASE_SECRET_KEY, "Content-Type": "application/json", Accept: "application/json", ...(init.headers || {}) },
});

export async function loadDashboard() {
  const [reqRes, unitRes] = await Promise.all([
    db("visit_requests?select=id,created_at,name,email,phone,interest,preferred_day,unit_id,source,status,route,rule_id,assigned_to,agent_reason,next_step&order=created_at.desc&limit=1000"),
    db("units?select=id,floor,unit_type,status"),
  ]);
  if (!reqRes.ok || !unitRes.ok) throw new Error("database");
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

  return {
    now: new Date(now).toISOString(),
    queue, pipeline, weeks, sellout, penthouse,
    kpis: {
      waiting: requests.filter((r) => r.status === "new").length,
      requests7: last7, avgPrevWeek: avgPrev,
      available: open.length, availableOf: units.filter((u) => u.floor <= 22).length,
    },
    requests,
  };
}

const HOUR = 3600000;
const r1 = (v) => Math.round(v * 10) / 10;

// The figures behind "Explain with AI": only aggregates, no names, phones or emails.
export function figures(d) {
  const now = Date.parse(d.now);
  const week = d.weeks[d.weeks.length - 1];
  const all = d.requests.length;
  const count = (s) => d.pipeline.find((p) => p.status === s)?.count || 0;
  return {
    period: `the 7 days up to ${d.now.slice(0, 10)}`,
    requests_this_week: week.total,
    requests_avg_previous_7_weeks: d.kpis.avgPrevWeek,
    change_vs_average_percent: d.kpis.avgPrevWeek ? Math.round((week.total / d.kpis.avgPrevWeek - 1) * 100) : null,
    priority_requests_this_week: week.priority,
    weekly_totals_oldest_first: d.weeks.map((w) => w.total),
    waiting_for_first_contact: d.kpis.waiting,
    priority_waiting: d.queue.length,
    priority_past_2_hour_promise: d.queue.filter((q) => now - Date.parse(q.created_at) > 2 * HOUR).length,
    pipeline: Object.fromEntries(d.pipeline.map((p) => [p.status, p.count])),
    booked_or_visited_percent: all ? Math.round(((count("booked") + count("visited")) / all) * 100) : null,
    lost_percent: all ? Math.round((count("lost") / all) * 100) : null,
    demand_per_available_residence_last_8_weeks: d.sellout.map((s) => ({ layout: s.label, requests: s.requests, available: s.available, requests_per_available: s.ratio })),
    residences_available: `${d.kpis.available} of ${d.kpis.availableOf} (floors 2–22)`,
    data_note: "sample data for a class project",
  };
}

// Fixed rules that decide WHEN the AI may propose an action. The AI only picks and drafts.
export function signals(d) {
  const now = Date.parse(d.now);
  const out = [];
  const overdue = d.queue.filter((q) => now - Date.parse(q.created_at) > 2 * HOUR);
  if (overdue.length) out.push({
    id: "overdue",
    rule: "A priority visitor has waited more than 2 hours for a call.",
    facts: overdue.map((q) => ({ request: `#${q.id}`, first_name: String(q.name || "").split(" ")[0], interest: q.interest, residence: q.unit_id, hours_waiting: r1((now - Date.parse(q.created_at)) / HOUR) })),
  });
  const stale = d.requests.filter((r) => r.route === "standard" && r.status === "new" && now - Date.parse(r.created_at) > 24 * HOUR);
  if (stale.length) out.push({
    id: "standard_backlog",
    rule: "Standard requests have waited more than one day for an email.",
    facts: { count: stale.length, oldest_hours: r1((now - Math.min(...stale.map((r) => Date.parse(r.created_at)))) / HOUR), requests: stale.slice(0, 10).map((r) => `#${r.id}`) },
  });
  const hot = d.sellout.filter((s) => s.ratio != null && s.ratio >= 1.5);
  if (hot.length) out.push({
    id: "high_demand",
    rule: "A layout gets 1.5 or more requests per residence still available (last 8 weeks).",
    facts: hot.map((s) => ({ layout: s.label, requests: s.requests, available: s.available, requests_per_available: s.ratio })),
  });
  const week = d.weeks[d.weeks.length - 1].total;
  if (d.kpis.avgPrevWeek && week < 0.75 * d.kpis.avgPrevWeek) out.push({
    id: "slow_week",
    rule: "This week has fewer than 75% of the usual requests.",
    facts: { requests_this_week: week, avg_previous_7_weeks: d.kpis.avgPrevWeek },
  });
  return out;
}
