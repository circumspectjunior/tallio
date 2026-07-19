import { redirect } from "next/navigation";
import Link from "next/link";
import { headers } from "next/headers";
import { createClient } from "@/backend/lib/supabase/server";
import { getCurrentBusiness } from "@/backend/lib/actions/business";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const business = await getCurrentBusiness();

  // /onboarding is inside the (dashboard) route group so it shares this
  // layout (and the auth guard above), but it must stay reachable for a
  // logged-in user who doesn't have a business yet -- otherwise the
  // business-required redirect below would send /onboarding to itself and
  // loop forever. Everything else under (dashboard) still requires a business.
  const pathname = (await headers()).get("x-pathname") ?? "";
  if (!business) {
    if (pathname === "/onboarding") {
      return <div className="min-h-screen">{children}</div>;
    }
    redirect("/onboarding");
  }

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
