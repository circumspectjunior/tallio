# Tallio — Build Plan

## What this is

**Tallio** is a flat-fee, WhatsApp-native quote-to-invoice web app for solo
and 2-3 person trade businesses (electricians, plumbers, HVAC) in Malta/EU.
Built to replace WhatsApp + paper + Excel for the specific job of: quote a
customer, convert the quote to a job, invoice it, get paid.

**Not building**: scheduling, dispatch, GPS tracking, inventory management,
multi-crew coordination, a mobile app. Those are what Jobber and Tradify sell,
and why they're expensive and per-seat. This tool wins by doing one thing —
quote to invoice — better, cheaper, and Malta VAT-compliant out of the box.

## Target user

A solo electrician or plumber in Malta (expanding to Ireland/EU later) who:
- Currently sends quotes as a WhatsApp voice note or a handwritten note
- Doesn't have a reliable way to turn "job done" into "invoice sent"
- Finds Jobber ($39-149/mo) or Tradify (~$47/user/mo) overkill and expensive
- Needs invoices that are actually valid under Maltese VAT rules

## Pricing

Flat €19/month per business, up to 2 users included. No per-seat pricing, no
tiers. One plan, one price.

## Tech stack

- **Frontend + hosting**: Next.js, deployed on Cloudflare Pages (free tier —
  unlimited bandwidth, no card required)
- **Database + auth + file storage**: Supabase free tier (Postgres, built-in
  auth, storage for photos/PDFs). Note: free projects pause after 7 days of
  inactivity — set up a scheduled ping if a demo needs to stay live.
- **PDF generation**: `@react-pdf/renderer`, generated server-side
- **Quote/invoice delivery**: `wa.me` deep links with a pre-filled message and
  a link to the hosted PDF. No WhatsApp Business API needed for v1 — that's a
  later upgrade if delivery tracking becomes valuable.
- **Billing (our subscription revenue)**: Lemon Squeezy as merchant of record
  — handles EU VAT on the SaaS subscription automatically, and solves
  cross-border payout to Nigeria
- **Dev tool**: Claude Code (Pro plan)

## Data model

```
BUSINESS
  id            uuid PK
  name          string
  vat_article   string   -- "10" (VAT-registered), "11" (exempt small undertaking), "12"
  vat_number    string   -- format MT12345678, null if Article 11
  address       string
  phone         string

CUSTOMER
  id            uuid PK
  business_id   uuid FK -> BUSINESS
  name          string
  phone         string
  email         string (nullable)
  address       string
  vat_number    string (nullable)   -- present = B2B customer, affects invoice format
  is_vat_registered boolean

QUOTE
  id            uuid PK
  business_id   uuid FK -> BUSINESS
  customer_id   uuid FK -> CUSTOMER
  status        enum: draft | sent | accepted | declined | expired
  issue_date    date
  notes         text
  total_excl_vat  decimal
  total_incl_vat  decimal

QUOTE_ITEM
  id            uuid PK
  quote_id      uuid FK -> QUOTE
  description   string
  quantity      decimal
  unit_price    decimal
  vat_rate      decimal   -- 18 (standard), 12, 7, 5, or 0

INVOICE
  id                uuid PK
  business_id       uuid FK -> BUSINESS
  quote_id          uuid FK -> QUOTE (nullable — invoices can also be created directly)
  sequence_number   integer   -- must be sequential per business, no gaps
  status            enum: unpaid | paid | overdue | cancelled
  issue_date        date
  supply_date       date (nullable — only if different from issue_date)
  taxable_amount    decimal   -- amount excl. VAT
  vat_amount        decimal
  total_amount      decimal
  notation          enum: none | cash_accounting | self_billing | reverse_charge | triangulation

INVOICE_ITEM
  id            uuid PK
  invoice_id    uuid FK -> INVOICE
  description   string
  quantity      decimal
  unit_price    decimal
  vat_rate      decimal

PAYMENT
  id            uuid PK
  invoice_id    uuid FK -> INVOICE
  amount        decimal
  method        enum: bank_transfer | card | cash
  paid_date     date
  reference     string (nullable)
```

## Malta VAT invoice compliance — required for the invoice PDF template

These fields are legally required on a Maltese tax invoice. Missing any of
these can invalidate the customer's ability to reclaim input VAT and expose
the business to penalties. Build the invoice template as a checklist against
this, and treat it as the core "why switch from Excel" selling point.

Every invoice must show:
- [ ] Sequential invoice number (no gaps, no reuse)
- [ ] Date of issue
- [ ] Date of supply, if different from issue date
- [ ] Supplier's (business's) full name, address, and VAT number
- [ ] Customer's full name and address
- [ ] Customer's VAT number, if the customer is VAT-registered (B2B)
- [ ] Description and quantity of goods/services supplied
- [ ] Unit price excluding VAT
- [ ] Taxable amount shown separately from the VAT amount
- [ ] VAT rate applied per line item
- [ ] Total VAT amount payable

Special-case notations (add to the invoice when applicable):
- [ ] "Cash Accounting" — if the business accounts for VAT on a payments basis
- [ ] Self-billing notation — requires a prior written agreement on file
- [ ] Reverse charge notation — customer accounts for the VAT, no VAT shown
- [ ] Triangulation notation — for triangular EU transactions

For local transactions under €100 including VAT, a simplified invoice format
is allowed instead of a full tax invoice — build a toggle for this.

Article 11 businesses (VAT-exempt small undertakings) cannot charge VAT and
must not show a VAT amount on invoices — the invoice template needs to branch
on `business.vat_article`.

## MVP feature list, in build order

1. **Auth + business profile setup** — sign up, set business name, VAT
   article, VAT number, address
2. **Customer CRUD** — add/edit/list customers
3. **Quote builder** — add line items, attach a photo, save as draft, mark as
   sent
4. **Quote PDF generation** — matches Malta invoice field requirements above
   (minus the parts that only apply to invoices, like sequence numbers)
5. **WhatsApp send flow** — generate `wa.me` link with pre-filled text and
   PDF link
6. **Quote → Invoice conversion** — one click, carries over line items,
   assigns the next sequential invoice number for that business
7. **Invoice PDF generation** — full compliance checklist above
8. **Payment recording** — mark invoice as paid, record method and date
9. **Dashboard** — list of quotes/invoices by status, simple totals (quoted
   this month, outstanding, paid)
10. **Billing integration** — Lemon Squeezy checkout, webhook to activate/
    deactivate account on subscription status change

## Explicit non-goals for v1

Do not build these unless a paying user specifically asks and it's clearly
needed to keep them as a customer:
- Scheduling or calendar/dispatch
- GPS or route tracking
- Inventory/materials stock tracking
- Multi-crew or team permissions beyond 2 users
- Native mobile app (a responsive web app is enough for v1)
- WhatsApp Business API (the `wa.me` link approach is sufficient until
  delivery/read tracking is a proven need)

## Milestones

1. **Weeks 1-2**: data model, auth, customer CRUD, quote CRUD
2. **Week 3**: PDF generation with Malta-compliant formatting, WhatsApp send
   flow
3. **Week 4**: Lemon Squeezy billing, deploy to Cloudflare Pages
4. **Weeks 5-6**: onboard 5-10 real users in Malta, watch them use it, fix
   what actually breaks

## Notes for Claude Code sessions

- Keep the invoice compliance checklist as the source of truth when building
  or editing the invoice template — don't drop fields to simplify the UI.
- No premature scaling: single Supabase project, no queues, no
  microservices. This is a solo-founder MVP for a few hundred businesses at
  most in year one.
- Every new feature should map to one of the 10 MVP items above or be
  explicitly logged as a "later" idea — resist scope creep against the
  non-goals list.
