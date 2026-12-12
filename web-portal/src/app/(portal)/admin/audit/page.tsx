import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { prisma } from "@/lib/prisma";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Audit log · Smart Ads Platform" };

// SEC-10: shows the latest recorded actions (login attempts, account and role changes ...).
export default async function AuditPage() {
  await requireRole("ADMIN");
  const entries = await prisma.auditLog.findMany({
    orderBy: { created_at: "desc" },
    take: 100,
    include: { user: { select: { username: true } } },
  });

  return (
    <div className="max-w-5xl">
      <h1 className="mb-1 text-2xl font-semibold">Audit log</h1>
      <p className="mb-6 text-sm text-gray-500">Latest 100 entries</p>
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Details</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.log_id} className="border-b border-gray-100 last:border-0">
                <td className="whitespace-nowrap px-4 py-2 text-gray-600">{e.created_at.toLocaleString("en-GB")}</td>
                <td className="px-4 py-2">{e.user?.username ?? "—"}</td>
                <td className="px-4 py-2 font-mono text-xs">{e.action}</td>
                <td className="px-4 py-2 text-gray-600">{e.details ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
