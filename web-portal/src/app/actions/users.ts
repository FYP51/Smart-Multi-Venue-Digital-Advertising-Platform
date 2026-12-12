"use server";

// Every action checks the role again on the server (FR-1.2): hiding a button in the
// page is not enough, because a Server Action can be called directly.
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/dal";
import {
  createCompany, createUser, deleteUser, setUserStatus, unlockUser, updateUser,
  type FieldErrors, type UserInput,
} from "@/lib/users";

export type UserFormState = { errors?: FieldErrors; values?: Omit<UserInput, "password"> };
export type CompanyFormState = { error?: string; created?: string };

function readUserForm(formData: FormData): UserInput {
  return {
    username: String(formData.get("username") ?? ""),
    email: String(formData.get("email") ?? ""),
    role: String(formData.get("role") ?? ""),
    companyId: String(formData.get("companyId") ?? ""),
    password: String(formData.get("password") ?? ""),
  };
}

export async function saveUserAction(_prev: UserFormState, formData: FormData): Promise<UserFormState> {
  const admin = await requireRole("ADMIN");
  const input = readUserForm(formData);
  const userId = Number(formData.get("userId") ?? 0);

  const result = userId ? await updateUser(admin.userId, userId, input) : await createUser(admin.userId, input);
  if (!result.ok) {
    // never send the password back to the browser
    const values = { username: input.username, email: input.email, role: input.role, companyId: input.companyId };
    return { errors: result.errors, values };
  }
  redirect(`/admin/users?done=${userId ? "updated" : "created"}`);
}

// Row buttons: each returns to the list with a message or an error.
async function finish(result: { ok: boolean; errors?: FieldErrors }, done: string) {
  if (!result.ok) redirect(`/admin/users?error=${encodeURIComponent(result.errors?.form ?? "Could not save.")}`);
  redirect(`/admin/users?done=${done}`);
}

export async function activateUserAction(userId: number) {
  const admin = await requireRole("ADMIN");
  await finish(await setUserStatus(admin.userId, userId, "ACTIVE"), "activated");
}

export async function deactivateUserAction(userId: number) {
  const admin = await requireRole("ADMIN");
  await finish(await setUserStatus(admin.userId, userId, "DEACTIVATED"), "deactivated");
}

export async function deleteUserAction(userId: number) {
  const admin = await requireRole("ADMIN");
  await finish(await deleteUser(admin.userId, userId), "deleted");
}

export async function unlockUserAction(userId: number) {
  const admin = await requireRole("ADMIN");
  await finish(await unlockUser(admin.userId, userId), "unlocked");
}

export async function createCompanyAction(_prev: CompanyFormState, formData: FormData): Promise<CompanyFormState> {
  const admin = await requireRole("ADMIN");
  const name = String(formData.get("name") ?? "");
  const result = await createCompany(admin.userId, name);
  if (!result.ok) return { error: result.errors.form };
  redirect(`/admin/companies?done=${encodeURIComponent(name.trim())}`);
}
