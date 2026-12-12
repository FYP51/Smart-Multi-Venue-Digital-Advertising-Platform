// Signing and checking the session cookie (a JWT signed with SESSION_SECRET).
// Used by proxy.ts (every request) and by the server code. No database here.
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@/generated/prisma/enums";
import { SESSION_TIMEOUT_MINUTES } from "./auth-config";

export type SessionPayload = {
  userId: number;
  role: Role; // used only for quick redirects; the database stays the source of truth
};

function secretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET is missing or shorter than 32 characters (see .env.example)");
  }
  return new TextEncoder().encode(secret);
}

/** A new token that expires SESSION_TIMEOUT_MINUTES from now. */
export async function signSession(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TIMEOUT_MINUTES}m`)
    .sign(secretKey());
}

/** The payload if the token is genuine and not expired, otherwise null. */
export async function verifySessionToken(token: string | undefined): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey(), { algorithms: ["HS256"] });
    if (typeof payload.userId !== "number" || typeof payload.role !== "string") return null;
    return { userId: payload.userId, role: payload.role as Role };
  } catch {
    return null; // bad signature, expired, or malformed
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true, // JavaScript in the page cannot read it
    secure: process.env.NODE_ENV === "production", // https only in production
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_TIMEOUT_MINUTES * 60,
  };
}
