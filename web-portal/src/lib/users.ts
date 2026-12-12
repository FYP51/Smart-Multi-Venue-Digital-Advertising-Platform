// UC-02 Manage User Accounts (FR-1.3, FR-1.5) and the rules behind each button.
// Server Actions in src/app/actions/users.ts check that the caller is an ADMIN,
// then call these functions. Tested in src/lib/users.test.ts.
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { Role } from "@/generated/prisma/enums";
import { logAudit } from "@/lib/audit";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-config";

export type UserInput = {
  username: string;
  email: string;
  role: string;
  companyId: string; // "" when none (form value)
  password: string; // "" on edit = keep the current password
};

export type FieldErrors = Partial<Record<keyof UserInput | "form", string>>;
export type Result<T = undefined> = { ok: true; value: T } | { ok: false; errors: FieldErrors };

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,60}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = Object.values(Role) as string[];

const fail = (errors: FieldErrors): { ok: false; errors: FieldErrors } => ({ ok: false, errors });

// ------------------------------------------------------------ validation (5b)
export function validateUserInput(input: UserInput, mode: "create" | "edit"): FieldErrors {
  const errors: FieldErrors = {};
  const username = input.username.trim();
  const email = input.email.trim();

  if (!username) errors.username = "Username is required.";
  else if (!USERNAME_RE.test(username))
    errors.username = "3 to 60 characters: letters, numbers, dot, dash or underscore.";

  if (!email) errors.email = "Email is required.";
  else if (email.length > 120 || !EMAIL_RE.test(email)) errors.email = "Enter a valid email address.";

  if (!ROLES.includes(input.role)) errors.role = "Choose a role.";
  else if (input.role !== "ADMIN" && !input.companyId)
    errors.companyId = "Campaign Managers and Advertisers must belong to a company.";

  if (mode === "create" && !input.password) errors.password = "Password is required.";
  else if (input.password && input.password.length < MIN_PASSWORD_LENGTH)
    errors.password = `At least ${MIN_PASSWORD_LENGTH} characters.`;

  return errors;
}

// Checks that need the database: duplicates (5a) and a real, active company.
async function checkAgainstDatabase(input: UserInput, excludeUserId?: number): Promise<FieldErrors> {
  const errors: FieldErrors = {};
  const notSelf = excludeUserId ? { NOT: { user_id: excludeUserId } } : {};

  const sameName = await prisma.user.findFirst({ where: { username: input.username.trim(), ...notSelf } });
  if (sameName) errors.username = "This username already exists (deleted users keep their username).";

  const sameEmail = await prisma.user.findFirst({
    where: { email: { equals: input.email.trim(), mode: "insensitive" }, ...notSelf },
  });
  if (sameEmail) errors.email = "This email is already used by another account.";

  if (input.role !== "ADMIN" && input.companyId) {
    const company = await prisma.company.findUnique({ where: { company_id: Number(input.companyId) } });
    if (!company || company.status !== "ACTIVE") errors.companyId = "Choose an active company.";
  }
  return errors;
}

function companyFor(input: UserInput): number | null {
  return input.role === "ADMIN" ? null : Number(input.companyId); // Admins are platform-wide
}

// The platform must always keep at least one active Administrator.
async function isLastActiveAdmin(userId: number): Promise<boolean> {
  const user = await prisma.user.findUnique({ where: { user_id: userId } });
  if (!user || user.role !== "ADMIN" || user.status !== "ACTIVE") return false;
  const admins = await prisma.user.count({ where: { role: "ADMIN", status: "ACTIVE" } });
  return admins <= 1;
}

async function findVisibleUser(userId: number) {
  const user = await prisma.user.findUnique({ where: { user_id: userId } });
  return user && user.status !== "DELETED" ? user : null;
}

// ------------------------------------------------------------ list and read
export async function listUsers() {
  const users = await prisma.user.findMany({
    where: { status: { not: "DELETED" } }, // deleted users are hidden (soft delete)
    include: { company: true },
    orderBy: [{ role: "asc" }, { username: "asc" }],
  });
  const now = new Date();
  return users.map((u) => ({
    userId: u.user_id,
    username: u.username,
    email: u.email,
    role: u.role,
    status: u.status,
    companyName: u.company?.name ?? null,
    locked: !!u.locked_until && u.locked_until > now,
  }));
}

export async function getUserForEdit(userId: number) {
  const user = await findVisibleUser(userId);
  if (!user) return null;
  return {
    userId: user.user_id,
    username: user.username,
    email: user.email,
    role: user.role,
    companyId: user.company_id ? String(user.company_id) : "",
  };
}

export async function listActiveCompanies() {
  return prisma.company.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" } });
}

// ------------------------------------------------------------ create / edit
export async function createUser(actorId: number, input: UserInput): Promise<Result<number>> {
  const errors = validateUserInput(input, "create");
  if (Object.keys(errors).length) return fail(errors);
  const dbErrors = await checkAgainstDatabase(input);
  if (Object.keys(dbErrors).length) return fail(dbErrors);

  const user = await prisma.user.create({
    data: {
      username: input.username.trim(),
      email: input.email.trim(),
      role: input.role as Role,
      company_id: companyFor(input),
      password_hash: await bcrypt.hash(input.password, 10), // SEC-2
    },
  });
  await logAudit(actorId, "USER_CREATED", `${user.username} (${user.role})`);
  return { ok: true, value: user.user_id };
}

export async function updateUser(actorId: number, userId: number, input: UserInput): Promise<Result> {
  const current = await findVisibleUser(userId);
  if (!current) return fail({ form: "User not found." });

  const errors = validateUserInput(input, "edit");
  if (Object.keys(errors).length) return fail(errors);

  const roleChanges = current.role !== input.role;
  if (roleChanges && current.role === "ADMIN") {
    if (userId === actorId) return fail({ role: "You cannot remove your own Administrator role." });
    if (await isLastActiveAdmin(userId)) return fail({ role: "The last active Administrator must stay an Administrator." });
  }

  const dbErrors = await checkAgainstDatabase(input, userId);
  if (Object.keys(dbErrors).length) return fail(dbErrors);

  await prisma.user.update({
    where: { user_id: userId },
    data: {
      username: input.username.trim(),
      email: input.email.trim(),
      role: input.role as Role,
      company_id: companyFor(input),
      ...(input.password ? { password_hash: await bcrypt.hash(input.password, 10) } : {}),
    },
  });

  await logAudit(actorId, "USER_UPDATED", input.username.trim());
  if (roleChanges) await logAudit(actorId, "USER_ROLE_CHANGED", `${input.username.trim()}: ${current.role} -> ${input.role}`);
  if (input.password) await logAudit(actorId, "USER_PASSWORD_RESET", input.username.trim());
  return { ok: true, value: undefined };
}

// ------------------------------------------------------------ row actions
export async function setUserStatus(actorId: number, userId: number, status: "ACTIVE" | "DEACTIVATED"): Promise<Result> {
  const user = await findVisibleUser(userId);
  if (!user) return fail({ form: "User not found." });
  if (status === "DEACTIVATED") {
    if (userId === actorId) return fail({ form: "You cannot deactivate your own account." });
    if (await isLastActiveAdmin(userId)) return fail({ form: "The last active Administrator cannot be deactivated." });
  }
  await prisma.user.update({ where: { user_id: userId }, data: { status } });
  await logAudit(actorId, status === "ACTIVE" ? "USER_ACTIVATED" : "USER_DEACTIVATED", user.username);
  return { ok: true, value: undefined };
}

// FR-1.3 / 5c: delete is a soft delete. The row stays so campaigns, events and logs
// that point to it keep working; the user can no longer log in and is hidden from lists.
export async function deleteUser(actorId: number, userId: number): Promise<Result> {
  const user = await findVisibleUser(userId);
  if (!user) return fail({ form: "User not found." });
  if (userId === actorId) return fail({ form: "You cannot delete your own account." });
  if (await isLastActiveAdmin(userId)) return fail({ form: "The last active Administrator cannot be deleted." });

  await prisma.user.update({
    where: { user_id: userId },
    data: { status: "DELETED", failed_attempts: 0, locked_until: null },
  });
  await logAudit(actorId, "USER_DELETED", user.username);
  return { ok: true, value: undefined };
}

/** Lets a locked user try again before the 15 minutes are over. */
export async function unlockUser(actorId: number, userId: number): Promise<Result> {
  const user = await findVisibleUser(userId);
  if (!user) return fail({ form: "User not found." });
  await prisma.user.update({ where: { user_id: userId }, data: { failed_attempts: 0, locked_until: null } });
  await logAudit(actorId, "USER_UNLOCKED", user.username);
  return { ok: true, value: undefined };
}

// ------------------------------------------------------------ companies (FR-1.5)
export async function listCompanies() {
  const companies = await prisma.company.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { users: { where: { status: { not: "DELETED" } } } } } },
  });
  return companies.map((c) => ({ companyId: c.company_id, name: c.name, status: c.status, users: c._count.users }));
}

export async function createCompany(actorId: number, rawName: string): Promise<Result<number>> {
  const name = rawName.trim();
  if (!name) return fail({ form: "Company name is required." });
  if (name.length > 120) return fail({ form: "Company name can have at most 120 characters." });
  const exists = await prisma.company.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
  if (exists) return fail({ form: "A company with this name already exists." });

  const company = await prisma.company.create({ data: { name } });
  await logAudit(actorId, "COMPANY_CREATED", name);
  return { ok: true, value: company.company_id };
}
