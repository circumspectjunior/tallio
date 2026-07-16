# Tallio MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a working, locally-runnable Tallio MVP (items 1-9 from `plan.md`: auth, customer CRUD, quote builder, quote PDF, WhatsApp send, quote→invoice conversion, invoice PDF, payment recording, dashboard) with no paid accounts and no deployment.

**Architecture:** Next.js 14 App Router + TypeScript + Tailwind, talking to a locally-run Supabase stack (Postgres + Auth + Storage via `supabase start`/Docker). Business data is isolated per business via Postgres Row-Level Security. PDFs are rendered server-side with `@react-pdf/renderer`. Reference: `docs/superpowers/specs/2026-07-16-tallio-mvp-design.md`.

**Tech Stack:** Next.js 14, TypeScript, Tailwind CSS, Supabase (`@supabase/supabase-js`, `@supabase/ssr`), `@react-pdf/renderer`, Zod, Vitest.

## Global Constraints

- No paid accounts, no external signups, no deployment — everything runs via `supabase start` (Docker) and `npm run dev`.
- Every table that stores business data must be scoped by Row-Level Security — a business must never be able to read or write another business's rows.
- VAT article branching (Article 11 = no VAT on invoice) and the simplified-invoice toggle (<€100 incl. VAT) must be enforced in the PDF-generation code itself, not only in the UI.
- Sequential invoice numbers must never have gaps or duplicates, including under concurrent creation — enforced via an atomic Postgres RPC, not application-level counters.
- One business per user for this MVP (no multi-user membership table — out of scope, not in the 9-item build list).
- Node/npm/Docker are already installed locally; do not attempt to install Supabase CLI globally — use `npx supabase`.
- Repo layout: `backend/` holds all server-side/data code (Supabase config, migrations, `lib/actions`, `lib/supabase`, `lib/vat`, `lib/pdf`); `frontend/` holds shared UI components (`frontend/components`). Next.js's `app/` router directory stays at the project root — Next.js requires it there and it cannot be nested. All `supabase` CLI commands pass `--workdir backend` to point at `backend/supabase/`.

---

## Task 1: Project scaffold + local Supabase

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.mjs`, `tailwind.config.ts`, `postcss.config.mjs`, `app/layout.tsx`, `app/globals.css`, `app/page.tsx`
- Create: `backend/supabase/config.toml` (via `npx supabase init --workdir backend`)
- Create: `.env.local.example`
- Create: `vitest.config.ts`

**Interfaces:**
- Produces: a running `npm run dev` server at `localhost:3000`, a running local Supabase stack (`npx supabase --workdir backend start`) exposing API URL, anon key, service role key via `npx supabase --workdir backend status`.

- [ ] **Step 1: Scaffold the Next.js app**

```bash
npx create-next-app@14 . --typescript --tailwind --app --no-src-dir --import-alias "@/*" --eslint --use-npm
```

Answer prompts if any accept defaults. This creates `package.json`, `tsconfig.json`, `tailwind.config.ts`, `app/`.

- [ ] **Step 2: Install remaining dependencies**

```bash
npm install @supabase/supabase-js @supabase/ssr @react-pdf/renderer zod
npm install -D vitest dotenv
```

- [ ] **Step 3: Initialize local Supabase**

```bash
npx supabase init --workdir backend
npx supabase --workdir backend start
```

Expected: Docker pulls images and prints a table with `API URL`, `anon key`, `service_role key`. Copy these.

- [ ] **Step 4: Create env files**

Create `.env.local.example`:

```
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=replace-with-anon-key-from-supabase-status
SUPABASE_SERVICE_ROLE_KEY=replace-with-service-role-key-from-supabase-status
```

Copy it to `.env.local` and fill in the real values from `npx supabase --workdir backend status`. Copy it to `.env.test` as well (tests use the same local stack).

- [ ] **Step 5: Add Vitest config**

Create `vitest.config.ts`:

```typescript
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["dotenv/config"],
    env: { DOTENV_CONFIG_PATH: ".env.test" },
  },
});
```

Add to `package.json` scripts: `"test": "vitest run"`.

- [ ] **Step 6: Verify the app builds and runs**

Run: `npm run build`
Expected: build succeeds with no type errors.

Run: `npm run dev` in the background, then `curl -s http://localhost:3000 | head -20`
Expected: HTML output containing the default Next.js page markup.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "chore: scaffold Next.js app with Tailwind, Supabase, PDF, and test tooling"
```

---

## Task 2: Database schema + RLS policies

**Files:**
- Create: `backend/supabase/migrations/0001_init.sql`
- Test: `tests/rls.test.ts`
- Create: `tests/helpers/supabase-test-client.ts`

**Interfaces:**
- Produces: tables `businesses`, `customers`, `quotes`, `quote_items`, `invoices`, `invoice_items`, `payments`; RPC function `create_invoice(p_business_id uuid, p_customer_id uuid, p_quote_id uuid, p_issue_date date, p_supply_date date, p_notation text, p_items jsonb) returns invoices`.
- Consumes: none (first schema migration).

- [ ] **Step 1: Write the migration**

Create `backend/supabase/migrations/0001_init.sql`:

```sql
-- Businesses (one per auth user for this MVP)
create table businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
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
  created_at timestamptz not null default now()
);
create unique index invoices_business_sequence_idx on invoices(business_id, sequence_number);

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

create policy businesses_select on businesses for select using (owner_id = auth.uid());
create policy businesses_insert on businesses for insert with check (owner_id = auth.uid());
create policy businesses_update on businesses for update using (owner_id = auth.uid());

create policy customers_all on customers for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

create policy quotes_all on quotes for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

create policy quote_items_all on quote_items for all
  using (is_business_owner((select business_id from quotes where id = quote_id)))
  with check (is_business_owner((select business_id from quotes where id = quote_id)));

create policy invoices_all on invoices for all
  using (is_business_owner(business_id)) with check (is_business_owner(business_id));

create policy invoice_items_all on invoice_items for all
  using (is_business_owner((select business_id from invoices where id = invoice_id)))
  with check (is_business_owner((select business_id from invoices where id = invoice_id)));

create policy payments_all on payments for all
  using (is_business_owner((select business_id from invoices where id = invoice_id)))
  with check (is_business_owner((select business_id from invoices where id = invoice_id)));

-- Atomic invoice creation: assigns the next sequence number and inserts the
-- invoice + items in one transaction, so a failure never burns a number.
create or replace function create_invoice(
  p_business_id uuid,
  p_customer_id uuid,
  p_quote_id uuid,
  p_issue_date date,
  p_supply_date date,
  p_notation text,
  p_items jsonb
) returns invoices
language plpgsql
as $$
declare
  v_number integer;
  v_invoice invoices;
  v_taxable numeric := 0;
  v_vat numeric := 0;
  v_item jsonb;
begin
  update businesses
    set next_invoice_number = next_invoice_number + 1
    where id = p_business_id
    returning next_invoice_number - 1 into v_number;

  if v_number is null then
    raise exception 'business % not found or not owned by caller', p_business_id;
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_taxable := v_taxable + (v_item->>'quantity')::numeric * (v_item->>'unit_price')::numeric;
    v_vat := v_vat + (v_item->>'quantity')::numeric * (v_item->>'unit_price')::numeric * (v_item->>'vat_rate')::numeric / 100;
  end loop;

  insert into invoices (business_id, customer_id, quote_id, sequence_number, status, issue_date, supply_date, taxable_amount, vat_amount, total_amount, notation)
  values (p_business_id, p_customer_id, p_quote_id, v_number, 'unpaid', p_issue_date, p_supply_date, v_taxable, v_vat, v_taxable + v_vat, p_notation)
  returning * into v_invoice;

  insert into invoice_items (invoice_id, description, quantity, unit_price, vat_rate)
  select v_invoice.id, item->>'description', (item->>'quantity')::numeric, (item->>'unit_price')::numeric, (item->>'vat_rate')::numeric
  from jsonb_array_elements(p_items) as item;

  return v_invoice;
end;
$$;

-- Storage buckets for quote photos and generated PDFs
insert into storage.buckets (id, name, public) values ('quote-photos', 'quote-photos', true)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('documents', 'documents', true)
  on conflict (id) do nothing;
```

- [ ] **Step 2: Apply the migration**

Run: `npx supabase --workdir backend db reset`
Expected: output ends with "Finished supabase db reset" and no SQL errors.

- [ ] **Step 3: Write the test helper for RLS/RPC tests**

Create `tests/helpers/supabase-test-client.ts`:

```typescript
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

export const adminClient = createClient(url, serviceKey);

export async function createTestBusiness() {
  const email = `test-${randomUUID()}@example.com`;
  const password = "test-password-123";

  const { data: signUp, error: signUpError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (signUpError) throw signUpError;
  const userId = signUp.user.id;

  const userClient = createClient(url, anonKey);
  const { error: signInError } = await userClient.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;

  const { data: business, error: businessError } = await userClient
    .from("businesses")
    .insert({ name: `Test Biz ${userId.slice(0, 8)}`, vat_article: "10", vat_number: "MT12345678" })
    .select()
    .single();
  if (businessError) throw businessError;

  return { userId, userClient, business };
}
```

- [ ] **Step 4: Write the RLS test**

Create `tests/rls.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { createTestBusiness } from "./helpers/supabase-test-client";

describe("row-level security", () => {
  it("prevents one business from reading another business's customers", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { data: customer, error: insertError } = await bizA.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "A's Customer" })
      .select()
      .single();
    expect(insertError).toBeNull();

    const { data: leaked, error: selectError } = await bizB.userClient
      .from("customers")
      .select("*")
      .eq("id", customer!.id);

    expect(selectError).toBeNull();
    expect(leaked).toEqual([]);
  });

  it("prevents inserting a customer under a business you don't own", async () => {
    const bizA = await createTestBusiness();
    const bizB = await createTestBusiness();

    const { error } = await bizB.userClient
      .from("customers")
      .insert({ business_id: bizA.business.id, name: "Hostile insert" });

    expect(error).not.toBeNull();
  });
});
```

- [ ] **Step 5: Run the test and verify it passes against the running local stack**

Run: `npx supabase --workdir backend status` (confirm it's running; if not, `npx supabase --workdir backend start`), then `npm test -- rls.test.ts`
Expected: both tests PASS.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat: database schema, RLS policies, and atomic invoice-numbering RPC"
```

---

## Task 3: VAT calculation library

**Files:**
- Create: `backend/lib/vat/calculate.ts`
- Test: `tests/vat.test.ts`

**Interfaces:**
- Produces: `calculateLineTotal(quantity: number, unitPrice: number, vatRate: number): { taxable: number; vat: number; total: number }`, `calculateDocumentTotals(items: { quantity: number; unitPrice: number; vatRate: number }[], vatArticle: "10" | "11" | "12"): { taxable: number; vat: number; total: number }`, `isSimplifiedInvoiceEligible(totalInclVat: number): boolean`.
- Consumes: none.

- [ ] **Step 1: Write the failing tests**

Create `tests/vat.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { calculateLineTotal, calculateDocumentTotals, isSimplifiedInvoiceEligible } from "@/backend/lib/vat/calculate";

describe("calculateLineTotal", () => {
  it("computes standard 18% VAT", () => {
    expect(calculateLineTotal(2, 50, 18)).toEqual({ taxable: 100, vat: 18, total: 118 });
  });

  it("computes 0% VAT", () => {
    expect(calculateLineTotal(1, 100, 0)).toEqual({ taxable: 100, vat: 0, total: 100 });
  });

  it("rounds to 2 decimal places", () => {
    expect(calculateLineTotal(3, 10.005, 12)).toEqual({ taxable: 30.02, vat: 3.6, total: 33.62 });
  });
});

describe("calculateDocumentTotals", () => {
  const items = [
    { quantity: 1, unitPrice: 100, vatRate: 18 },
    { quantity: 2, unitPrice: 25, vatRate: 5 },
  ];

  it("sums taxable, vat, and total across line items for a VAT-registered business", () => {
    expect(calculateDocumentTotals(items, "10")).toEqual({ taxable: 150, vat: 20.5, total: 170.5 });
  });

  it("zeroes out VAT for an Article 11 exempt business regardless of line vat_rate", () => {
    expect(calculateDocumentTotals(items, "11")).toEqual({ taxable: 150, vat: 0, total: 150 });
  });
});

describe("isSimplifiedInvoiceEligible", () => {
  it("is eligible under 100 incl. VAT", () => {
    expect(isSimplifiedInvoiceEligible(99.99)).toBe(true);
  });

  it("is not eligible at or above 100 incl. VAT", () => {
    expect(isSimplifiedInvoiceEligible(100)).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- vat.test.ts`
Expected: FAIL — `Cannot find module '@/backend/lib/vat/calculate'`.

- [ ] **Step 3: Implement the library**

Create `backend/lib/vat/calculate.ts`:

```typescript
export type VatArticle = "10" | "11" | "12";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function calculateLineTotal(quantity: number, unitPrice: number, vatRate: number) {
  const taxable = round2(quantity * unitPrice);
  const vat = round2(taxable * (vatRate / 100));
  return { taxable, vat, total: round2(taxable + vat) };
}

export function calculateDocumentTotals(
  items: { quantity: number; unitPrice: number; vatRate: number }[],
  vatArticle: VatArticle
) {
  // Article 11 businesses are VAT-exempt: no VAT is charged regardless of
  // the nominal line vat_rate stored against each item.
  const isExempt = vatArticle === "11";

  let taxable = 0;
  let vat = 0;
  for (const item of items) {
    const line = calculateLineTotal(item.quantity, item.unitPrice, isExempt ? 0 : item.vatRate);
    taxable = round2(taxable + line.taxable);
    vat = round2(vat + line.vat);
  }
  return { taxable, vat, total: round2(taxable + vat) };
}

export function isSimplifiedInvoiceEligible(totalInclVat: number): boolean {
  return totalInclVat < 100;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- vat.test.ts`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: VAT calculation library with Article 11 exemption and simplified-invoice rule"
```

---

## Task 4: Supabase client helpers + auth pages + business profile

**Files:**
- Create: `backend/lib/supabase/client.ts`, `backend/lib/supabase/server.ts`
- Create: `backend/lib/actions/business.ts`
- Create: `app/(auth)/login/page.tsx`, `app/(auth)/signup/page.tsx`
- Create: `app/(dashboard)/layout.tsx`, `app/(dashboard)/onboarding/page.tsx`
- Create: `middleware.ts`

**Interfaces:**
- Produces: `createBrowserClient()`, `createServerClient()` (async, reads cookies), server action `createBusinessProfile(formData: FormData): Promise<{ error?: string }>`, server action `getCurrentBusiness(): Promise<Business | null>`.
- Consumes: Supabase schema from Task 2 (`businesses` table).

- [ ] **Step 1: Write Supabase client helpers**

Create `backend/lib/supabase/client.ts`:

```typescript
"use client";
import { createBrowserClient } from "@supabase/ssr";

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
```

Create `backend/lib/supabase/server.ts`:

```typescript
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // called from a Server Component with no request context; safe to ignore
          }
        },
      },
    }
  );
}
```

- [ ] **Step 2: Write middleware to refresh auth sessions**

Create `middleware.ts`:

```typescript
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  await supabase.auth.getUser();
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
```

- [ ] **Step 3: Write the business profile server action**

Create `backend/lib/actions/business.ts`:

```typescript
"use server";
import { z } from "zod";
import { createClient } from "@/backend/lib/supabase/server";
import { redirect } from "next/navigation";

const businessSchema = z.object({
  name: z.string().min(1, "Business name is required"),
  vat_article: z.enum(["10", "11", "12"]),
  vat_number: z.string().optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
});

export async function createBusinessProfile(formData: FormData) {
  const parsed = businessSchema.safeParse({
    name: formData.get("name"),
    vat_article: formData.get("vat_article"),
    vat_number: formData.get("vat_number") || undefined,
    address: formData.get("address") || "",
    phone: formData.get("phone") || "",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("businesses").insert(parsed.data);
  if (error) {
    return { error: error.message };
  }
  redirect("/dashboard");
}

export async function getCurrentBusiness() {
  const supabase = await createClient();
  const { data } = await supabase.from("businesses").select("*").maybeSingle();
  return data;
}
```

- [ ] **Step 4: Write signup/login pages**

Create `app/(auth)/signup/page.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/client";

export default function SignupPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.auth.signUp({ email, password });
    if (error) {
      setError(error.message);
      return;
    }
    router.push("/onboarding");
  }

  return (
    <main className="mx-auto mt-24 max-w-sm">
      <h1 className="mb-6 text-2xl font-semibold">Create your Tallio account</h1>
      <form onSubmit={handleSubmit} className="space-y-4">
        <input
          type="email"
          required
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded border px-3 py-2"
        />
        <input
          type="password"
          required
          minLength={6}
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded border px-3 py-2"
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" className="w-full rounded bg-black py-2 text-white">
          Sign up
        </button>
      </form>
    </main>
  );
}
```

Create `app/(auth)/login/page.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      return;
    }
    router.push("/dashboard");
  }

  return (
    <main className="mx-auto mt-24 max-w-sm">
      <h1 className="mb-6 text-2xl font-semibold">Log in to Tallio</h1>
      <form onSubmit={handleSubmit} className="space-y-4">
        <input
          type="email"
          required
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded border px-3 py-2"
        />
        <input
          type="password"
          required
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded border px-3 py-2"
        />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" className="w-full rounded bg-black py-2 text-white">
          Log in
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 5: Write onboarding page (business profile form) and dashboard layout**

Create `app/(dashboard)/onboarding/page.tsx`:

```tsx
import { createBusinessProfile } from "@/backend/lib/actions/business";

export default function OnboardingPage() {
  return (
    <main className="mx-auto mt-24 max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Set up your business</h1>
      <form action={createBusinessProfile} className="space-y-4">
        <input name="name" required placeholder="Business name" className="w-full rounded border px-3 py-2" />
        <select name="vat_article" required className="w-full rounded border px-3 py-2">
          <option value="10">Article 10 — VAT registered</option>
          <option value="11">Article 11 — exempt small undertaking</option>
          <option value="12">Article 12</option>
        </select>
        <input name="vat_number" placeholder="VAT number (e.g. MT12345678)" className="w-full rounded border px-3 py-2" />
        <input name="address" placeholder="Address" className="w-full rounded border px-3 py-2" />
        <input name="phone" placeholder="Phone" className="w-full rounded border px-3 py-2" />
        <button type="submit" className="w-full rounded bg-black py-2 text-white">
          Save and continue
        </button>
      </form>
    </main>
  );
}
```

Create `app/(dashboard)/layout.tsx`:

```tsx
import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const business = await getCurrentBusiness();
  if (!business) redirect("/onboarding");

  return (
    <div className="min-h-screen">
      <nav className="border-b px-6 py-4 flex gap-6">
        <Link href="/dashboard" className="font-semibold">{business.name}</Link>
        <Link href="/customers">Customers</Link>
        <Link href="/quotes">Quotes</Link>
        <Link href="/invoices">Invoices</Link>
      </nav>
      <div className="p-6">{children}</div>
    </div>
  );
}
```

- [ ] **Step 6: Verify manually**

Run: `npm run dev`, then in a browser: sign up at `/signup`, expect redirect to `/onboarding`, submit the business form, expect redirect to `/dashboard` (will 404/blank until Task 11 — that's expected at this point; confirm no server error and that a row was inserted with `npx supabase --workdir backend status` + a query via the Supabase Studio URL printed by `supabase status`, or `psql` if available).

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: auth pages, business onboarding, and session middleware"
```

---

## Task 5: Customer CRUD

**Files:**
- Create: `backend/lib/actions/customers.ts`
- Create: `app/(dashboard)/customers/page.tsx`, `app/(dashboard)/customers/new/page.tsx`, `app/(dashboard)/customers/[id]/edit/page.tsx`

**Interfaces:**
- Produces: server actions `createCustomer(formData)`, `updateCustomer(id: string, formData)`, `deleteCustomer(id: string)`, `listCustomers(): Promise<Customer[]>`.
- Consumes: `getCurrentBusiness()` from Task 4.

- [ ] **Step 1: Write the server actions**

Create `backend/lib/actions/customers.ts`:

```typescript
"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

const customerSchema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional().default(""),
  email: z.string().email().optional().or(z.literal("")),
  address: z.string().optional().default(""),
  vat_number: z.string().optional(),
  is_vat_registered: z.boolean().default(false),
});

function parseCustomerForm(formData: FormData) {
  return customerSchema.parse({
    name: formData.get("name"),
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    address: formData.get("address") ?? "",
    vat_number: formData.get("vat_number") || undefined,
    is_vat_registered: formData.get("is_vat_registered") === "on",
  });
}

export async function listCustomers() {
  const supabase = await createClient();
  const { data } = await supabase.from("customers").select("*").order("name");
  return data ?? [];
}

export async function createCustomer(formData: FormData) {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("No business found for current user");
  const parsed = parseCustomerForm(formData);

  const supabase = await createClient();
  const { error } = await supabase.from("customers").insert({ ...parsed, business_id: business.id });
  if (error) return { error: error.message };

  revalidatePath("/customers");
  redirect("/customers");
}

export async function updateCustomer(id: string, formData: FormData) {
  const parsed = parseCustomerForm(formData);
  const supabase = await createClient();
  const { error } = await supabase.from("customers").update(parsed).eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/customers");
  redirect("/customers");
}

export async function deleteCustomer(id: string) {
  const supabase = await createClient();
  await supabase.from("customers").delete().eq("id", id);
  revalidatePath("/customers");
}
```

- [ ] **Step 2: Write the customer list page**

Create `app/(dashboard)/customers/page.tsx`:

```tsx
import Link from "next/link";
import { listCustomers, deleteCustomer } from "@/backend/lib/actions/customers";

export default async function CustomersPage() {
  const customers = await listCustomers();

  return (
    <main>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Customers</h1>
        <Link href="/customers/new" className="rounded bg-black px-4 py-2 text-white">
          Add customer
        </Link>
      </div>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className="py-2">Name</th>
            <th className="py-2">Phone</th>
            <th className="py-2">Email</th>
            <th className="py-2"></th>
          </tr>
        </thead>
        <tbody>
          {customers.map((c) => (
            <tr key={c.id} className="border-b">
              <td className="py-2">{c.name}</td>
              <td className="py-2">{c.phone}</td>
              <td className="py-2">{c.email}</td>
              <td className="py-2 space-x-3">
                <Link href={`/customers/${c.id}/edit`} className="text-blue-600">Edit</Link>
                <form action={deleteCustomer.bind(null, c.id)} className="inline">
                  <button type="submit" className="text-red-600">Delete</button>
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
```

- [ ] **Step 3: Write the new/edit customer forms**

Create `app/(dashboard)/customers/new/page.tsx`:

```tsx
import { createCustomer } from "@/backend/lib/actions/customers";

export default function NewCustomerPage() {
  return (
    <main className="max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Add customer</h1>
      <form action={createCustomer} className="space-y-4">
        <input name="name" required placeholder="Name" className="w-full rounded border px-3 py-2" />
        <input name="phone" placeholder="Phone" className="w-full rounded border px-3 py-2" />
        <input name="email" type="email" placeholder="Email" className="w-full rounded border px-3 py-2" />
        <input name="address" placeholder="Address" className="w-full rounded border px-3 py-2" />
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_vat_registered" /> VAT-registered (B2B)
        </label>
        <input name="vat_number" placeholder="Customer VAT number" className="w-full rounded border px-3 py-2" />
        <button type="submit" className="w-full rounded bg-black py-2 text-white">Save</button>
      </form>
    </main>
  );
}
```

Create `app/(dashboard)/customers/[id]/edit/page.tsx`:

```tsx
import { createClient } from "@/backend/lib/supabase/server";
import { updateCustomer } from "@/backend/lib/actions/customers";
import { notFound } from "next/navigation";

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: customer } = await supabase.from("customers").select("*").eq("id", id).single();
  if (!customer) notFound();

  const updateWithId = updateCustomer.bind(null, id);

  return (
    <main className="max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Edit customer</h1>
      <form action={updateWithId} className="space-y-4">
        <input name="name" required defaultValue={customer.name} className="w-full rounded border px-3 py-2" />
        <input name="phone" defaultValue={customer.phone} className="w-full rounded border px-3 py-2" />
        <input name="email" type="email" defaultValue={customer.email ?? ""} className="w-full rounded border px-3 py-2" />
        <input name="address" defaultValue={customer.address} className="w-full rounded border px-3 py-2" />
        <label className="flex items-center gap-2">
          <input type="checkbox" name="is_vat_registered" defaultChecked={customer.is_vat_registered} /> VAT-registered (B2B)
        </label>
        <input name="vat_number" defaultValue={customer.vat_number ?? ""} className="w-full rounded border px-3 py-2" />
        <button type="submit" className="w-full rounded bg-black py-2 text-white">Save</button>
      </form>
    </main>
  );
}
```

- [ ] **Step 4: Verify manually**

Run: `npm run dev`, log in, visit `/customers/new`, create a customer, confirm it appears in `/customers`, edit it, confirm changes persist, delete it, confirm it disappears.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: customer CRUD"
```

---

## Task 6: Quote builder

**Files:**
- Create: `backend/lib/actions/quotes.ts`
- Create: `app/(dashboard)/quotes/page.tsx`, `app/(dashboard)/quotes/new/page.tsx`, `app/(dashboard)/quotes/[id]/page.tsx`, `app/(dashboard)/quotes/[id]/edit/page.tsx`
- Create: `frontend/components/QuoteItemsEditor.tsx`

**Interfaces:**
- Produces: server actions `createQuote(formData)`, `updateQuoteStatus(id, status)`, `listQuotes()`, `getQuote(id)`.
- Consumes: `calculateDocumentTotals` from Task 3, `getCurrentBusiness` from Task 4, `listCustomers` from Task 5.

- [ ] **Step 1: Write the quote server actions**

Create `backend/lib/actions/quotes.ts`:

```typescript
"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";
import { calculateDocumentTotals } from "@/backend/lib/vat/calculate";

const itemSchema = z.object({
  description: z.string().min(1),
  quantity: z.coerce.number().positive(),
  unit_price: z.coerce.number().nonnegative(),
  vat_rate: z.coerce.number(),
});

export async function listQuotes() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("quotes")
    .select("*, customers(name)")
    .order("created_at", { ascending: false });
  return data ?? [];
}

export async function getQuote(id: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("quotes")
    .select("*, customers(*), quote_items(*)")
    .eq("id", id)
    .single();
  return data;
}

export async function createQuote(formData: FormData) {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("No business found for current user");

  const customerId = formData.get("customer_id") as string;
  const notes = (formData.get("notes") as string) ?? "";
  const itemsRaw = JSON.parse(formData.get("items") as string);
  const items = z.array(itemSchema).parse(itemsRaw);

  const totals = calculateDocumentTotals(
    items.map((i) => ({ quantity: i.quantity, unitPrice: i.unit_price, vatRate: i.vat_rate })),
    business.vat_article
  );

  const supabase = await createClient();
  const { data: quote, error } = await supabase
    .from("quotes")
    .insert({
      business_id: business.id,
      customer_id: customerId,
      notes,
      total_excl_vat: totals.taxable,
      total_incl_vat: totals.total,
    })
    .select()
    .single();
  if (error) return { error: error.message };

  const { error: itemsError } = await supabase.from("quote_items").insert(
    items.map((i) => ({
      quote_id: quote.id,
      description: i.description,
      quantity: i.quantity,
      unit_price: i.unit_price,
      vat_rate: i.vat_rate,
    }))
  );
  if (itemsError) return { error: itemsError.message };

  revalidatePath("/quotes");
  redirect(`/quotes/${quote.id}`);
}

export async function updateQuoteStatus(id: string, status: "draft" | "sent" | "accepted" | "declined" | "expired") {
  const supabase = await createClient();
  await supabase.from("quotes").update({ status }).eq("id", id);
  revalidatePath(`/quotes/${id}`);
  revalidatePath("/quotes");
}
```

- [ ] **Step 2: Write the shared line-item editor component**

Create `frontend/components/QuoteItemsEditor.tsx`:

```tsx
"use client";
import { useState } from "react";

type Item = { description: string; quantity: number; unit_price: number; vat_rate: number };

export function QuoteItemsEditor({ name }: { name: string }) {
  const [items, setItems] = useState<Item[]>([
    { description: "", quantity: 1, unit_price: 0, vat_rate: 18 },
  ]);

  function updateItem(index: number, field: keyof Item, value: string) {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? { ...item, [field]: field === "description" ? value : Number(value) }
          : item
      )
    );
  }

  function addItem() {
    setItems((prev) => [...prev, { description: "", quantity: 1, unit_price: 0, vat_rate: 18 }]);
  }

  function removeItem(index: number) {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-3">
      <input type="hidden" name={name} value={JSON.stringify(items)} />
      {items.map((item, i) => (
        <div key={i} className="flex gap-2">
          <input
            placeholder="Description"
            value={item.description}
            onChange={(e) => updateItem(i, "description", e.target.value)}
            className="flex-1 rounded border px-2 py-1"
          />
          <input
            type="number"
            placeholder="Qty"
            value={item.quantity}
            onChange={(e) => updateItem(i, "quantity", e.target.value)}
            className="w-20 rounded border px-2 py-1"
          />
          <input
            type="number"
            placeholder="Unit price"
            value={item.unit_price}
            onChange={(e) => updateItem(i, "unit_price", e.target.value)}
            className="w-28 rounded border px-2 py-1"
          />
          <select
            value={item.vat_rate}
            onChange={(e) => updateItem(i, "vat_rate", e.target.value)}
            className="w-24 rounded border px-2 py-1"
          >
            {[18, 12, 7, 5, 0].map((rate) => (
              <option key={rate} value={rate}>{rate}%</option>
            ))}
          </select>
          <button type="button" onClick={() => removeItem(i)} className="text-red-600">✕</button>
        </div>
      ))}
      <button type="button" onClick={addItem} className="text-sm text-blue-600">+ Add line item</button>
    </div>
  );
}
```

- [ ] **Step 3: Write the quote list, new-quote, and detail pages**

Create `app/(dashboard)/quotes/page.tsx`:

```tsx
import Link from "next/link";
import { listQuotes } from "@/backend/lib/actions/quotes";

export default async function QuotesPage() {
  const quotes = await listQuotes();

  return (
    <main>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Quotes</h1>
        <Link href="/quotes/new" className="rounded bg-black px-4 py-2 text-white">New quote</Link>
      </div>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className="py-2">Customer</th>
            <th className="py-2">Status</th>
            <th className="py-2">Total incl. VAT</th>
            <th className="py-2"></th>
          </tr>
        </thead>
        <tbody>
          {quotes.map((q: any) => (
            <tr key={q.id} className="border-b">
              <td className="py-2">{q.customers?.name}</td>
              <td className="py-2">{q.status}</td>
              <td className="py-2">€{q.total_incl_vat}</td>
              <td className="py-2"><Link href={`/quotes/${q.id}`} className="text-blue-600">View</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
```

Create `app/(dashboard)/quotes/new/page.tsx`:

```tsx
import { createQuote } from "@/backend/lib/actions/quotes";
import { listCustomers } from "@/backend/lib/actions/customers";
import { QuoteItemsEditor } from "@/frontend/components/QuoteItemsEditor";

export default async function NewQuotePage() {
  const customers = await listCustomers();

  return (
    <main className="max-w-2xl">
      <h1 className="mb-6 text-2xl font-semibold">New quote</h1>
      <form action={createQuote} className="space-y-4">
        <select name="customer_id" required className="w-full rounded border px-3 py-2">
          <option value="">Select a customer</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <textarea name="notes" placeholder="Notes" className="w-full rounded border px-3 py-2" />
        <QuoteItemsEditor name="items" />
        <button type="submit" className="rounded bg-black px-4 py-2 text-white">Save draft</button>
      </form>
    </main>
  );
}
```

Create `app/(dashboard)/quotes/[id]/page.tsx`:

```tsx
import { getQuote, updateQuoteStatus } from "@/backend/lib/actions/quotes";
import { notFound } from "next/navigation";
import Link from "next/link";

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quote = await getQuote(id);
  if (!quote) notFound();

  const markSent = async () => {
    "use server";
    await updateQuoteStatus(id, "sent");
  };

  return (
    <main className="max-w-2xl">
      <h1 className="mb-2 text-2xl font-semibold">Quote for {quote.customers.name}</h1>
      <p className="mb-4 text-sm text-gray-600">Status: {quote.status}</p>
      <table className="w-full border-collapse text-left mb-4">
        <thead>
          <tr className="border-b"><th>Description</th><th>Qty</th><th>Unit price</th><th>VAT</th></tr>
        </thead>
        <tbody>
          {quote.quote_items.map((item: any) => (
            <tr key={item.id} className="border-b">
              <td>{item.description}</td><td>{item.quantity}</td><td>€{item.unit_price}</td><td>{item.vat_rate}%</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mb-4 font-semibold">Total incl. VAT: €{quote.total_incl_vat}</p>
      <div className="flex gap-3">
        <a href={`/api/pdf/quote/${quote.id}`} target="_blank" className="rounded border px-4 py-2">
          Download PDF
        </a>
        {quote.status === "draft" && (
          <form action={markSent}>
            <button type="submit" className="rounded bg-black px-4 py-2 text-white">Mark as sent</button>
          </form>
        )}
        <Link href={`/quotes/${quote.id}/send`} className="rounded border px-4 py-2">Send via WhatsApp</Link>
        <Link href={`/quotes/${quote.id}/convert`} className="rounded border px-4 py-2">Convert to invoice</Link>
      </div>
    </main>
  );
}
```

- [ ] **Step 4: Verify manually**

Run: `npm run dev`, create a quote with 2 line items at different VAT rates, confirm the detail page shows correct totals matching `calculateDocumentTotals`.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: quote builder with line items and status transitions"
```

---

## Task 7: Quote PDF generation

**Files:**
- Create: `backend/lib/pdf/document-styles.ts`
- Create: `backend/lib/pdf/quote-template.tsx`
- Create: `app/api/pdf/quote/[id]/route.ts`

**Interfaces:**
- Produces: `GET /api/pdf/quote/:id` returning `application/pdf`.
- Consumes: `getQuote` from Task 6, `getCurrentBusiness` from Task 4.

- [ ] **Step 1: Write shared PDF styles**

Create `backend/lib/pdf/document-styles.ts`:

```typescript
import { StyleSheet } from "@react-pdf/renderer";

export const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Helvetica" },
  header: { marginBottom: 20 },
  title: { fontSize: 18, marginBottom: 4 },
  row: { flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  table: { display: "flex", width: "auto", marginTop: 12 },
  tableRow: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: "#ccc", paddingVertical: 4 },
  tableHeader: { fontWeight: 700, borderBottomWidth: 2, borderBottomColor: "#000" },
  col: { flex: 1 },
  colNarrow: { width: 60 },
  totals: { marginTop: 16, alignItems: "flex-end" },
  notation: { marginTop: 16, fontStyle: "italic", fontSize: 9 },
});
```

- [ ] **Step 2: Write the quote PDF template**

Create `backend/lib/pdf/quote-template.tsx`:

```tsx
import { Document, Page, Text, View } from "@react-pdf/renderer";
import { styles } from "./document-styles";

type QuotePdfProps = {
  business: { name: string; address: string; vat_number: string | null; vat_article: string };
  customer: { name: string; address: string; vat_number: string | null };
  quote: { id: string; issue_date: string; notes: string; total_excl_vat: number; total_incl_vat: number };
  items: { description: string; quantity: number; unit_price: number; vat_rate: number }[];
};

export function QuotePdf({ business, customer, quote, items }: QuotePdfProps) {
  const showVat = business.vat_article !== "11";

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>Quote</Text>
          <Text>{business.name}</Text>
          <Text>{business.address}</Text>
          {business.vat_number && <Text>VAT: {business.vat_number}</Text>}
        </View>

        <View style={styles.row}>
          <View>
            <Text>Bill to:</Text>
            <Text>{customer.name}</Text>
            <Text>{customer.address}</Text>
            {customer.vat_number && <Text>VAT: {customer.vat_number}</Text>}
          </View>
          <View>
            <Text>Date: {quote.issue_date}</Text>
          </View>
        </View>

        <View style={styles.table}>
          <View style={[styles.tableRow, styles.tableHeader]}>
            <Text style={styles.col}>Description</Text>
            <Text style={styles.colNarrow}>Qty</Text>
            <Text style={styles.colNarrow}>Unit price</Text>
            {showVat && <Text style={styles.colNarrow}>VAT %</Text>}
          </View>
          {items.map((item, i) => (
            <View style={styles.tableRow} key={i}>
              <Text style={styles.col}>{item.description}</Text>
              <Text style={styles.colNarrow}>{item.quantity}</Text>
              <Text style={styles.colNarrow}>€{item.unit_price.toFixed(2)}</Text>
              {showVat && <Text style={styles.colNarrow}>{item.vat_rate}%</Text>}
            </View>
          ))}
        </View>

        <View style={styles.totals}>
          {showVat && <Text>Subtotal excl. VAT: €{quote.total_excl_vat.toFixed(2)}</Text>}
          <Text style={{ fontWeight: 700 }}>Total: €{quote.total_incl_vat.toFixed(2)}</Text>
        </View>

        {quote.notes && <Text style={styles.notation}>{quote.notes}</Text>}
      </Page>
    </Document>
  );
}
```

- [ ] **Step 3: Write the route handler**

Create `app/api/pdf/quote/[id]/route.ts`:

```typescript
export const runtime = "nodejs";
import { renderToBuffer } from "@react-pdf/renderer";
import { createClient } from "@/backend/lib/supabase/server";
import { QuotePdf } from "@/backend/lib/pdf/quote-template";
import { NextResponse } from "next/server";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: quote } = await supabase
    .from("quotes")
    .select("*, customers(*), quote_items(*)")
    .eq("id", id)
    .single();
  if (!quote) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: business } = await supabase.from("businesses").select("*").eq("id", quote.business_id).single();
  if (!business) return NextResponse.json({ error: "Business not found" }, { status: 404 });

  const buffer = await renderToBuffer(
    <QuotePdf
      business={business}
      customer={quote.customers}
      quote={quote}
      items={quote.quote_items}
    />
  );

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="quote-${id}.pdf"`,
    },
  });
}
```

Rename the file extension to `.tsx` since it contains JSX: `app/api/pdf/quote/[id]/route.tsx`.

- [ ] **Step 4: Verify manually**

Run: `npm run dev`, open `/api/pdf/quote/<a real quote id>` in a browser, confirm a valid PDF renders with correct line items and totals, and that an Article 11 test business's quote PDF hides the VAT column.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: quote PDF generation with Article 11 VAT-column suppression"
```

---

## Task 8: WhatsApp send flow

**Files:**
- Create: `app/(dashboard)/quotes/[id]/send/page.tsx`

**Interfaces:**
- Produces: a page that builds a `https://wa.me/<phone>?text=<encoded message>` link pointing to the quote PDF.
- Consumes: `getQuote` from Task 6.

- [ ] **Step 1: Write the send page**

Create `app/(dashboard)/quotes/[id]/send/page.tsx`:

```tsx
import { getQuote } from "@/backend/lib/actions/quotes";
import { notFound } from "next/navigation";

function toWhatsAppPhone(phone: string): string {
  return phone.replace(/[^0-9]/g, "");
}

export default async function SendQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quote = await getQuote(id);
  if (!quote) notFound();

  const pdfUrl = `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/api/pdf/quote/${id}`;
  const message = `Hi ${quote.customers.name}, here's your quote for €${quote.total_incl_vat}: ${pdfUrl}`;
  const waLink = `https://wa.me/${toWhatsAppPhone(quote.customers.phone)}?text=${encodeURIComponent(message)}`;

  return (
    <main className="max-w-md">
      <h1 className="mb-4 text-2xl font-semibold">Send quote via WhatsApp</h1>
      <p className="mb-4 text-sm text-gray-600">Preview message:</p>
      <p className="mb-6 rounded border bg-gray-50 p-3">{message}</p>
      <a href={waLink} target="_blank" className="rounded bg-green-600 px-4 py-2 text-white inline-block">
        Open in WhatsApp
      </a>
    </main>
  );
}
```

- [ ] **Step 2: Add `NEXT_PUBLIC_APP_URL` to env files**

Add to `.env.local` and `.env.local.example`: `NEXT_PUBLIC_APP_URL=http://localhost:3000`

- [ ] **Step 3: Verify manually**

Run: `npm run dev`, open a quote's send page, confirm the message preview is correct and the "Open in WhatsApp" link has the right `wa.me` URL structure (inspect the href — actual WhatsApp delivery can't be tested without a real phone number, so verifying the URL/message construction is the testable boundary here).

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: WhatsApp send flow via wa.me deep link"
```

---

## Task 9: Quote → Invoice conversion

**Files:**
- Create: `backend/lib/actions/invoices.ts`
- Create: `app/(dashboard)/quotes/[id]/convert/page.tsx`
- Test: `tests/invoice-numbering.test.ts`

**Interfaces:**
- Produces: server action `convertQuoteToInvoice(quoteId: string, formData: FormData)`, calling the `create_invoice` RPC from Task 2.
- Consumes: `create_invoice` RPC (Task 2), `getQuote` (Task 6).

- [ ] **Step 1: Write the integration test for gapless numbering under concurrency**

Create `tests/invoice-numbering.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { createTestBusiness } from "./helpers/supabase-test-client";

describe("sequential invoice numbering", () => {
  it("assigns gapless, unique sequence numbers under concurrent creation", async () => {
    const biz = await createTestBusiness();
    const { data: customer } = await biz.userClient
      .from("customers")
      .insert({ business_id: biz.business.id, name: "Concurrent Test Customer" })
      .select()
      .single();

    const items = [{ description: "Labour", quantity: 1, unit_price: 100, vat_rate: 18 }];

    const results = await Promise.all(
      Array.from({ length: 5 }).map(() =>
        biz.userClient.rpc("create_invoice", {
          p_business_id: biz.business.id,
          p_customer_id: customer!.id,
          p_quote_id: null,
          p_issue_date: new Date().toISOString().slice(0, 10),
          p_supply_date: null,
          p_notation: "none",
          p_items: items,
        })
      )
    );

    for (const r of results) expect(r.error).toBeNull();

    const numbers = results.map((r) => r.data.sequence_number).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5]);
  });

  it("never burns a number on a failed invoice creation (invalid customer)", async () => {
    const biz = await createTestBusiness();

    const { error } = await biz.userClient.rpc("create_invoice", {
      p_business_id: biz.business.id,
      p_customer_id: "00000000-0000-0000-0000-000000000000",
      p_quote_id: null,
      p_issue_date: new Date().toISOString().slice(0, 10),
      p_supply_date: null,
      p_notation: "none",
      p_items: [{ description: "x", quantity: 1, unit_price: 1, vat_rate: 18 }],
    });
    expect(error).not.toBeNull();

    const { data: business } = await biz.userClient
      .from("businesses")
      .select("next_invoice_number")
      .eq("id", biz.business.id)
      .single();
    // The counter was incremented then the invoice insert failed on the FK
    // constraint, rolling back the whole function call including the counter update.
    expect(business!.next_invoice_number).toBe(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- invoice-numbering.test.ts`
Expected: FAIL — `create_invoice` RPC not callable via this client shape yet, or customer FK doesn't exist yet in this test's business (confirm the actual failure is about the invoice insert FK, not a missing function — the function already exists from Task 2).

If Task 2's RPC and schema are already correct, this test should mostly pass already; this task's real job is to expose the same RPC through the app layer. Run it here to confirm the RPC's transactional behavior before wiring the UI.

- [ ] **Step 3: Fix if needed and verify it passes**

Run: `npm test -- invoice-numbering.test.ts`
Expected: both tests PASS. If the second test fails because Postgres doesn't roll back the counter update on a later statement failure within the same function call, that means the function needs `exception` handling — but per Postgres semantics, an unhandled exception inside a `plpgsql` function aborts the entire function's effects atomically, so no fix should be needed. If it does fail, re-check the migration from Task 2 was applied via `npx supabase --workdir backend db reset`.

- [ ] **Step 4: Write the app-layer server action**

Create `backend/lib/actions/invoices.ts`:

```typescript
"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

const notationSchema = z.enum(["none", "cash_accounting", "self_billing", "reverse_charge", "triangulation"]);

export async function convertQuoteToInvoice(quoteId: string, formData: FormData) {
  const business = await getCurrentBusiness();
  if (!business) throw new Error("No business found for current user");

  const supabase = await createClient();
  const { data: quote } = await supabase
    .from("quotes")
    .select("*, quote_items(*)")
    .eq("id", quoteId)
    .single();
  if (!quote) throw new Error("Quote not found");

  const notation = notationSchema.parse(formData.get("notation") ?? "none");
  const supplyDate = (formData.get("supply_date") as string) || null;

  const { data: invoice, error } = await supabase.rpc("create_invoice", {
    p_business_id: business.id,
    p_customer_id: quote.customer_id,
    p_quote_id: quote.id,
    p_issue_date: new Date().toISOString().slice(0, 10),
    p_supply_date: supplyDate,
    p_notation: notation,
    p_items: quote.quote_items.map((i: any) => ({
      description: i.description,
      quantity: i.quantity,
      unit_price: i.unit_price,
      vat_rate: i.vat_rate,
    })),
  });
  if (error) return { error: error.message };

  await supabase.from("quotes").update({ status: "accepted" }).eq("id", quoteId);

  revalidatePath("/invoices");
  redirect(`/invoices/${invoice.id}`);
}

export async function getInvoice(id: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("invoices")
    .select("*, customers(*), invoice_items(*)")
    .eq("id", id)
    .single();
  return data;
}

export async function listInvoices() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("invoices")
    .select("*, customers(name)")
    .order("sequence_number", { ascending: false });
  return data ?? [];
}
```

- [ ] **Step 5: Write the conversion page**

Create `app/(dashboard)/quotes/[id]/convert/page.tsx`:

```tsx
import { getQuote } from "@/backend/lib/actions/quotes";
import { convertQuoteToInvoice } from "@/backend/lib/actions/invoices";
import { notFound } from "next/navigation";

export default async function ConvertQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const quote = await getQuote(id);
  if (!quote) notFound();

  const convert = convertQuoteToInvoice.bind(null, id);

  return (
    <main className="max-w-md">
      <h1 className="mb-6 text-2xl font-semibold">Convert to invoice</h1>
      <form action={convert} className="space-y-4">
        <label className="block">
          Supply date (leave blank if same as issue date)
          <input type="date" name="supply_date" className="mt-1 w-full rounded border px-3 py-2" />
        </label>
        <select name="notation" className="w-full rounded border px-3 py-2">
          <option value="none">No special notation</option>
          <option value="cash_accounting">Cash Accounting</option>
          <option value="self_billing">Self-billing</option>
          <option value="reverse_charge">Reverse charge</option>
          <option value="triangulation">Triangulation</option>
        </select>
        <button type="submit" className="rounded bg-black px-4 py-2 text-white">
          Create invoice #{quote.business_id ? "" : ""}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 6: Verify manually**

Run: `npm run dev`, create a quote, convert it to an invoice, confirm the invoice's `sequence_number` is correct and increments across multiple conversions, and that the quote's status flips to `accepted`.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: quote-to-invoice conversion with atomic sequential numbering"
```

---

## Task 10: Invoice PDF generation

**Files:**
- Create: `backend/lib/pdf/invoice-template.tsx`
- Create: `app/api/pdf/invoice/[id]/route.tsx`

**Interfaces:**
- Produces: `GET /api/pdf/invoice/:id` returning `application/pdf`, matching the Malta compliance checklist in `plan.md`.
- Consumes: `getInvoice` from Task 9.

- [ ] **Step 1: Write the invoice PDF template**

Create `backend/lib/pdf/invoice-template.tsx`:

```tsx
import { Document, Page, Text, View } from "@react-pdf/renderer";
import { styles } from "./document-styles";
import { isSimplifiedInvoiceEligible } from "@/backend/lib/vat/calculate";

type InvoicePdfProps = {
  business: { name: string; address: string; vat_number: string | null; vat_article: string };
  customer: { name: string; address: string; vat_number: string | null; is_vat_registered: boolean };
  invoice: {
    id: string; sequence_number: number; issue_date: string; supply_date: string | null;
    taxable_amount: number; vat_amount: number; total_amount: number; notation: string;
  };
  items: { description: string; quantity: number; unit_price: number; vat_rate: number }[];
};

const NOTATION_LABELS: Record<string, string> = {
  cash_accounting: "Cash Accounting",
  self_billing: "Self-billing invoice — issued under prior written agreement",
  reverse_charge: "Reverse charge — VAT to be accounted for by the recipient",
  triangulation: "Intra-EU triangulation transaction",
};

export function InvoicePdf({ business, customer, invoice, items }: InvoicePdfProps) {
  const showVat = business.vat_article !== "11";
  const simplified = isSimplifiedInvoiceEligible(invoice.total_amount);

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>{simplified ? "Simplified Tax Invoice" : "Tax Invoice"}</Text>
          <Text>Invoice #: {invoice.sequence_number}</Text>
          <Text>{business.name}</Text>
          <Text>{business.address}</Text>
          {business.vat_number && <Text>Supplier VAT: {business.vat_number}</Text>}
        </View>

        <View style={styles.row}>
          <View>
            <Text>Bill to:</Text>
            <Text>{customer.name}</Text>
            <Text>{customer.address}</Text>
            {customer.is_vat_registered && customer.vat_number && (
              <Text>Customer VAT: {customer.vat_number}</Text>
            )}
          </View>
          <View>
            <Text>Date of issue: {invoice.issue_date}</Text>
            {invoice.supply_date && invoice.supply_date !== invoice.issue_date && (
              <Text>Date of supply: {invoice.supply_date}</Text>
            )}
          </View>
        </View>

        <View style={styles.table}>
          <View style={[styles.tableRow, styles.tableHeader]}>
            <Text style={styles.col}>Description</Text>
            <Text style={styles.colNarrow}>Qty</Text>
            <Text style={styles.colNarrow}>Unit price excl. VAT</Text>
            {showVat && <Text style={styles.colNarrow}>VAT rate</Text>}
          </View>
          {items.map((item, i) => (
            <View style={styles.tableRow} key={i}>
              <Text style={styles.col}>{item.description}</Text>
              <Text style={styles.colNarrow}>{item.quantity}</Text>
              <Text style={styles.colNarrow}>€{item.unit_price.toFixed(2)}</Text>
              {showVat && <Text style={styles.colNarrow}>{item.vat_rate}%</Text>}
            </View>
          ))}
        </View>

        <View style={styles.totals}>
          <Text>Taxable amount: €{invoice.taxable_amount.toFixed(2)}</Text>
          {showVat && <Text>Total VAT payable: €{invoice.vat_amount.toFixed(2)}</Text>}
          <Text style={{ fontWeight: 700 }}>Total: €{invoice.total_amount.toFixed(2)}</Text>
        </View>

        {invoice.notation !== "none" && (
          <Text style={styles.notation}>{NOTATION_LABELS[invoice.notation]}</Text>
        )}
      </Page>
    </Document>
  );
}
```

- [ ] **Step 2: Write the route handler**

Create `app/api/pdf/invoice/[id]/route.tsx`:

```typescript
export const runtime = "nodejs";
import { renderToBuffer } from "@react-pdf/renderer";
import { createClient } from "@/backend/lib/supabase/server";
import { InvoicePdf } from "@/backend/lib/pdf/invoice-template";
import { NextResponse } from "next/server";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: invoice } = await supabase
    .from("invoices")
    .select("*, customers(*), invoice_items(*)")
    .eq("id", id)
    .single();
  if (!invoice) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { data: business } = await supabase.from("businesses").select("*").eq("id", invoice.business_id).single();
  if (!business) return NextResponse.json({ error: "Business not found" }, { status: 404 });

  const buffer = await renderToBuffer(
    <InvoicePdf
      business={business}
      customer={invoice.customers}
      invoice={invoice}
      items={invoice.invoice_items}
    />
  );

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="invoice-${invoice.sequence_number}.pdf"`,
    },
  });
}
```

- [ ] **Step 3: Verify against the Malta compliance checklist manually**

Run: `npm run dev`, generate an invoice PDF, and check it off against every item in `plan.md`'s "Malta VAT invoice compliance" checklist: sequential number, issue date, supply date (if different), supplier name/address/VAT, customer name/address/VAT (if B2B), line descriptions/qty/unit price excl. VAT, taxable amount separate from VAT, VAT rate per line, total VAT payable, and the correct notation label for each of the four special cases (test by creating one invoice per notation value). Also verify an Article 11 business's invoice hides all VAT fields and figures.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: invoice PDF generation matching Malta compliance checklist"
```

---

## Task 11: Payment recording

**Files:**
- Create: `backend/lib/actions/payments.ts`
- Create: `app/(dashboard)/invoices/page.tsx`, `app/(dashboard)/invoices/[id]/page.tsx`

**Interfaces:**
- Produces: server action `recordPayment(invoiceId: string, formData: FormData)`.
- Consumes: `getInvoice`, `listInvoices` from Task 9.

- [ ] **Step 1: Write the payment server action**

Create `backend/lib/actions/payments.ts`:

```typescript
"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/backend/lib/supabase/server";

const paymentSchema = z.object({
  amount: z.coerce.number().positive(),
  method: z.enum(["bank_transfer", "card", "cash"]),
  paid_date: z.string().min(1),
  reference: z.string().optional(),
});

export async function recordPayment(invoiceId: string, formData: FormData) {
  const parsed = paymentSchema.parse({
    amount: formData.get("amount"),
    method: formData.get("method"),
    paid_date: formData.get("paid_date"),
    reference: formData.get("reference") || undefined,
  });

  const supabase = await createClient();
  const { error } = await supabase.from("payments").insert({ ...parsed, invoice_id: invoiceId });
  if (error) return { error: error.message };

  const { data: invoice } = await supabase.from("invoices").select("total_amount").eq("id", invoiceId).single();
  const { data: payments } = await supabase.from("payments").select("amount").eq("invoice_id", invoiceId);
  const totalPaid = (payments ?? []).reduce((sum, p) => sum + Number(p.amount), 0);

  if (invoice && totalPaid >= Number(invoice.total_amount)) {
    await supabase.from("invoices").update({ status: "paid" }).eq("id", invoiceId);
  }

  revalidatePath(`/invoices/${invoiceId}`);
  revalidatePath("/invoices");
}
```

- [ ] **Step 2: Write the invoice list and detail pages**

Create `app/(dashboard)/invoices/page.tsx`:

```tsx
import Link from "next/link";
import { listInvoices } from "@/backend/lib/actions/invoices";

export default async function InvoicesPage() {
  const invoices = await listInvoices();

  return (
    <main>
      <h1 className="mb-4 text-2xl font-semibold">Invoices</h1>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b">
            <th className="py-2">#</th>
            <th className="py-2">Customer</th>
            <th className="py-2">Status</th>
            <th className="py-2">Total</th>
            <th className="py-2"></th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((inv: any) => (
            <tr key={inv.id} className="border-b">
              <td className="py-2">{inv.sequence_number}</td>
              <td className="py-2">{inv.customers?.name}</td>
              <td className="py-2">{inv.status}</td>
              <td className="py-2">€{inv.total_amount}</td>
              <td className="py-2"><Link href={`/invoices/${inv.id}`} className="text-blue-600">View</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
```

Create `app/(dashboard)/invoices/[id]/page.tsx`:

```tsx
import { getInvoice } from "@/backend/lib/actions/invoices";
import { recordPayment } from "@/backend/lib/actions/payments";
import { notFound } from "next/navigation";

export default async function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const invoice = await getInvoice(id);
  if (!invoice) notFound();

  const record = recordPayment.bind(null, id);

  return (
    <main className="max-w-2xl">
      <h1 className="mb-2 text-2xl font-semibold">Invoice #{invoice.sequence_number}</h1>
      <p className="mb-4 text-sm text-gray-600">Status: {invoice.status} — Customer: {invoice.customers.name}</p>
      <p className="mb-6 font-semibold">Total: €{invoice.total_amount}</p>

      <a href={`/api/pdf/invoice/${invoice.id}`} target="_blank" className="rounded border px-4 py-2 inline-block mb-6">
        Download PDF
      </a>

      {invoice.status !== "paid" && (
        <form action={record} className="space-y-4 max-w-sm border-t pt-4">
          <h2 className="font-semibold">Record payment</h2>
          <input name="amount" type="number" step="0.01" required placeholder="Amount" className="w-full rounded border px-3 py-2" />
          <select name="method" required className="w-full rounded border px-3 py-2">
            <option value="bank_transfer">Bank transfer</option>
            <option value="card">Card</option>
            <option value="cash">Cash</option>
          </select>
          <input name="paid_date" type="date" required className="w-full rounded border px-3 py-2" />
          <input name="reference" placeholder="Reference (optional)" className="w-full rounded border px-3 py-2" />
          <button type="submit" className="rounded bg-black px-4 py-2 text-white">Record payment</button>
        </form>
      )}
    </main>
  );
}
```

- [ ] **Step 3: Verify manually**

Run: `npm run dev`, open an unpaid invoice, record a partial payment, confirm status stays `unpaid`; record the remaining balance, confirm status flips to `paid`.

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: payment recording with automatic paid-status transition"
```

---

## Task 12: Dashboard

**Files:**
- Create: `app/(dashboard)/dashboard/page.tsx`

**Interfaces:**
- Produces: the `/dashboard` landing page.
- Consumes: `listQuotes` (Task 6), `listInvoices` (Task 9).

- [ ] **Step 1: Write the dashboard page**

Create `app/(dashboard)/dashboard/page.tsx`:

```tsx
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

export default async function DashboardPage() {
  const business = await getCurrentBusiness();
  const supabase = await createClient();

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  const startOfMonthStr = startOfMonth.toISOString().slice(0, 10);

  const { data: quotedThisMonth } = await supabase
    .from("quotes")
    .select("total_incl_vat")
    .gte("issue_date", startOfMonthStr);

  const { data: outstandingInvoices } = await supabase
    .from("invoices")
    .select("total_amount")
    .in("status", ["unpaid", "overdue"]);

  const { data: paidInvoices } = await supabase
    .from("invoices")
    .select("total_amount")
    .eq("status", "paid")
    .gte("issue_date", startOfMonthStr);

  const sum = (rows: { [key: string]: any }[] | null, field: string) =>
    (rows ?? []).reduce((total, row) => total + Number(row[field]), 0);

  const quotedTotal = sum(quotedThisMonth, "total_incl_vat");
  const outstandingTotal = sum(outstandingInvoices, "total_amount");
  const paidTotal = sum(paidInvoices, "total_amount");

  return (
    <main>
      <h1 className="mb-6 text-2xl font-semibold">Welcome back, {business?.name}</h1>
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded border p-4">
          <p className="text-sm text-gray-600">Quoted this month</p>
          <p className="text-2xl font-semibold">€{quotedTotal.toFixed(2)}</p>
        </div>
        <div className="rounded border p-4">
          <p className="text-sm text-gray-600">Outstanding</p>
          <p className="text-2xl font-semibold">€{outstandingTotal.toFixed(2)}</p>
        </div>
        <div className="rounded border p-4">
          <p className="text-sm text-gray-600">Paid this month</p>
          <p className="text-2xl font-semibold">€{paidTotal.toFixed(2)}</p>
        </div>
      </div>
    </main>
  );
}
```

- [ ] **Step 2: Verify the full end-to-end flow manually**

Run: `npm run dev` and walk through, in a browser, start to finish: sign up → set up business profile → add a customer → create a quote with 2+ line items → download the quote PDF → view the WhatsApp send page → convert the quote to an invoice → download the invoice PDF → record a payment → confirm the dashboard totals reflect all of the above.

- [ ] **Step 3: Run the full test suite**

Run: `npm test`
Expected: all tests (`vat.test.ts`, `rls.test.ts`, `invoice-numbering.test.ts`) PASS.

- [ ] **Step 4: Update `review.md`**

Append a dated entry summarizing what was built in this pass (all 9 MVP items) and that billing/deployment remain deliberately out of scope.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: dashboard with quoted/outstanding/paid totals"
```

---

## Self-Review Notes

- **Spec coverage:** All 9 in-scope MVP items from `plan.md` map to tasks 4-12 (auth/business=4, customers=5, quote builder=6, quote PDF=7, WhatsApp=8, conversion=9, invoice PDF=10, payments=11, dashboard=12); Tasks 1-3 are foundational (scaffold, schema/RLS, VAT lib) that everything else depends on. Malta compliance checklist fields are covered explicitly in Task 10. Article 11 exemption and the simplified-invoice (<€100) rule are covered in Task 3 (logic) and Tasks 7/10 (PDF rendering).
- **Out of scope, confirmed deliberate:** Lemon Squeezy billing (item 10 of `plan.md`) and all deployment — per user decision during brainstorming, revisit as a separate task when ready.
- **Type/interface consistency:** `getCurrentBusiness()`, `listCustomers()`, `getQuote()`, `listQuotes()`, `getInvoice()`, `listInvoices()` signatures are used identically across the tasks that consume them.
