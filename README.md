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
| Explain with AI | `sales/` → `api/sales-explain.js` | Claude explains this week's figures in three sentences (hypothesis + one check). Gets totals only, never visitor details. |
| AI proposes, you approve | `sales/` → `api/sales-propose.js`, `api/sales-decide.js` | Fixed rules decide when something needs action; Claude picks email or Trello and drafts it; a signed-in person edits, approves (with the course lab access key) or rejects. Email and Trello run through the course Action Lab. Every proposal and decision is saved in `ai_proposals`. |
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
- `ai_proposals` — every AI proposal, who approved or rejected it, when, the text actually sent and the Action Lab result. Server only.
- `agent_guides` — the n8n agent's reference file (`slug = 'visit-routing'`, rules R1 priority / R2 standard). Visitors can read.

## n8n

Workflow **"Atlantis visit agent"** in your n8n instance, `POST /webhook/atlantis-visit`, Header Auth `X-Webhook-Secret`.
Webhook → input check → agent (Claude Haiku, reads the guide from Supabase) → two branches (priority / standard) → responds.
n8n holds no database key; `api/visit.js` saves the decision.

## Next steps

1. ~~Redesign the sales page~~ done: call queue with the 2-hour promise, pipeline bar, requests per week, "what sells out first", calmer request list.
2. ~~"Explain with AI" and "AI proposes, you approve"~~ done (email + Trello through the Action Lab).
3. Vercel deploys are blocked until commits are authored with the Vercel account's email.
4. Change the live sales password before showing it to others.
