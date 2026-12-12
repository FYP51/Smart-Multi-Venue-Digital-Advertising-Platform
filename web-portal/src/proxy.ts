// Runs before every page request (Next.js 16 "proxy", formerly "middleware").
//   - no valid session      -> /login (FR-1.4: re-authenticate)
//   - valid session         -> the 15-minute timer starts again (sliding expiry)
//   - logged in on /login   -> /dashboard
//   - /admin without ADMIN  -> /dashboard (quick check; pages check again in the DAL)
// Prefetch requests are excluded by the matcher, so only real navigation and form
// submits count as activity.
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth-config";
import { sessionCookieOptions, signSession, verifySessionToken } from "@/lib/session-token";

const PUBLIC_PATHS = ["/login"];

export default async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);

  // /auth/logout clears the cookie itself
  if (path.startsWith("/auth/")) return NextResponse.next();

  if (PUBLIC_PATHS.includes(path)) {
    if (session) return NextResponse.redirect(new URL("/dashboard", req.nextUrl));
    return NextResponse.next();
  }

  if (!session) {
    const url = new URL("/login", req.nextUrl);
    if (token) url.searchParams.set("reason", "expired"); // there was a session, and it ran out
    const res = NextResponse.redirect(url);
    if (token) res.cookies.delete(SESSION_COOKIE);
    return res;
  }

  if (path.startsWith("/admin") && session.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/dashboard?denied=1", req.nextUrl));
  }

  // Activity: issue a fresh token that expires SESSION_TIMEOUT_MINUTES from now
  const res = NextResponse.next();
  res.cookies.set(SESSION_COOKIE, await signSession(session), sessionCookieOptions());
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
