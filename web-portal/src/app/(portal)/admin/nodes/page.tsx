import Link from "next/link";
import type { Metadata } from "next";
import { requireRole } from "@/lib/dal";
import { listNodes } from "@/lib/nodes";
import { NodeRowActions } from "./node-row-actions";

// Portal pages check the session and role on the server at every navigation, so they
// are not prerendered for instant navigation (Next.js: "Allow blocking route").
export const instant = false;

export const metadata: Metadata = { title: "Display nodes · Smart Ads Platform" };

const STATUS_STYLE: Record<string, string> = {
  ONLINE: "bg-green-100 text-green-800",
  DEGRADED: "bg-yellow-100 text-yellow-800",
  OFFLINE: "bg-gray-200 text-gray-700",
};

export default async function NodesPage({ searchParams }: PageProps<"/admin/nodes">) {
  await requireRole("ADMIN");
  const { done, error } = await searchParams;
  const nodes = await listNodes();

  return (
    <div className="max-w-6xl">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Display nodes</h1>
        <Link href="/admin/nodes/new" className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700">
          Register node
        </Link>
      </div>
      {typeof done === "string" && <p role="status" className="mb-4 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{done}</p>}
      {typeof error === "string" && <p role="alert" className="mb-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase text-gray-500">
            <tr>
              <th className="px-4 py-3">Node</th>
              <th className="px-4 py-3">Venue</th>
              <th className="px-4 py-3">Camera zone</th>
              <th className="px-4 py-3">Family rules</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {nodes.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-500">No display nodes yet.</td></tr>
            )}
            {nodes.map((n) => (
              <tr key={n.nodeId} className="border-b border-gray-100 last:border-0">
                <td className="px-4 py-3">
                  <p className="font-mono font-medium">{n.nodeId}</p>
                  <p className="text-xs text-gray-500">{n.name}</p>
                </td>
                <td className="px-4 py-3">
                  {n.venueName}
                  <p className="text-xs text-gray-500">{n.companyName}</p>
                </td>
                <td className="px-4 py-3 font-mono text-xs">{n.zone}</td>
                <td className="px-4 py-3 text-xs">
                  {n.closeness !== null ? `closeness ${n.closeness}, max ${n.maxFamilySize}` : "—"}
                </td>
                <td className="px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[n.status] ?? ""}`}>{n.status}</span>
                  <p className="mt-1 text-xs text-gray-500">
                    {n.lastSync ? `synced ${n.lastSync.toLocaleString("en-GB")}` : "never synced"}
                  </p>
                </td>
                <td className="px-4 py-3"><NodeRowActions nodeId={n.nodeId} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-gray-500">Status and last sync update once the sync service is added (60 % milestone).</p>
    </div>
  );
}
