// SEC-10: important actions are written to the audit_log table.
import { prisma } from "@/lib/prisma";

export type AuditAction =
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILED"
  | "LOGIN_DENIED_DEACTIVATED"
  | "LOGIN_DENIED_LOCKED"
  | "ACCOUNT_LOCKED"
  | "LOGOUT"
  | "SESSION_TIMEOUT"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_ROLE_CHANGED"
  | "USER_PASSWORD_RESET"
  | "USER_ACTIVATED"
  | "USER_DEACTIVATED"
  | "USER_DELETED"
  | "USER_UNLOCKED"
  | "COMPANY_CREATED";

/** userId is who did it (or who it happened to); null when unknown, e.g. a wrong username. */
export async function logAudit(userId: number | null, action: AuditAction, details?: string) {
  await prisma.auditLog.create({
    data: { user_id: userId, action, details: details ?? null },
  });
}
