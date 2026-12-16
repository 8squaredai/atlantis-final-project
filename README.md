# Atlantis · final project (IE NYC Data Visualization)

A sales website and sales dashboard for **Atlantis**, a 24-floor condo tower in San Juan (concept demo, not the official site).
Built up through the course sessions: data in Supabase, a dashboard, AI features, an n8n agent, and later the Session 6 audit.

## What's in it

| Part | Where | What it does |
|---|---|---|
| Website | `index.html`, `app.js`, `styles.css` | Tower → floor → residence → 3D tour. Availability comes live from Supabase (`db.js`). |
| Book a visit | form in `index.html` → `api/visit.js` | Saves the request, asks the n8n agent to route it, saves the decision, shows the saved result. |
| Ask Atlantis | `ask.js`, `ask.css` → `api/ask.js` | Visitor chat (Claude). Answers only about the building, refuses anything else, can fly to a suggested residence. |
| Sales page | `sales/` → `api/sales.js`, `api/sales-login.js`, `api/_auth.js` | Login, KPIs, charts, visit-request table with status changes. |
| Local server | `dev-server.mjs` | Serves the site and runs `api/*.js` like Vercel, reading `.env.local`. |

## Run it locally

```bash
npm install
./setup-env.sh        # asks for the keys and writes .env.local (never committed)
npm run dev           # http://localhost:5180   ·   sales page: http://localhost:5180/sales/
```

Environment variables (same names go into Vercel later):

| Name | What |
|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Supabase project `bfngqqkfqvxhpvsaytdn` (public, read-only key) |
| `SUPABASE_SECRET_KEY` | server-only key for visit requests and the sales page |
| `CLAUDE_API_KEY` | Anthropic key for Ask Atlantis |
| `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET` | n8n visit agent; the secret matches the n8n credential "Atlantis webhook secret" (`./new-n8n-secret.sh` makes a new one) |
| `SALES_USERNAME`, `SALES_PASSWORD`, `SALES_SESSION_SECRET` | sales page login (choose your own; never commit it) |
| `ACTION_LAB_URL` | course Action Lab for email/Trello actions (not used yet) |

## Data (Supabase, project `bfngqqkfqvxhpvsaytdn`)

- `unit_types` (8 layouts), `units` (184 residences, floors 2–24; availability is sample data) — visitors can read.
- `visit_requests` — only the server (secret key) reads and writes. Agent columns: `route`, `rule_id`, `agent_reason`, `assigned_to`, `next_step`, `guide_version`, `routed_at`. 60 rows with `source = 'sample'` are demo data (`delete from visit_requests where source = 'sample'`).
- `agent_guides` — the n8n agent's reference file (`slug = 'visit-routing'`, rules R1 priority / R2 standard). Visitors can read.

## n8n

Workflow **"Atlantis visit agent"** in your n8n instance, `POST /webhook/atlantis-visit`, Header Auth `X-Webhook-Secret`.
Webhook → input check → agent (Claude Haiku, reads the guide from Supabase) → two branches (priority / standard) → responds.
n8n holds no database key; `api/visit.js` saves the decision.

## Next steps

1. **Redesign the sales page** (it currently looks like a generic template):
   - "Call now" queue on top: priority requests still waiting, with time left on the 2-hour promise.
   - One pipeline bar (new → contacted → booked → visited, lost) instead of five equal KPI tiles.
   - "What sells out first": requests per available residence per layout, sorted, with a one-line takeaway.
   - Weekly requests (8 weeks) instead of near-empty daily bars.
   - Calmer table: one line per row, open requests by default, agent reason on demand, status as dot + word.
   - Fewer colours: gold only for "act now".
   - More realistic sample data (busier on office days Sat–Wed, uneven weeks).
2. Session 4 on the sales page: "Explain with AI" and "AI proposes, you approve" (actions through the course Action Lab: email + Trello).
3. Session 3 actions: GitHub issue, justified number change (e.g. price) saved in Supabase.
4. Deploy to Vercel (own project) and add the env vars there; change the sales password.
5. Session 6 audit (data, app/API, AI, agent checks).
