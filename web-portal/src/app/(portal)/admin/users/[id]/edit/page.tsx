import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/dal";
import { getUserForEdit, listActiveCompanies } from "@/lib/users";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth-config";
import { UserForm } from "../../user-form";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Edit user · Smart Ads Platform" };

export default async function EditUserPage({ params }: PageProps<"/admin/users/[id]/edit">) {
  await requireRole("ADMIN");
  const { id } = await params;
  const user = Number.isInteger(Number(id)) ? await getUserForEdit(Number(id)) : null;
  if (!user) notFound();
  const companies = await listActiveCompanies();

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Edit user: {user.username}</h1>
      <UserForm initial={user} companies={companies} minPasswordLength={MIN_PASSWORD_LENGTH} />
    </div>
  );
}
