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
- Next: implementation plan, then build items 1-9 in order (auth → customer
  CRUD → quote builder → quote PDF → WhatsApp send → quote-to-invoice →
  invoice PDF → payment recording → dashboard).
