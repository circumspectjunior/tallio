import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  // Forward the real, server-known pathname to Server Components via the
  // *request* header channel (not response.headers -- that only reaches the
  // browser, never the render context that next/headers() reads from). We
  // build this from a fresh Headers() copy of the incoming request headers
  // and then overwrite x-pathname, so any client-supplied x-pathname value
  // is clobbered rather than passed through -- it must not be possible to
  // spoof this to bypass the onboarding-vs-dashboard route guard.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", request.nextUrl.pathname);

  let response = NextResponse.next({ request: { headers: requestHeaders } });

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
          // Re-derive the headers copy from request.headers *after* the
          // cookie mutation above, not from the outer requestHeaders
          // snapshot -- request.cookies.set() rewrites request's own Cookie
          // header, and if we reused the stale pre-refresh snapshot here,
          // this request's own downstream Server Component reads (cookies()
          // / headers() in the layout, etc.) would still see the old,
          // pre-refresh session for the remainder of this request/response
          // cycle, even though the browser's next request would be fine.
          const refreshedHeaders = new Headers(request.headers);
          refreshedHeaders.set("x-pathname", request.nextUrl.pathname);
          response = NextResponse.next({ request: { headers: refreshedHeaders } });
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
