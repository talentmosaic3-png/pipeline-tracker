# Pipeline — AI Recruitment Tracker (MVP)

Select a position → upload resumes → AI extracts details → recruiter sets the stage → the tracker is ready.

No login by design (MVP). Opens straight on the dashboard.

## Run

Requires Node.js 20+. Without any configuration it uses an embedded local Postgres (PGlite, in `./data`) and local disk for resumes — fine for development. In production it uses **Supabase** (Postgres + Storage).

## Deploy: Supabase + Vercel

1. **Supabase** → create a project. Copy:
   - *Project Settings → Database → Connection string → Transaction pooler* → `DATABASE_URL`
   - *Project Settings → API* → `SUPABASE_URL` and the **service_role** key → `SUPABASE_SERVICE_ROLE_KEY` (server-side only, never expose it in the browser)
   Tables and the private `resumes` bucket are created automatically on first request.
2. **Vercel** → import this GitHub repo (framework preset: *Other*; `vercel.json` handles build + API routing). Add the env vars above, plus `OPENROUTER_API_KEY` for AI. Deploy.
3. Open the URL. Set `SEED_SAMPLE_DATA=false` if you don't want the fictional sample data.

Vercel limits request bodies to ~4.5 MB, so resumes are capped at 4 MB there (15 MB elsewhere); files are processed one per request.

```bash
npm run setup      # installs server + client deps and builds the UI
cp .env.example .env   # optional: add ANTHROPIC_API_KEY
npm start          # http://localhost:3001
```

Development with hot reload: `npm run dev` (API on :3001, Vite on :5173).

On first start the database (`data/tracker.db`) is seeded with fictional sample positions and candidates so dashboards are populated. Delete the `data/` folder to reset.

## AI & fallback mode

- With `OPENROUTER_API_KEY` set: resumes are parsed by Gemini via OpenRouter (`OPENROUTER_MODEL`, default `google/gemini-3.8-flash`). Alternatively set `ANTHROPIC_API_KEY` to use Claude (OpenRouter wins if both are set). Weekly summaries and dashboard insights are AI-written, and email drafts can be polished with AI.
- Without any AI key the app runs in a **clearly labelled demo/fallback mode**: a rule-based extractor fills only what it can verify in the text (email, phone, LinkedIn, name, education, …), and summaries/insights are rule-based. Nothing is ever shown as AI output when it isn't.
- Extracted contact details from AI are checked against the resume text; anything not literally present is dropped. Missing fields stay blank.

## What's included

| Area | Notes |
|---|---|
| Dashboard | KPIs (click-through to filtered lists), stage / position / BU / recruiter charts, stuck candidates, overdue positions, interviews, feedback, filters |
| Positions | Create / edit / close / re-open; detail page with its candidate tracker and bulk stage updates |
| Upload | Drag & drop, bulk PDF/DOC/DOCX, per-file progress, inline-editable review table, duplicate detection (email, phone, LinkedIn, name+company, and within the batch), original resume preserved |
| Pipeline | Searchable / sortable tracker, stage dropdowns, stage ageing vs. configurable TAT, pending actions, stage history |
| Automation | Email drafts on stage change (review & approve — **never auto-sent**), interview scheduling, in-app reminders, overdue-feedback alerts, position ageing alerts |
| BU Head view | Per-BU progress, stage funnel, attention list, pick a requisition to see its pipeline (no contact details) |
| Reports | 7 reports with filters, CSV + Excel export; weekly BU summary generated on demand, viewable and downloadable as PDF |

Not connected in this MVP: email sending and scheduled report delivery (drafts and on-demand generation instead). Scanned/image-only resumes are rejected with a clear message (no OCR).

## Layout

```
server/   Express API, SQLite (node:sqlite), extraction, alerts logic, reports, seed data
client/   React + Vite UI
scripts/  make-sample-resumes.mjs — generates test resumes (PDF/DOCX + invalid files)
```
