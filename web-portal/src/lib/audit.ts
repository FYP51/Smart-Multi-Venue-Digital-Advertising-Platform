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
  | "COMPANY_CREATED"
  // M7: venues, policies, display nodes
  | "VENUE_CREATED"
  | "VENUE_UPDATED"
  | "VENUE_ACTIVATED"
  | "VENUE_DEACTIVATED"
  | "VENUE_DELETED"
  | "VENUE_POLICY_UPDATED"
  | "DEFAULT_PLAYLIST_UPDATED"
  | "NODE_CREATED"
  | "NODE_UPDATED"
  | "NODE_KEY_REGENERATED"
  | "NODE_REMOVED"
  // M8: ad library
  | "AD_UPLOADED"
  | "AD_UPDATED"
  | "AD_DELETED"
  | "EDGE_EXPORT";

/** userId is who did it (or who it happened to); null when unknown, e.g. a wrong username. */
export async function logAudit(userId: number | null, action: AuditAction, details?: string) {
  await prisma.auditLog.create({
    data: { user_id: userId, action, details: details ?? null },
  });
}
