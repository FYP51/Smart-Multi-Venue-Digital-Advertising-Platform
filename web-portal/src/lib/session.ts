import "server-only";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "./auth-config";
import { sessionCookieOptions, signSession, verifySessionToken, type SessionPayload } from "./session-token";

/** Called after a successful login (Server Action). */
export async function createSession(payload: SessionPayload) {
  const token = await signSession(payload);
  (await cookies()).set(SESSION_COOKIE, token, sessionCookieOptions());
}

/** Called on logout. */
export async function deleteSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** The session in the cookie, or null if there is none, it was tampered with, or it expired. */
export async function readSession(): Promise<SessionPayload | null> {
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
}
