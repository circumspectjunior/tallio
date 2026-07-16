# Tallio — Build Log

Running log of what's been done, updated as work progresses. Not a
duplicate of git history — short, concrete notes on what changed and why.

## 2026-07-16

- Reviewed `plan.md` (product spec, data model, Malta VAT compliance
  requirements, MVP build order).
- Decided local-dev substitutions for a no-paid-accounts, no-deployment
  build: local Supabase via CLI+Docker instead of a hosted project; Lemon
  Squeezy billing (item 10) excluded from this pass entirely.
- Added `.gitignore` (Next.js/Node/Supabase/editor boilerplate).
- Wrote and approved design spec:
  `docs/superpowers/specs/2026-07-16-tallio-mvp-design.md`.
- Wrote implementation plan covering items 1-9:
  `docs/superpowers/plans/2026-07-16-tallio-mvp.md` (12 tasks: scaffold,
  DB schema/RLS, VAT lib, auth/business, customers, quote builder, quote
  PDF, WhatsApp send, quote→invoice conversion, invoice PDF, payments,
  dashboard).
- Reorganized repo layout: server-side/data code under `backend/`
  (Supabase config+migrations, server actions, VAT logic, PDF templates),
  shared UI under `frontend/components/`. `app/` stays at the project root
  since Next.js App Router requires it there. Supabase CLI commands use
  `--workdir backend`. Updated both the plan and design spec to match.
- Next: execute the plan task-by-task, starting with Task 1 (project
  scaffold + local Supabase).
