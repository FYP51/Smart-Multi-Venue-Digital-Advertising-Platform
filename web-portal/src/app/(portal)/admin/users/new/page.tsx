import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { listActiveCompanies } from "@/lib/users";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-config";
import { UserForm } from "../user-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Add user · Smart Ads Platform" };

export default async function NewUserPage() {
  await requireRole("ADMIN");
  const companies = await listActiveCompanies();
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Add user</h1>
      <UserForm initial={{ username: "", email: "", role: "CM", companyId: "" }} companies={companies} minPasswordLength={MIN_PASSWORD_LENGTH} />
    </div>
  );
}
