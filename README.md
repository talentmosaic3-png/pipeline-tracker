# Pipeline — AI Recruitment Tracker (MVP)

Select a position → upload resumes → AI extracts details → recruiter sets the stage → the tracker is ready.

No login by design (MVP). Opens straight on the dashboard.

## Run

Requires Node.js 22.5+ (uses the built-in `node:sqlite`).

```bash
npm run setup      # installs server + client deps and builds the UI
cp .env.example .env   # optional: add ANTHROPIC_API_KEY
npm start          # http://localhost:3001
```

Development with hot reload: `npm run dev` (API on :3001, Vite on :5173).

On first start the database (`data/tracker.db`) is seeded with fictional sample positions and candidates so dashboards are populated. Delete the `data/` folder to reset.

## AI & fallback mode

- With `ANTHROPIC_API_KEY` set: resumes are parsed by Claude (`ANTHROPIC_MODEL`, default `claude-sonnet-5-5`), weekly summaries and dashboard insights are AI-written, and email drafts can be polished with AI.
- Without a key the app runs in a **clearly labelled demo/fallback mode**: a rule-based extractor fills only what it can verify in the text (email, phone, LinkedIn, name, education, …), and summaries/insights are rule-based. Nothing is ever shown as AI output when it isn't.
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
