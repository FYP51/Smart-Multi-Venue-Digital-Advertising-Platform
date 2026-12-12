// UC-01 Log In: checks a username and password and applies the account rules.
//   FR-1.1  log in with username + password (bcrypt, SEC-2)
//   3a      wrong credentials -> error, try again
//   3b      deactivated account -> access denied
//   3c      5 wrong passwords -> account locked for 15 minutes (SEC-11)
// Every attempt is written to the audit log (SEC-10).
// No cookies here, so this file can be tested on its own (src/lib/login.test.ts).
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/generated/prisma/enums";
import { logAudit } from "@/lib/audit";
import { LOGIN_LOCK_MINUTES, LOGIN_MAX_ATTEMPTS } from "@/lib/auth-config";

export type LoginResult =
  | { ok: true; userId: number; role: Role }
  | { ok: false; reason: "invalid"; attemptsLeft: number | null }
  | { ok: false; reason: "deactivated" }
  | { ok: false; reason: "locked"; minutesLeft: number };

// Compared against when the username does not exist, so a wrong username takes as
// long as a wrong password and does not reveal which usernames exist.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

function minutesUntil(date: Date, now: Date): number {
  return Math.max(1, Math.ceil((date.getTime() - now.getTime()) / 60000));
}

export async function attemptLogin(username: string, password: string, now = new Date()): Promise<LoginResult> {
  const name = username.trim();
  const user = name ? await prisma.user.findUnique({ where: { username: name } }) : null;

  // Unknown or deleted user: same answer as a wrong password (3a)
  if (!user || user.status === "DELETED") {
    await bcrypt.compare(password, DUMMY_HASH);
    await logAudit(null, "LOGIN_FAILED", `unknown username "${name.slice(0, 60)}"`);
    return { ok: false, reason: "invalid", attemptsLeft: null };
  }

  // Locked: refuse without checking the password (3c)
  if (user.locked_until && user.locked_until > now) {
    await logAudit(user.user_id, "LOGIN_DENIED_LOCKED");
    return { ok: false, reason: "locked", minutesLeft: minutesUntil(user.locked_until, now) };
  }

  const passwordOk = await bcrypt.compare(password, user.password_hash);

  if (!passwordOk) {
    const failed = user.failed_attempts + 1;
    if (failed >= LOGIN_MAX_ATTEMPTS) {
      const lockedUntil = new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60000);
      await prisma.user.update({
        where: { user_id: user.user_id },
        data: { failed_attempts: 0, locked_until: lockedUntil },
      });
      await logAudit(user.user_id, "ACCOUNT_LOCKED", `${failed} failed attempts`);
      return { ok: false, reason: "locked", minutesLeft: LOGIN_LOCK_MINUTES };
    }
    await prisma.user.update({ where: { user_id: user.user_id }, data: { failed_attempts: failed } });
    await logAudit(user.user_id, "LOGIN_FAILED", `attempt ${failed} of ${LOGIN_MAX_ATTEMPTS}`);
    return { ok: false, reason: "invalid", attemptsLeft: LOGIN_MAX_ATTEMPTS - failed };
  }

  // Right password, but the account is switched off (3b)
  if (user.status === "DEACTIVATED") {
    await logAudit(user.user_id, "LOGIN_DENIED_DEACTIVATED");
    return { ok: false, reason: "deactivated" };
  }

  // Success: clear the counter and any finished lock
  if (user.failed_attempts !== 0 || user.locked_until !== null) {
    await prisma.user.update({
      where: { user_id: user.user_id },
      data: { failed_attempts: 0, locked_until: null },
    });
  }
  await logAudit(user.user_id, "LOGIN_SUCCESS");
  return { ok: true, userId: user.user_id, role: user.role };
}

/** The message shown on the login page for each result. */
export function loginMessage(result: LoginResult): string {
  if (result.ok) return "";
  switch (result.reason) {
    case "invalid":
      return result.attemptsLeft !== null && result.attemptsLeft <= 2
        ? `Wrong username or password. ${result.attemptsLeft} attempt(s) left before the account is locked.`
        : "Wrong username or password.";
    case "deactivated":
      return "This account is deactivated. Please contact the Administrator.";
    case "locked":
      return `Too many failed attempts. The account is locked; try again in ${result.minutesLeft} minute(s).`;
  }
}
