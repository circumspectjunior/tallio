-- Businesses (one per auth user for this MVP)
create table businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  vat_article text not null check (vat_article in ('10', '11', '12')),
  vat_number text,
  address text not null default '',
  phone text not null default '',
  next_invoice_number integer not null default 1,
  created_at timestamptz not null default now()
);
create unique index businesses_owner_id_idx on businesses(owner_id);

create table customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  name text not null,
  phone text not null default '',
  email text,
  address text not null default '',
  vat_number text,
  is_vat_registered boolean not null default false,
  created_at timestamptz not null default now()
);
create index customers_business_id_idx on customers(business_id);

create table quotes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete restrict,
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'declined', 'expired')),
  issue_date date not null default current_date,
  notes text not null default '',
  photo_url text,
  total_excl_vat numeric(12,2) not null default 0,
  total_incl_vat numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);
create index quotes_business_id_idx on quotes(business_id);

create table quote_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references quotes(id) on delete cascade,
  description text not null,
  quantity numeric(12,2) not null,
  unit_price numeric(12,2) not null,
  vat_rate numeric(5,2) not null check (vat_rate in (18, 12, 7, 5, 0))
);
create index quote_items_quote_id_idx on quote_items(quote_id);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete restrict,
  quote_id uuid references quotes(id) on delete set null,
  sequence_number integer not null,
  status text not null default 'unpaid' check (status in ('unpaid', 'paid', 'overdue', 'cancelled')),
  issue_date date not null default current_date,
  supply_date date,
  taxable_amount numeric(12,2) not null default 0,
  vat_amount numeric(12,2) not null default 0,
  total_amount numeric(12,2) not null default 0,
  notation text not null default 'none' check (notation in ('none', 'cash_accounting', 'self_billing', 'reverse_charge', 'triangulation')),
  -- plan.md: "For local transactions under €100 including VAT, a simplified
  -- invoice format is allowed instead of a full tax invoice -- build a
  -- toggle for this." Nullable-with-default rather than not-null: the
  -- default is never actually relied on in practice (create_invoice always
  -- writes an explicit, computed-or-overridden boolean -- see below), it
  -- just avoids the column ever being unpopulated garbage if some future
  -- path inserts without specifying it.
  is_simplified boolean default false,
  created_at timestamptz not null default now()
);
create unique index invoices_business_sequence_idx on invoices(business_id, sequence_number);

-- Prevents a quote from being converted into more than one invoice. Without
-- this, calling create_invoice twice with the same p_quote_id (e.g. a
-- double-click on "Convert to invoice", or revisiting /quotes/:id/convert
-- after already converting -- nothing in create_invoice or the app-layer
-- action currently blocks either) silently produces two invoices, each
-- burning its own sequence_number, for what should be a single billing
-- document. Partial (quote_id is not null) since most invoices aren't
-- created from a quote at all and null must remain unrestricted.
create unique index invoices_quote_id_idx on invoices(quote_id) where quote_id is not null;

create table invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  description text not null,
  quantity numeric(12,2) not null,
  unit_price numeric(12,2) not null,
  vat_rate numeric(5,2) not null check (vat_rate in (18, 12, 7, 5, 0))
);
create index invoice_items_invoice_id_idx on invoice_items(invoice_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  amount numeric(12,2) not null,
  method text not null check (method in ('bank_transfer', 'card', 'cash')),
  paid_date date not null default current_date,
  reference text
);
create index payments_invoice_id_idx on payments(invoice_id);

-- Table-level grants. RLS policies (below) only ever narrow access that the
-- underlying GRANT already allows -- Postgres checks table privileges before
-- RLS is even evaluated, so without these grants every query from
-- `authenticated`/`service_role` fails with "permission denied" regardless
-- of policy logic. `anon` is intentionally left out: every table here is
-- scoped to a business owner, so unauthenticated access should never be
-- possible, not just filtered down to zero rows by RLS.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on
  businesses, customers, quotes, quote_items, invoices, invoice_items, payments
  to authenticated, service_role;

-- Invoices must only ever be created through create_invoice() (below), which
-- atomically claims the next sequence_number and cross-checks customer_id /
-- quote_id against business_id. A direct INSERT via PostgREST would bypass
-- all of that: is_business_owner(business_id) on its own says nothing about
-- whether customer_id/quote_id belong to that business, or whether
-- sequence_number was actually issued by the counter, so a caller could
-- otherwise attach a foreign tenant's customer/quote to their own invoice,
-- or pick an arbitrary sequence_number out from under the counter. Revoking
-- INSERT here forces every insert through the SECURITY DEFINER RPC, which
-- runs with the table owner's privileges and doesn't need this grant.
revoke insert on invoices from authenticated, service_role;

-- RLS
alter table businesses enable row level security;
alter table customers enable row level security;
alter table quotes enable row level security;
alter table quote_items enable row level security;
alter table invoices enable row level security;
alter table invoice_items enable row level security;
alter table payments enable row level security;

create function is_business_owner(p_business_id uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from businesses b
    where b.id = p_business_id and b.owner_id = auth.uid()
  );
$$;

revoke execute on function is_business_owner(uuid) from public;
grant execute on function is_business_owner(uuid) to authenticated, service_role;

create policy businesses_select on businesses for select using (owner_id = auth.uid());
create policy businesses_insert on businesses for insert with check (owner_id = auth.uid());
create policy businesses_update on businesses for update using (owner_id = auth.uid());

create policy customers_all on customers for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

create policy quotes_all on quotes for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

-- is_business_owner(business_id) only proves the caller owns the business
-- the quote is filed under; it says nothing about whether customer_id
-- belongs to that same business. Without this, a caller could insert (or
-- update) a quote under their own business that references another
-- tenant's customer_id directly -- quotes have no RPC gate like invoices
-- do, so this has to be enforced here rather than in a SECURITY DEFINER
-- function. Runs as invoker: the subquery is naturally scoped to rows the
-- caller can see, but the point of the check is the stored business_id
-- match, not read visibility, so that's fine either way.
create function quotes_validate_customer_business()
returns trigger language plpgsql as $$
begin
  if not exists (
    select 1 from customers c where c.id = new.customer_id and c.business_id = new.business_id
  ) then
    raise exception 'customer % does not belong to business %', new.customer_id, new.business_id;
  end if;
  return new;
end;
$$;

create trigger quotes_customer_business_check
  before insert or update on quotes
  for each row execute function quotes_validate_customer_business();

create policy quote_items_all on quote_items for all
  using (is_business_owner((select business_id from quotes where id = quote_id)))
  with check (is_business_owner((select business_id from quotes where id = quote_id)));

create policy invoices_all on invoices for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

-- INSERT is closed off entirely (see the revoke above); this trigger closes
-- the matching UPDATE-side hole. Without it, a caller who legitimately owns
-- an invoice could still directly UPDATE its customer_id/quote_id to a
-- foreign tenant's row, or its sequence_number/cached totals to anything,
-- since invoices_all's WITH CHECK only re-validates business_id ownership.
-- These columns are meant to be fixed at creation time by create_invoice();
-- status/notation/dates remain freely updatable directly. is_simplified is
-- included here deliberately (not left freely updatable like notation): a
-- Tax Invoice shouldn't be able to retroactively become a Simplified one (or
-- vice versa) after the fact, for the same "identity fixed at issuance"
-- reasoning as sequence_number/amounts.
create function invoices_prevent_identity_field_changes()
returns trigger language plpgsql as $$
begin
  if new.business_id is distinct from old.business_id
    or new.customer_id is distinct from old.customer_id
    or new.quote_id is distinct from old.quote_id
    or new.sequence_number is distinct from old.sequence_number
    or new.taxable_amount is distinct from old.taxable_amount
    or new.vat_amount is distinct from old.vat_amount
    or new.total_amount is distinct from old.total_amount
    or new.is_simplified is distinct from old.is_simplified
  then
    raise exception 'invoices.business_id/customer_id/quote_id/sequence_number/amounts/is_simplified cannot be changed after creation; create a new invoice via create_invoice() instead';
  end if;
  return new;
end;
$$;

create trigger invoices_immutable_identity_fields
  before update on invoices
  for each row execute function invoices_prevent_identity_field_changes();

create policy invoice_items_all on invoice_items for all
  using (is_business_owner((select business_id from invoices where id = invoice_id)))
  with check (is_business_owner((select business_id from invoices where id = invoice_id)));

create policy payments_all on payments for all
  using (is_business_owner((select business_id from invoices where id = invoice_id)))
  with check (is_business_owner((select business_id from invoices where id = invoice_id)));

-- Atomic invoice creation: assigns the next sequence number and inserts the
-- invoice + items in one transaction, so a failure never burns a number.
--
-- SECURITY DEFINER: this is the *only* path allowed to INSERT into invoices
-- (direct INSERT is revoked above), so it has to run with the table owner's
-- privileges rather than the caller's. That also means RLS no longer
-- filters the `businesses` UPDATE below for us the way it would for an
-- invoker-rights function -- the table owner isn't subject to its own RLS
-- policies. Hence the explicit `owner_id = auth.uid()` check up front: it's
-- doing the ownership job RLS would otherwise have done implicitly.
-- `search_path` is pinned for the standard SECURITY DEFINER hardening
-- reason: without it, a caller able to create objects earlier in their
-- search_path could shadow an unqualified reference and run code with this
-- function's elevated privileges.
create or replace function create_invoice(
  p_business_id uuid,
  p_customer_id uuid,
  p_quote_id uuid,
  p_issue_date date,
  p_supply_date date,
  p_notation text,
  p_items jsonb,
  -- Final-review fix: plan.md's simplified-invoice toggle. Null means "not
  -- specified by the caller" (e.g. an older caller, or a test that predates
  -- this parameter) -- in that case, fall back to auto-computing the same
  -- <€100-incl.-VAT rule isSimplifiedInvoiceEligible applies, below. When the
  -- quote->invoice conversion UI's checkbox is used, it always passes an
  -- explicit true/false (the user's overridden or accepted-default choice),
  -- so the auto-compute fallback is effectively only a safety net.
  p_is_simplified boolean default null
) returns invoices
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_number integer;
  v_invoice invoices;
  v_taxable numeric := 0;
  v_vat numeric := 0;
  v_item jsonb;
  v_vat_article text;
  v_zero_vat boolean;
  v_effective_rate numeric;
  v_line_taxable numeric;
  v_is_simplified boolean;
begin
  -- Reuses this lookup (rather than a second query) to also capture
  -- vat_article for the zero-VAT decision below.
  select vat_article into v_vat_article
    from businesses where id = p_business_id and owner_id = auth.uid();
  if not found then
    raise exception 'business % not found or not owned by caller', p_business_id;
  end if;

  -- Guard against attaching a customer/quote from a different business to
  -- this invoice. business_id ownership alone isn't enough: without this,
  -- a caller who legitimately owns p_business_id could still pass a
  -- customer_id/quote_id belonging to someone else's business, producing an
  -- invoice with a cross-tenant reference (and acting as an existence
  -- oracle for other tenants' row ids). Checked before the sequence number
  -- is claimed so a bad reference never burns a number.
  if not exists (select 1 from customers where id = p_customer_id and business_id = p_business_id) then
    raise exception 'customer % does not belong to business %', p_customer_id, p_business_id;
  end if;

  if p_quote_id is not null and not exists (select 1 from quotes where id = p_quote_id and business_id = p_business_id) then
    raise exception 'quote % does not belong to business %', p_quote_id, p_business_id;
  end if;

  update businesses
    set next_invoice_number = next_invoice_number + 1
    where id = p_business_id
    returning next_invoice_number - 1 into v_number;

  if v_number is null then
    raise exception 'business % not found or not owned by caller', p_business_id;
  end if;

  -- Article 11 (VAT-exempt) businesses charge no VAT regardless of each
  -- line's nominal vat_rate, and under reverse charge the recipient -- not
  -- this business -- accounts for the VAT (plan.md: "no VAT shown"). This
  -- mirrors calculateDocumentTotals's isExempt handling
  -- (backend/lib/vat/calculate.ts), applied here too because
  -- convertQuoteToInvoice passes each quote_item's raw, un-zeroed vat_rate
  -- straight through as p_items -- without this, an Article 11 business's
  -- correctly-zeroed *quote* would still convert into an invoice with a
  -- VAT-inflated total_amount/vat_amount silently stored in the DB (the PDF
  -- template papers over this for display purposes only; the stored row
  -- itself was wrong). invoice_items below still stores each line's nominal
  -- vat_rate as given -- matching quote_items' own convention of keeping the
  -- nominal rate even when the aggregate is zeroed -- only the aggregate
  -- vat_amount/total_amount actually charged are corrected here.
  v_zero_vat := (v_vat_article = '11') or (p_notation = 'reverse_charge');

  -- Each line's taxable/VAT is rounded to 2dp *before* being added to the
  -- running total, mirroring calculateLineTotal's round2 semantics exactly
  -- (backend/lib/vat/calculate.ts, used by quotes via calculateDocumentTotals):
  -- taxable is rounded first, then VAT is computed from that *rounded*
  -- taxable (not the raw quantity*unit_price) and rounded again. Previously
  -- this summed at full numeric precision and only rounded once, implicitly,
  -- on INSERT into the numeric(12,2) columns -- which can legitimately
  -- disagree with the quote's already-rounded-per-line total by a cent (e.g.
  -- three lines that individually round up/down differently than their
  -- unrounded sum would). A customer who already received the quote total
  -- via WhatsApp would then see a different total on the invoice for the
  -- exact same line items.
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_effective_rate := case when v_zero_vat then 0 else (v_item->>'vat_rate')::numeric end;
    v_line_taxable := round((v_item->>'quantity')::numeric * (v_item->>'unit_price')::numeric, 2);
    v_taxable := v_taxable + v_line_taxable;
    v_vat := v_vat + round(v_line_taxable * v_effective_rate / 100, 2);
  end loop;

  -- Auto-suggested eligibility mirrors isSimplifiedInvoiceEligible
  -- (backend/lib/vat/calculate.ts: totalInclVat < 100), evaluated against
  -- the actual amount charged (v_taxable + v_vat, already zeroed above for
  -- Article 11 / reverse charge) so it agrees with what the PDF displays as
  -- the total. p_is_simplified (when not null) is the explicit override from
  -- the conversion-page checkbox and always wins.
  v_is_simplified := coalesce(p_is_simplified, (v_taxable + v_vat) < 100);

  insert into invoices (business_id, customer_id, quote_id, sequence_number, status, issue_date, supply_date, taxable_amount, vat_amount, total_amount, notation, is_simplified)
  values (p_business_id, p_customer_id, p_quote_id, v_number, 'unpaid', p_issue_date, p_supply_date, v_taxable, v_vat, v_taxable + v_vat, p_notation, v_is_simplified)
  returning * into v_invoice;

  -- Known gap (not closed here): invoice_items can still be inserted/
  -- updated directly by the owning business independent of this function,
  -- which can desync invoices.taxable_amount/vat_amount/total_amount from
  -- the actual line items. Those cached totals are themselves protected
  -- from direct tampering by invoices_immutable_identity_fields, but that
  -- only stops the totals from drifting *from what create_invoice wrote* --
  -- it doesn't stop the line items underneath from drifting away from the
  -- totals. Acceptable for this MVP; revisit if invoice editing ships.
  insert into invoice_items (invoice_id, description, quantity, unit_price, vat_rate)
  select v_invoice.id, item->>'description', (item->>'quantity')::numeric, (item->>'unit_price')::numeric, (item->>'vat_rate')::numeric
  from jsonb_array_elements(p_items) as item;

  return v_invoice;
end;
$$;

revoke execute on function create_invoice(uuid, uuid, uuid, date, date, text, jsonb, boolean) from public;
grant execute on function create_invoice(uuid, uuid, uuid, date, date, text, jsonb, boolean) to authenticated, service_role;

-- Storage buckets for quote photos and generated PDFs
insert into storage.buckets (id, name, public) values ('quote-photos', 'quote-photos', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('documents', 'documents', true)
  on conflict (id) do nothing;

-- quote-photos: the quote builder uploads photos client-side, directly from
-- the browser Supabase client, rather than through a server action -- there's
-- no other privileged write happening alongside it that would justify routing
-- through the service-role client the way publishQuotePdf/publishInvoicePdf
-- do (backend/lib/pdf/publish.ts) for the `documents` bucket. storage.objects
-- has RLS enabled with no policies by default, so without this, that
-- client-side upload fails outright with "new row violates row-level
-- security policy" (verified locally against this exact bucket before adding
-- the policy). Scoped to an auth.uid()-prefixed folder (path convention:
-- <auth.uid()>/<filename>) rather than is_business_owner(business_id): at
-- upload time the quote row doesn't exist yet (photos are attached before
-- the quote is saved), so there's no business_id to check against yet.
-- "One business per user" for this MVP (see plan.md) makes auth.uid()
-- equivalent to business ownership in practice, while being enforceable
-- without a round-trip to the businesses table. No select/read policy is
-- needed: the bucket itself is public, so GET requests bypass storage RLS
-- entirely. No update/delete policy: the quote builder only ever uploads a
-- new photo, never edits or removes an existing one.
create policy quote_photos_insert on storage.objects for insert
  to authenticated
  with check (bucket_id = 'quote-photos' and (storage.foldername(name))[1] = auth.uid()::text);
