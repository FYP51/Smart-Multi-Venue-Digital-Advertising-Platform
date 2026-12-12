// Data Access Layer: every page and Server Action asks here who the user is.
// The role comes from the database on every request, so a role change or a
// deactivation takes effect at once, even for a user who is already logged in.
import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { Role } from "@/generated/prisma/enums";
import { readSession } from "./session";

export type CurrentUser = {
  userId: number;
  username: string;
  role: Role;
  companyId: number | null;
  companyName: string | null;
};

/** The logged-in user, or null. Runs at most once per request (React cache). */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await readSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { user_id: session.userId },
    include: { company: true },
  });
  if (!user || user.status !== "ACTIVE") return null;

  return {
    userId: user.user_id,
    username: user.username,
    role: user.role,
    companyId: user.company_id,
    companyName: user.company?.name ?? null,
  };
});

/** For pages: the user, or a redirect to the login page. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  // /auth/logout clears the cookie first, so a deactivated user is not bounced back here
  if (!user) redirect("/auth/logout?reason=ended");
  return user;
}

/** For pages and Server Actions that only some roles may use (FR-1.2). */
export async function requireRole(...roles: Role[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect("/dashboard?denied=1");
  return user;
}
