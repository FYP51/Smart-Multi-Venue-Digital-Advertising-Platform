// GET /auth/logout?reason=idle|ended
// Clears the session cookie and sends the user to the login page.
//   idle   the page's inactivity timer ran out (FR-1.4, SEC-3)
//   ended  the account was deactivated or deleted while logged in
import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth-config";
import { verifySessionToken } from "@/lib/session-token";
import { logAudit } from "@/lib/audit";

const REASONS = new Set(["idle", "ended"]);

export async function GET(req: NextRequest) {
  const reason = req.nextUrl.searchParams.get("reason") ?? "ended";
  const session = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (session && reason === "idle") {
    await logAudit(session.userId, "SESSION_TIMEOUT");
  }

  const url = new URL("/login", req.nextUrl);
  url.searchParams.set("reason", REASONS.has(reason) ? (reason === "idle" ? "expired" : "ended") : "ended");
  const res = NextResponse.redirect(url);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
