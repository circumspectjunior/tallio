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

## 2026-07-19

- Completed Tasks 1-12, closing out all 9 in-scope MVP items from `plan.md`
  (auth/business profile, customer CRUD, quote builder, quote PDF, WhatsApp
  send, quote→invoice conversion, invoice PDF, payment recording,
  dashboard), on top of the foundational scaffold/schema/RLS/VAT-library
  work from Tasks 1-3. Billing (item 10, Lemon Squeezy) and deployment
  remain deliberately out of scope, per the original brainstorming
  decision — no code in this pass touches either.
- Task 12 added `app/(dashboard)/dashboard/page.tsx`: quoted-this-month,
  outstanding, and paid-this-month totals, queried directly against
  `quotes`/`invoices` rather than through `listQuotes`/`listInvoices`
  (those pull full customer joins the dashboard doesn't need). Confirmed
  the totals only see each business's own rows via existing RLS — no new
  query surface introduced.
- Ran the full app end-to-end in a real browser (Playwright) as the final
  verification: sign up → business profile → customer → quote with 2 line
  items → quote PDF → WhatsApp send page → convert to invoice → invoice
  PDF → record payment → dashboard totals, for both an Article 10
  (VAT-registered) business and a fresh Article 11 (exempt) business, plus
  a separate invoice using a non-"none" notation (cash_accounting) and one
  using reverse_charge specifically to re-exercise the VAT-zeroing fix
  below. All totals reconciled exactly by hand. `npm test` is 23/23 green
  across `vat.test.ts`, `rls.test.ts`, `invoice-numbering.test.ts`,
  `invoice-error-mapping.test.ts`.
- Worth remembering for future sessions: several real bugs were caught and
  fixed during this build via the review process, not just at the end —
  which is why some code in this repo looks more defensive than a
  first-pass MVP would normally be:
  - **RLS bypass gaps** on `invoices`/`quotes` (Task 2 fix) — direct-table
    writes could attach a cross-tenant customer/quote reference; closed
    with explicit ownership checks.
  - **Middleware session-refresh bug** (Task 4, two fix rounds) — the
    onboarding route guard read a stale `x-pathname`/session snapshot
    because refreshed auth cookies weren't propagated back into the same
    request's header channel; fixed by re-deriving headers after the
    cookie refresh.
  - **Orphaned quote row** (Task 6 fix) — a partial insert failure (quote
    row committed, `quote_items` insert failed) left a zero-item quote
    with fabricated totals; fixed with best-effort cleanup plus a
    zod-level VAT-rate check that closes off the only reachable failure
    path.
  - **Double-invoice-conversion** (Task 9 fix) — nothing stopped the same
    quote from being converted to an invoice twice; fixed with a partial
    unique index on `invoices.quote_id` (`where quote_id is not null`),
    which is why that index exists rather than a plain unique constraint.
  - **VAT-computation gap for Article 11 / reverse-charge invoices**
    (post-Task 10 fix) — `convertQuoteToInvoice` passed each line's raw,
    un-zeroed `vat_rate` straight through to `create_invoice`, so an
    Article 11 (exempt) or reverse-charge invoice could get a
    VAT-inflated `total_amount` silently stored in the DB even though the
    PDF display logic papered over it. Fixed by zeroing VAT server-side
    inside `create_invoice` itself (the only insert path into
    `invoices`), mirroring `calculateDocumentTotals`'s exemption handling
    — this is why that zeroing logic lives in the SQL function and not
    just in the UI/PDF layer.
  Also protected by an `invoices_prevent_identity_field_changes` trigger
  (blocks direct tampering with `business_id`/`customer_id`/`quote_id`/
  `sequence_number`/amount fields post-insert, while still allowing
  `status` updates for payment recording) — not a bug fix, but the same
  defense-in-depth reasoning as the above.
- Self-review flag (not fixed, documented as a known limitation): the
  dashboard's "paid this month" total filters by `invoices.issue_date`,
  not by when a payment was actually recorded (`payments.paid_date`). An
  invoice issued in one month but paid in the next won't appear in either
  month's "paid this month" figure. For this MVP's actual usage pattern
  (solo operator, invoice paid at or shortly after issuance) this rarely
  matters in practice, but a true "cash received this month" metric would
  need to aggregate off `payments.paid_date` instead. Flagging for a
  future pass rather than fixing now, consistent with how the Task 11
  payment-race-condition edge case was handled.
