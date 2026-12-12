import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { listUsers } from "@/lib/users";
import { ROLE_LABELS } from "@/lib/menu";
import { RowActions } from "./row-actions";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Users · Smart Ads Platform" };

const DONE: Record<string, string> = {
  created: "User created.",
  updated: "User updated.",
  activated: "User activated.",
  deactivated: "User deactivated. They can no longer log in.",
  deleted: "User deleted.",
  unlocked: "User unlocked. They can log in again now.",
};

export default async function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  const admin = await requireRole("ADMIN");
  const { done, error } = await searchParams;
  const users = await listUsers();

  return (
    <div className="max-w-5xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Users</h1>
        <Link href="/admin/users/new" className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
          Add user
        </Link>
      </div>

      {typeof done === "string" && DONE[done] && (
        <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{DONE[done]}</p>
      )}
      {typeof error === "string" && (
        <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Username</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Company</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.userId} className="border-b border-gray-100 last:border-0">
                <td className="px-4 py-3 font-medium">{u.username}</td>
                <td className="px-4 py-3 text-gray-600">{u.email}</td>
                <td className="px-4 py-3">{ROLE_LABELS[u.role]}</td>
                <td className="px-4 py-3 text-gray-600">{u.companyName ?? "—"}</td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${u.status === "ACTIVE" ? "bg-green-100 text-green-800" : "bg-gray-200 text-gray-700"}`}>
                    {u.status === "ACTIVE" ? "Active" : "Deactivated"}
                  </span>
                  {u.locked && <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Locked</span>}
                </td>
                <td className="px-4 py-3">
                  <RowActions userId={u.userId} username={u.username} status={u.status} locked={u.locked} isSelf={u.userId === admin.userId} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
