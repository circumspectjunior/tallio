# Tallio MVP — Design Spec

Date: 2026-07-16
Status: Approved for implementation (billing/deployment excluded from this pass)

## Source of truth

Product scope, target user, pricing, data model, and Malta VAT compliance
requirements are defined in `plan.md` at the repo root and are not repeated
here. This document covers the technical decisions needed to build and run
the MVP locally, without any paid accounts or deployment.

## Scope for this pass

Build MVP items 1-9 from `plan.md`'s build order, fully working locally:

1. Auth + business profile setup
2. Customer CRUD
3. Quote builder (line items, photo attach, draft/sent)
4. Quote PDF generation
5. WhatsApp send flow (`wa.me` links)
6. Quote → Invoice conversion (sequential numbering)
7. Invoice PDF generation (full Malta compliance checklist)
8. Payment recording
9. Dashboard (quotes/invoices by status, totals)

**Explicitly out of scope for this pass:**
- Item 10 (Lemon Squeezy billing) — requires a real merchant account and a
  publicly reachable webhook URL, both tied to deployment. Revisit as its
  own focused task when ready to deploy.
- Any actual deployment (Cloudflare Pages, hosted Supabase project).

## Tech stack

- **Framework**: Next.js 14, App Router, TypeScript
- **Styling**: Tailwind CSS
- **Data/auth/storage**: Supabase, run locally via `supabase` CLI + Docker
  (`supabase start`) — Postgres, GoTrue auth, Storage, all free and
  account-less. Schema lives as SQL migrations in `supabase/migrations/`,
  applied via `supabase db reset`. Swapping to a hosted Supabase project at
  deploy time is an env-var change only, no code change.
- **Auth method**: Supabase email/password auth to start. Row-level security
  policies scope every table by `business_id` so one business can never see
  another's data.
- **PDF generation**: `@react-pdf/renderer`, rendered server-side in a Next.js
  Route Handler, stored in Supabase Storage.
- **WhatsApp delivery**: `wa.me` deep link with pre-filled text + link to the
  hosted PDF. No WhatsApp Business API.
- **Testing**: Vitest, focused on VAT calculation correctness, sequential
  invoice numbering (no gaps/reuse), and RLS policy enforcement — these are
  the parts where a bug is a compliance or trust problem, not cosmetic.

## Project structure

Next.js's App Router requires `app/` to live at the project root — it can't
be nested inside a subfolder without breaking routing. Within that
constraint, server-side/data code is grouped under `backend/` and shared UI
lives under `frontend/`:

```
tallio/
  app/                      -- Next.js App Router routes (must stay at root)
    (auth)/                 -- sign up / log in
    (dashboard)/            -- authenticated app shell
      customers/
      quotes/
      invoices/
      dashboard/            -- landing page after login
    api/
      pdf/quote/[id]/       -- route handler: generate+return quote PDF
      pdf/invoice/[id]/     -- route handler: generate+return invoice PDF
  frontend/
    components/             -- shared UI components (e.g. QuoteItemsEditor)
  backend/
    lib/
      actions/               -- Next.js Server Actions (business, customers,
                                 quotes, invoices, payments)
      supabase/               -- client/server Supabase helpers
      vat/                    -- VAT calculation + Malta compliance logic
      pdf/                    -- react-pdf templates (quote, invoice)
    supabase/
      migrations/             -- SQL schema + RLS policies
                                 (CLI invoked with `--workdir backend`)
  tests/
    vat.test.ts
    invoice-numbering.test.ts
    rls.test.ts
  review.md                 -- running log of what's been built, updated
                              as we go
```

## Data layer & sequential invoice numbering

Schema matches `plan.md`'s data model exactly (BUSINESS, CUSTOMER, QUOTE,
QUOTE_ITEM, INVOICE, INVOICE_ITEM, PAYMENT). Sequential invoice numbering
(no gaps, no reuse — a legal requirement) is implemented as a Postgres
sequence per business, assigned inside the same transaction that creates the
invoice row, so a failed invoice creation never burns a number.

## Error handling

- VAT article branching (Article 11 = no VAT shown) and simplified-invoice
  toggle (<€100 incl. VAT) are enforced at the PDF-template layer, not just
  the UI, so a bad request can't produce a non-compliant PDF.
- Supabase RLS is the last line of defense for cross-business data leakage —
  every table's policy is tested, not just assumed from app-layer checks.

## Testing strategy

- Unit tests for VAT math (all rates: 18/12/7/5/0, Article 11 exemption).
- Integration test asserting invoice sequence numbers are gapless under
  concurrent creation attempts.
- RLS test: business A's authenticated client cannot read/write business B's
  rows.
- Manual verification of the PDF templates against the Malta compliance
  checklist in `plan.md`, and of the end-to-end quote→WhatsApp-link→
  invoice→payment flow in a browser.

## Progress tracking

`review.md` at the repo root is updated after each meaningful chunk of work
with a short, concrete note of what was built/changed — kept concise, not a
duplicate of git history.
